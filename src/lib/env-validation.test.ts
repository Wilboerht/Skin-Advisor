import { afterEach, describe, expect, it, vi } from "vitest";
import { validateProductionEnv } from "./env-validation";

const PROD_ENV = {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
    JWT_SECRET: "j".repeat(40),
    ADMIN_SESSION_SECRET: "a".repeat(40),
    IP_HASH_SALT: "i".repeat(40),
    SSO_CLIENT_SECRET: "s".repeat(40),
    SSO_WEBHOOK_SECRET: "w".repeat(40),
    CRON_SECRET: "c".repeat(40),
    NEXT_PUBLIC_SITE_URL: "https://smart.example.com",
    NEXT_PUBLIC_SSO_CLIENT_ID: "client-id",
    NEXT_PUBLIC_SSO_BASE_URL: "https://example.com",
    NEXT_PUBLIC_SSO_REDIRECT_URI: "https://smart.example.com/api/auth/callback",
    TRUSTED_PROXY_HOPS: "1",
    REDIS_URL: "redis://127.0.0.1:6379/0",
    INTERNAL_API_KEYS: JSON.stringify([
        { project: "advisor", key: "key", secret: "x".repeat(40) },
    ]),
};

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("validateProductionEnv", () => {
    it("非生产环境不校验", () => {
        vi.stubEnv("NODE_ENV", "development");
        expect(validateProductionEnv().errors).toEqual([]);
    });

    it("构建阶段跳过校验", () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        expect(validateProductionEnv().errors).toEqual([]);
    });

    it("生产环境缺少必需项时报错", () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("JWT_SECRET", "");
        vi.stubEnv("TRUSTED_PROXY_HOPS", "");
        const { errors } = validateProductionEnv();
        expect(errors.some((error) => error.includes("JWT_SECRET"))).toBe(true);
        expect(errors.some((error) => error.includes("TRUSTED_PROXY_HOPS"))).toBe(true);
    });

    it("生产环境禁止 DISABLE_CSRF", () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("DISABLE_CSRF", "true");
        const { errors } = validateProductionEnv();
        expect(errors.some((error) => error.includes("DISABLE_CSRF"))).toBe(true);
    });

    it("ADMIN_SECRET 若配置则必须满足强度要求", () => {
        for (const [key, value] of Object.entries(PROD_ENV)) {
            vi.stubEnv(key, value);
        }
        vi.stubEnv("ADMIN_SECRET", "your-admin-cleanup-secret-here");
        const { errors } = validateProductionEnv();
        expect(errors.some((error) => error.includes("ADMIN_SECRET"))).toBe(true);
    });

    it("完整生产配置无错误", () => {
        for (const [key, value] of Object.entries(PROD_ENV)) {
            vi.stubEnv(key, value);
        }
        const { errors } = validateProductionEnv();
        expect(errors).toEqual([]);
    });

    it("管理员 SSO 的 client id 按普通值校验，不要求 URL", () => {
        for (const [key, value] of Object.entries(PROD_ENV)) {
            vi.stubEnv(key, value);
        }
        vi.stubEnv("ADMIN_SSO_ENABLED", "true");
        vi.stubEnv("ADMIN_SSO_AUTHORIZE_URL", "https://sso.example.com/authorize");
        vi.stubEnv("ADMIN_SSO_TOKEN_URL", "https://sso.example.com/token");
        vi.stubEnv("ADMIN_SSO_STATUS_URL", "https://sso.example.com/status");
        vi.stubEnv("ADMIN_SSO_CLIENT_ID", "skin-advisor-admin");
        vi.stubEnv("ADMIN_SSO_CLIENT_SECRET", "a".repeat(40));
        vi.stubEnv(
            "ADMIN_SSO_REDIRECT_URI",
            "https://smart.example.com/api/admin/auth/sso/callback"
        );
        const { errors } = validateProductionEnv();
        expect(errors).toEqual([]);
    });
});
