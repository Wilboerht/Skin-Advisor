#!/usr/bin/env node
/**
 * 生产环境准备脚本（云服务器部署）
 *
 * 构建前自动执行：
 * 1. 验证必要的环境变量
 * 2. 执行 prisma generate
 * 3. 执行 prisma migrate deploy（应用已版本控制的迁移文件）
 *
 * 注意：本脚本假定项目已存在 prisma/migrations/ 迁移文件。
 * 如果是首次初始化空数据库且尚未创建迁移，请先在开发环境运行：
 *   npx prisma migrate dev
 * 切勿在生产环境直接运行 prisma db push，否则可能破坏数据。
 *
 * 使用方法：
 * - 构建命令: node scripts/prepare-production.js && npm run build
 * - PM2 启动: pm2 start ecosystem.config.js
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// 自动加载 .env.production，确保生产环境变量在脚本执行前可用
// 已存在的环境变量不会被覆盖
require('dotenv').config({ path: path.join(__dirname, '..', '.env.production') });

const SCHEMA_PATH = path.join(__dirname, '..', 'prisma', 'schema.prisma');

console.log('🚀 准备生产环境...\n');

// ========================================
// 0. 验证必要的环境变量
// ========================================
console.log('🔍 检查环境变量...');

const requiredVars = [
  'DATABASE_URL',
  'JWT_SECRET',
  'ADMIN_SESSION_SECRET',
  'IP_HASH_SALT',
  'SSO_CLIENT_SECRET',
  'SSO_WEBHOOK_SECRET',
  'CRON_SECRET',
  // NEXT_PUBLIC_* 在构建时内联，但运行时重定向/鉴权也依赖它们；缺失会直接坏登录
  'NEXT_PUBLIC_SITE_URL',
  'NEXT_PUBLIC_SSO_CLIENT_ID',
  'NEXT_PUBLIC_SSO_BASE_URL',
  'NEXT_PUBLIC_SSO_REDIRECT_URI',
  'TRUSTED_PROXY_HOPS',
];
const optionalVars = [
  'OFFICIAL_API_URL',
  'QWEN_API_KEY',
  'DEEPSEEK_API_KEY',
  'ALI_OSS_REGION',
  'WECHAT_TOKEN',
];

let hasError = false;
for (const key of requiredVars) {
  if (!process.env[key]) {
    console.error(`   ❌ 错误: ${key} 环境变量未设置！`);
    hasError = true;
  } else {
    console.log(`   ✅ ${key}: 已设置`);
  }
}

for (const key of optionalVars) {
  if (!process.env[key]) {
    console.warn(`   ⚠️  警告: ${key} 未设置（部分功能将不可用）`);
  } else {
    console.log(`   ✅ ${key}: 已设置`);
  }
}

const internalApiKeysRaw = process.env.INTERNAL_API_KEYS;
if (!internalApiKeysRaw) {
  console.error('   ❌ 错误: INTERNAL_API_KEYS 未设置！生产环境默认强制内部 API 签名，缺少密钥会导致微信登录/积分/内部接口失败。');
  hasError = true;
} else {
  try {
    const parsed = JSON.parse(internalApiKeysRaw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error('必须是非空 JSON 数组');
    }
    for (const item of parsed) {
      if (!item || typeof item.project !== 'string' || typeof item.key !== 'string' || typeof item.secret !== 'string') {
        throw new Error('每个条目必须包含 project/key/secret');
      }
      if (item.secret.length < 32) {
        throw new Error(`project=${item.project} 的 secret 长度不足 32 位`);
      }
    }
    console.log(`   ✅ INTERNAL_API_KEYS: ${parsed.length} 个密钥`);
  } catch (error) {
    console.error(`   ❌ 错误: INTERNAL_API_KEYS 不合法: ${error.message}`);
    console.error("      不要用 export $(cat .env.production)、xargs、tr -d '\"' 注入该变量。");
    hasError = true;
  }
}

if (hasError) {
  console.error('\n❌ 环境变量检查失败，请配置后重试。');
  process.exit(1);
}

// 检查数据库 URL 格式
const dbUrl = process.env.DATABASE_URL || '';
if (!dbUrl.startsWith('postgresql://')) {
  console.warn('   ⚠️  警告: DATABASE_URL 不是 PostgreSQL 协议，当前值:', dbUrl.substring(0, 50));
}

// 检查敏感配置未使用占位值（防止直接复制 .env.example 导致密钥泄露或弱口令）
const PLACEHOLDER_PATTERNS = [
  /^your-.*-here$/i,
  /^CHANGE_ME/i,
  /^change[-_ ]?me/i,
  /^myskin-admin/i,
  /^123456$/,
  /^password$/i,
  /^admin$/i,
];

function isPlaceholder(value) {
  if (!value) return false;
  return PLACEHOLDER_PATTERNS.some(p => p.test(value.trim()));
}

const secretVars = [
  'JWT_SECRET',
  'ADMIN_SESSION_SECRET',
  'CRON_SECRET',
  'IP_HASH_SALT',
  'ADMIN_SECRET',
  'INTERNAL_API_SECRET',
  'INTERNAL_API_KEY',
  'ADVISOR_INTERNAL_SECRET',
  'SSO_CLIENT_SECRET',
  'SSO_WEBHOOK_SECRET',
  'SSO_REVOCATION_ENCRYPTION_KEY',
  'ADMIN_SSO_CLIENT_SECRET',
  'ADMIN_SSO_SECRET',
  'BREAK_GLASS_TOTP_SECRET',
];
for (const key of secretVars) {
  const value = process.env[key];
  if (value && isPlaceholder(value)) {
    console.error(`   ❌ 错误: ${key} 使用了占位值或弱口令，请替换为强随机字符串！`);
    hasError = true;
  }
}

// 关键签名密钥长度下限：低于 32 字符时熵不足
for (const key of ['JWT_SECRET', 'ADMIN_SESSION_SECRET', 'IP_HASH_SALT', 'CRON_SECRET', 'SSO_CLIENT_SECRET', 'SSO_WEBHOOK_SECRET']) {
  const value = process.env[key];
  if (value && value.length < 32) {
    console.error(`   ❌ 错误: ${key} 长度至少 32 位（当前 ${value.length}）`);
    hasError = true;
  }
}

if (process.env.DISABLE_CSRF === 'true') {
  console.error('   ❌ 错误: 生产环境禁止设置 DISABLE_CSRF=true');
  hasError = true;
}

const revocationKey = process.env.SSO_REVOCATION_ENCRYPTION_KEY;
if (revocationKey && revocationKey.length < 32) {
  console.error('   ❌ 错误: SSO_REVOCATION_ENCRYPTION_KEY 长度至少 32 位');
  hasError = true;
}

for (const key of ['NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_SSO_BASE_URL', 'NEXT_PUBLIC_SSO_REDIRECT_URI']) {
  const value = process.env[key];
  if (!value) continue;
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol');
  } catch {
    console.error(`   ❌ 错误: ${key} 不是合法的 http(s) URL`);
    hasError = true;
  }
}

// 反向代理信任跳数必须显式配置：Nginx 直连 3002 时若客户端可绕过代理直连，
// X-Real-IP 可被伪造，IP 限流/游客归属都会失效。
const trustedProxyHops = process.env.TRUSTED_PROXY_HOPS;
if (trustedProxyHops === undefined || trustedProxyHops === '') {
  console.error('   ❌ 错误: TRUSTED_PROXY_HOPS 未设置（直连可设为 0，前置 Nginx 设为 1）');
  hasError = true;
} else if (!/^[0-9]+$/.test(trustedProxyHops) || Number(trustedProxyHops) > 3) {
  console.error('   ❌ 错误: TRUSTED_PROXY_HOPS 必须是 0-3 的整数');
  hasError = true;
} else if (Number(trustedProxyHops) > 0) {
  console.warn(`   ⚠️  提示: 信任 ${trustedProxyHops} 层代理，请确认应用端口（3002）没有直接暴露到公网`);
}

// 检查 AI Key：至少配置一个（无 AI Key 会导致分析功能不可用）
const hasAIKey = !!(process.env.QWEN_API_KEY || process.env.DEEPSEEK_API_KEY);
if (!hasAIKey) {
  console.warn('   ⚠️  警告: 未配置 QWEN_API_KEY 或 DEEPSEEK_API_KEY，AI 分析功能将不可用');
}

// 检查 Docker Compose 数据库密码（如果使用 compose）
const postgresPassword = process.env.POSTGRES_PASSWORD || '';
if (postgresPassword && (postgresPassword === 'postgres' || postgresPassword.length < 12)) {
  console.error('   ❌ 错误: POSTGRES_PASSWORD 过于简单，请使用至少 12 位的强随机密码！');
  hasError = true;
}

// 主站管理员 SSO 必配项（子站不再维护管理员密码）
if (process.env.ADMIN_SSO_ENABLED !== 'false') {
  const ssoVars = [
    'ADMIN_SSO_AUTHORIZE_URL',
    'ADMIN_SSO_TOKEN_URL',
    'ADMIN_SSO_STATUS_URL',
    'ADMIN_SSO_CLIENT_ID',
    'ADMIN_SSO_CLIENT_SECRET',
    'ADMIN_SSO_REDIRECT_URI',
  ];
  for (const key of ssoVars) {
    if (!process.env[key]) {
      console.error(`   ❌ 错误: ${key} 环境变量未设置（ADMIN_SSO_ENABLED=true 时必配）！`);
      hasError = true;
    }
  }
  if (process.env.ADMIN_SSO_SECRET && process.env.ADMIN_SSO_SECRET.length < 32) {
    console.error('   ❌ 错误: ADMIN_SSO_SECRET 长度至少 32 位');
    hasError = true;
  }
  if (process.env.ADMIN_SSO_SECRET) {
    console.warn('   ⚠️  提示: ADMIN_SSO_SECRET 仅用于迁移期 HS256 回退；主站切换 RS256 后请删除');
  }
}

// break-glass 开启时必须配置 TOTP secret
if (process.env.ADMIN_BREAK_GLASS_ENABLED === 'true' && !process.env.BREAK_GLASS_TOTP_SECRET) {
  console.error('   ❌ 错误: ADMIN_BREAK_GLASS_ENABLED=true 时必须配置 BREAK_GLASS_TOTP_SECRET');
  hasError = true;
}

if (hasError) {
  console.error('\n❌ 环境变量安全检查失败，请配置后重试。');
  process.exit(1);
}

console.log();

// ========================================
// 1. 确认 schema.prisma 使用 postgresql
// ========================================
console.log('📝 检查 prisma/schema.prisma...');
let schemaContent = fs.readFileSync(SCHEMA_PATH, 'utf-8');

const providerMatch = schemaContent.match(/provider\s*=\s*"(\w+)"/);
if (providerMatch && providerMatch[1] !== 'postgresql') {
  console.error(`   ❌ 错误: schema.prisma 的 provider 是 "${providerMatch[1]}"，生产环境必须使用 postgresql`);
  process.exit(1);
}
console.log('   ✅ schema.prisma provider 检查通过 (postgresql)\n');

// ========================================
// 2. 执行 prisma generate
// ========================================
console.log('⚙️  执行 prisma generate...');
try {
  execSync('npx prisma generate', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..')
  });
  console.log('   ✅ prisma generate 完成\n');
} catch (error) {
  console.error('   ❌ prisma generate 失败');
  process.exit(1);
}

// ========================================
// 3. 执行 prisma migrate deploy
// ========================================
console.log('⚙️  执行 prisma migrate deploy...');
console.log('   📡 连接到:', process.env.DATABASE_URL.replace(/:[^:@]+@/, ':****@').substring(0, 60) + '...');
console.log('   ℹ️  将应用 prisma/migrations/ 下的迁移文件');
try {
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..')
  });
  console.log('   ✅ prisma migrate deploy 完成\n');
} catch (error) {
  console.error('   ❌ prisma migrate deploy 失败');
  console.error('      如果此前在该数据库上执行过 prisma db push，请先按项目文档处理迁移冲突。');
  process.exit(1);
}

console.log('✅ 生产环境准备完成！');
console.log('   下一步: npm run build\n');
