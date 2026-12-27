/**
 * 生产环境启动校验
 *
 * 目的：`scripts/prepare-production.js` 只在 PM2/手工部署路径执行；Docker、
 * `next start`、直接运行 standalone 等路径会绕过它。缺少/弱密钥在生产环境
 * 往往表现为“能启动但登录/限流/加密全部异常”，必须在服务开始接流量前失败。
 *
 * 构建阶段跳过（`next build` 的 static generation 也可能加载 instrumentation，
 * 但构建机通常没有生产密钥）。
 */

import { logger } from "@/lib/logger";

const PLACEHOLDER_PATTERNS = [
    /^your-.*-here$/i,
    /^CHANGE_ME/i,
    /^change[-_ ]?me/i,
    /^myskin-admin/i,
    /^123456$/,
    /^password$/i,
    /^admin$/i,
];

const MIN_SECRET_LENGTH = 32;

function isPlaceholder(value: string): boolean {
    return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(value.trim()));
}

function requireValue(errors: string[], key: string): string | null {
    const value = process.env[key]?.trim();
    if (!value) {
        errors.push(`${key} 未配置`);
        return null;
    }
    return value;
}

function requireSecret(errors: string[], key: string): void {
    const value = requireValue(errors, key);
    if (!value) return;
    if (value.length < MIN_SECRET_LENGTH) {
        errors.push(`${key} 长度不足 ${MIN_SECRET_LENGTH} 位（当前 ${value.length}）`);
    }
    if (isPlaceholder(value)) {
        errors.push(`${key} 仍在使用占位/弱口令`);
    }
}

function requireUrl(errors: string[], key: string): void {
    const value = requireValue(errors, key);
    if (!value) return;
    try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol)) {
            errors.push(`${key} 必须是 http(s) URL`);
        }
    } catch {
        errors.push(`${key} 不是合法 URL`);
    }
}

function requirePostgresUrl(errors: string[]): void {
    const value = requireValue(errors, "DATABASE_URL");
    if (value && !/^postgres(ql)?:\/\//i.test(value)) {
        errors.push("DATABASE_URL 必须是 postgresql:// 连接串");
    }
}

function validateTrustedProxyHops(errors: string[]): void {
    const raw = requireValue(errors, "TRUSTED_PROXY_HOPS");
    if (!raw) return;
    if (!/^[0-9]+$/.test(raw) || Number(raw) > 3) {
        errors.push("TRUSTED_PROXY_HOPS 必须是 0-3 的整数");
    }
}

function validateAdminSso(errors: string[]): void {
    if (process.env.ADMIN_SSO_ENABLED !== "true") return;
    for (const key of [
        "ADMIN_SSO_AUTHORIZE_URL",
        "ADMIN_SSO_TOKEN_URL",
        "ADMIN_SSO_STATUS_URL",
        "ADMIN_SSO_REDIRECT_URI",
    ]) {
        requireUrl(errors, key);
    }
    requireValue(errors, "ADMIN_SSO_CLIENT_ID");
    requireSecret(errors, "ADMIN_SSO_CLIENT_SECRET");
    if (process.env.ADMIN_SSO_SECRET) {
        requireSecret(errors, "ADMIN_SSO_SECRET");
    }
}

function validateInternalApiKeys(warnings: string[]): void {
    const raw = process.env.INTERNAL_API_KEYS;
    if (!raw) {
        warnings.push("INTERNAL_API_KEYS 未配置：账户 BFF、微信登录、积分、内部同步等功能将不可用");
        return;
    }
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed) || parsed.length === 0) {
            warnings.push("INTERNAL_API_KEYS 必须是非空 JSON 数组");
            return;
        }
        for (const item of parsed) {
            const record = item as Record<string, unknown>;
            if (
                typeof record.project !== "string" ||
                typeof record.key !== "string" ||
                typeof record.secret !== "string" ||
                record.secret.length < MIN_SECRET_LENGTH
            ) {
                warnings.push("INTERNAL_API_KEYS 条目缺少 project/key/secret，或 secret 不足 32 位");
                return;
            }
        }
    } catch {
        warnings.push("INTERNAL_API_KEYS 不是合法 JSON");
    }
}

export interface EnvValidationResult {
    errors: string[];
    warnings: string[];
}

export function validateProductionEnv(): EnvValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const env = process.env;

    // 测试/开发/构建阶段不做强制校验
    if (env.NODE_ENV !== "production" || env.NEXT_PHASE === "phase-production-build") {
        return { errors, warnings };
    }

    requirePostgresUrl(errors);
    requireSecret(errors, "JWT_SECRET");
    requireSecret(errors, "ADMIN_SESSION_SECRET");
    requireSecret(errors, "IP_HASH_SALT");
    requireSecret(errors, "SSO_CLIENT_SECRET");
    requireSecret(errors, "SSO_WEBHOOK_SECRET");
    requireSecret(errors, "CRON_SECRET");
    if (env.ADMIN_SECRET) {
        requireSecret(errors, "ADMIN_SECRET");
    }
    if (env.SSO_REVOCATION_ENCRYPTION_KEY) {
        requireSecret(errors, "SSO_REVOCATION_ENCRYPTION_KEY");
    }

    requireUrl(errors, "NEXT_PUBLIC_SITE_URL");
    requireUrl(errors, "NEXT_PUBLIC_SSO_BASE_URL");
    requireUrl(errors, "NEXT_PUBLIC_SSO_REDIRECT_URI");
    requireValue(errors, "NEXT_PUBLIC_SSO_CLIENT_ID");
    validateTrustedProxyHops(errors);

    if (env.DISABLE_CSRF === "true") {
        errors.push("DISABLE_CSRF=true 在生产环境被禁止");
    }

    validateAdminSso(errors);

    if (env.ADMIN_BREAK_GLASS_ENABLED === "true" && !env.BREAK_GLASS_TOTP_SECRET) {
        errors.push("ADMIN_BREAK_GLASS_ENABLED=true 时必须配置 BREAK_GLASS_TOTP_SECRET");
    }

    validateInternalApiKeys(warnings);

    if (!env.REDIS_URL) {
        warnings.push("REDIS_URL 未配置：仅支持单实例部署，多实例下限流/防重放/撤销状态不共享");
    }

    if (!env.QWEN_API_KEY?.trim() && !env.DEEPSEEK_API_KEY?.trim()) {
        warnings.push("QWEN_API_KEY / DEEPSEEK_API_KEY 均未配置：AI 测肤功能将不可用");
    }
    if (!env.WECHAT_TOKEN?.trim()) {
        warnings.push("WECHAT_TOKEN 未配置：微信公众号 webhook 将返回 404");
    }
    if (!env.ALERT_WEBHOOK_URL?.trim()) {
        warnings.push("ALERT_WEBHOOK_URL 未配置：AI 与通知告警不会外发，仅保留在应用日志");
    }
    if (
        env.ADMIN_SSO_ENABLED !== "true" &&
        env.ADMIN_LOCAL_LOGIN_ENABLED !== "true" &&
        env.ADMIN_BREAK_GLASS_ENABLED !== "true"
    ) {
        warnings.push("管理员 SSO/本地登录/break-glass 均未启用：管理后台将无法登录");
    }

    return { errors, warnings };
}

/**
 * 生产启动入口调用：有错误直接抛出，阻止服务接流量。
 */
export function assertProductionEnv(): void {
    if (process.env.SKIP_ENV_VALIDATION === "1") {
        logger.warn("[env] SKIP_ENV_VALIDATION=1，跳过生产环境变量校验");
        return;
    }
    const { errors, warnings } = validateProductionEnv();
    for (const warning of warnings) {
        logger.warn(`[env] ${warning}`);
    }
    if (errors.length > 0) {
        throw new Error(
            `生产环境变量校验失败（${errors.length} 项）：\n- ${errors.join("\n- ")}`
        );
    }
}
