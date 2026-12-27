#!/usr/bin/env node
/**
 * 构建后脚本：将 public/ 和 .next/static/ 复制到 .next/standalone/
 *
 * Next.js standalone 模式不会自动包含静态文件，
 * 必须手动复制才能让 server.js 正确提供静态资源。
 *
 * 此脚本由 package.json 的 "postbuild" 自动调用。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STANDALONE = path.join(ROOT, '.next', 'standalone');

if (!fs.existsSync(STANDALONE)) {
  console.log('⚠️  .next/standalone 不存在，跳过静态文件复制（非 standalone 构建）');
  process.exit(0);
}

/**
 * 递归复制目录
 * @param {string} src 源目录
 * @param {string} dest 目标目录
 * @param {Set<string>} exclude 要排除的目录/文件名集合
 */

// Remove stale copied public entries (old hashed font slices / removed images) while keeping uploads intact.
function pruneStalePublicEntries(src, dest, exclude) {
  if (!fs.existsSync(dest)) return;
  for (const entry of fs.readdirSync(dest, { withFileTypes: true })) {
    if (exclude.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (!fs.existsSync(srcPath)) {
      fs.rmSync(destPath, { recursive: true, force: true });
    } else if (entry.isDirectory()) {
      pruneStalePublicEntries(srcPath, destPath, exclude);
    }
  }
}

function copyDir(src, dest, exclude = new Set()) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    if (exclude.has(entry.name)) continue;

    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    // 使用 statSync 跟随符号链接判断真实类型
    const stat = fs.statSync(srcPath);
    if (stat.isDirectory()) {
      copyDir(srcPath, destPath, exclude);
    } else if (stat.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
    // 跳过其他类型（socket、fifo 等）
  }
}

// 1. 复制 public/ → .next/standalone/public/（排除 uploads，避免把上传文件打包进构建产物）
const publicSrc = path.join(ROOT, 'public');
const publicDest = path.join(STANDALONE, 'public');
if (fs.existsSync(publicSrc)) {
  console.log('📦 复制 public/ → .next/standalone/public/ ...');
  pruneStalePublicEntries(publicSrc, publicDest, new Set(['uploads']));
  copyDir(publicSrc, publicDest, new Set(['uploads']));
  console.log('   ✅ public/ 复制完成');
} else {
  console.log('⚠️  public/ 目录不存在，跳过');
}

// 2. 复制 .next/static/ → .next/standalone/.next/static/
const staticSrc = path.join(ROOT, '.next', 'static');
const staticDest = path.join(STANDALONE, '.next', 'static');
if (fs.existsSync(staticSrc)) {
  console.log('📦 复制 .next/static/ → .next/standalone/.next/static/ ...');
  copyDir(staticSrc, staticDest);
  console.log('   ✅ .next/static/ 复制完成');
} else {
  console.log('⚠️  .next/static/ 目录不存在，跳过');
}

/**
 * 创建 uploads 符号链接。
 * Windows 的 junction 必须使用绝对路径；Linux/macOS 使用相对路径，
 * 因为 webpack FileSystemInfo 会把“绝对 target 的软链接”拼成不存在的路径，
 * 随后在 hash.update(undefined) 崩溃（webpack#21636，Next 16.4.5 仍内置 5.98）。
 */
function createUploadsSymlink(linkPath, targetPath) {
  if (process.platform === 'win32') {
    fs.symlinkSync(targetPath, linkPath, 'junction');
  } else {
    fs.symlinkSync(path.relative(path.dirname(linkPath), targetPath), linkPath, 'dir');
  }
}

// 3. 建立 uploads 符号链接：.next/standalone/public/uploads → 源码 public/uploads
// 原因：standalone 运行时 process.cwd() 是 .next/standalone，上传文件会写入该目录；
// Nginx /uploads/ 也可能映射到这里。通过符号链接让上传文件始终落到源码目录的持久化位置，
// 避免每次重新部署后展品图等上传文件全部 404。
// 注意：Dockerfile 会把 standalone 展平到 /app，该相对链接在容器内会解析错误；
// Docker runner 阶段必须删除此链接并创建真实目录（见 Dockerfile）。
const uploadsSrc = path.join(publicSrc, 'uploads');
const uploadsDest = path.join(publicDest, 'uploads');
try {
  fs.mkdirSync(uploadsSrc, { recursive: true });
  if (fs.existsSync(uploadsDest) || fs.lstatSync(uploadsDest, { throwIfNoEntry: false })) {
    const destStat = fs.lstatSync(uploadsDest);
    if (destStat.isSymbolicLink()) {
      // 校验链接目标是否正确（历史上曾出现指向 /var/www/Skin-Advisor/uploads 的坏链接：
      // 写入落错误目录，Nginx 从 public/uploads 读不到 → 全站上传文件 404）
      const target = fs.readlinkSync(uploadsDest);
      const resolvedTarget = path.resolve(path.dirname(uploadsDest), target);
      // 非 Windows 上历史绝对链接也要重建为相对链接，避免 webpack 快照崩溃
      const shouldBeRelative = process.platform !== 'win32' && path.isAbsolute(target);
      if (resolvedTarget === uploadsSrc && !shouldBeRelative) {
        console.log('🔗 uploads 符号链接已存在且指向正确，跳过');
      } else {
        console.log(
          shouldBeRelative
            ? `⚠️  uploads 符号链接为绝对路径（${target}），重建为相对链接 → ${uploadsSrc}`
            : `⚠️  uploads 符号链接指向错误（${target}），重建 → ${uploadsSrc}`
        );
        fs.rmSync(uploadsDest, { force: true });
        createUploadsSymlink(uploadsDest, uploadsSrc);
      }
    } else if (destStat.isDirectory()) {
      // standalone 目录里已有真实 uploads（历史上传），先合并回源码目录再替换为链接
      console.log('📦 合并 standalone/public/uploads 中已有文件 → public/uploads ...');
      copyDir(uploadsDest, uploadsSrc);
      fs.rmSync(uploadsDest, { recursive: true, force: true });
      createUploadsSymlink(uploadsDest, uploadsSrc);
      console.log('   ✅ uploads 已合并并替换为符号链接');
    }
  } else {
    createUploadsSymlink(uploadsDest, uploadsSrc);
    console.log('🔗 已创建符号链接 .next/standalone/public/uploads → public/uploads');
  }
} catch (err) {
  console.log('⚠️  uploads 符号链接创建失败（不影响构建）：', err.message);
}

// 4. 同步 .env.production → .next/standalone/.env.production
// 原因：standalone server.js 启动时 process.chdir 到 .next/standalone，
// Next 运行时会从该目录加载 .env.production；ecosystem 的 env_file 不可靠（PM2 restart 不重读）。
// 不复制的话，根目录改了环境变量后 standalone 仍读旧副本（曾导致新变量“不生效”）。
// 注意：.next/ 已在 .gitignore 中，副本不会入库。
const envSrc = path.join(ROOT, '.env.production');
const envDest = path.join(STANDALONE, '.env.production');
if (fs.existsSync(envSrc)) {
  fs.copyFileSync(envSrc, envDest);
  try {
    fs.chmodSync(envDest, 0o600);
  } catch { /* Windows 无 POSIX 权限时忽略 */ }
  console.log('🔐 .env.production 已同步到 standalone（权限 600，不会入库）');
  console.log('   ⚠️  .next/standalone 含生产密钥，归档/分发前请排除该文件');
} else {
  console.log('⚠️  根目录无 .env.production，跳过（本地开发可忽略）');
}

// 5. 复制 geoip-lite 数据文件 → .next/standalone/data/geoip/
// 原因：standalone/webpack 会把 geoip-lite 内联进路由 bundle，默认数据目录
//（__dirname/../data）失真，导致 GeoIP lookup ENOENT；geoip-lite 支持
// global.geodatadir 覆盖（见 src/lib/geoip.ts），此处把数据放到运行时可及的位置。
const geoipSrc = path.join(ROOT, 'node_modules', 'geoip-lite', 'data');
const geoipDest = path.join(STANDALONE, 'data', 'geoip');
if (fs.existsSync(geoipSrc)) {
  copyDir(geoipSrc, geoipDest);
  console.log('🌏 geoip-lite 数据已复制到 standalone/data/geoip/');
} else {
  console.log('⚠️  node_modules/geoip-lite/data 不存在，跳过 GeoIP 数据复制');
}

console.log('\n✅ standalone 静态文件准备完成！');
console.log('   部署时只需上传 .next/standalone/ 目录 + .env.production');
