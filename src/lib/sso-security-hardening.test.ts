import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    ssoVerify: vi.fn(),
    mpVerify: vi.fn(),
    verifyToken: vi.fn(),
    userFindUnique: vi.fn(),
    refreshFindFirst: vi.fn(),
    cookies: vi.fn(),
}));

vi.mock("@nihplod/sso-verify", () => ({
    createTokenVerifier: (options: { audience?: string }) => ({
        verify: options.audience === "wechat-mp-skin" ? mocks.mpVerify : mocks.ssoVerify,
    }),
}));
vi.mock("@nihplod/sso-sdk/next", () => ({
    toInsecureCookieName: (name: string) => name.replace(/^__(Host|Secure)-/, ""),
}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@/lib/sso-config", () => ({
    SSO_INSECURE_LOCAL_DEV: false,
    SSO_SERVER_BASE_URL: "https://sso.internal",
}));
vi.mock("@/lib/auth-config", () => ({
    AUTH_COOKIE_NAME: "__Host-auth_token",
    AUTH_REFRESH_COOKIE_NAME: "__Host-auth_refresh_token",
    verifyToken: mocks.verifyToken,
    verifyRefreshToken: vi.fn(),
}));
vi.mock("@/lib/permissions", () => ({
    UserRole: { USER: "user" },
    isDisabledUser: (role: string) => role === "disabled",
}));
vi.mock("@/lib/prisma", () => ({
    default: {
        user: { findUnique: mocks.userFindUnique, upsert: vi.fn() },
        refreshToken: { findFirst: mocks.refreshFindFirst },
    },
}));
vi.mock("@/lib/main-user-status", () => ({ isMainUserActive: vi.fn() }));
vi.mock("@/lib/user-merge", () => ({ mergeUserByPhone: vi.fn() }));
vi.mock("@/lib/distributed-state", () => ({
    exists: vi.fn().mockResolvedValue(false),
    put: vi.fn().mockResolvedValue(true),
    getDistributedStateMode: () => "memory",
    consumeOnce: vi.fn(),
    readSharedJson: vi.fn(),
    release: vi.fn(),
    writeSharedJson: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { getLocalSessionDbUser, verifyMpBearerToken, verifySsoAccessToken } from "./sso-auth";
import { NextRequest } from "next/server";

beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookies.mockResolvedValue({
        get: (name: string) => name === "__Host-auth_token" ? { value: "local-access" } : undefined,
    });
    mocks.userFindUnique.mockResolvedValue({
        id: "user-1",
        email: null,
        phoneNumber: null,
        name: "User",
        avatarUrl: null,
        membershipLevel: null,
        totalSpent: 0,
        profileSyncedAt: null,
        gender: null,
        role: "user",
        dailyTestLimit: 10,
        tokenVersion: 0,
    });
});

describe("DPoP fail-closed", () => {
    it("浏览器验证器拒绝 DPoP 绑定令牌", async () => {
        mocks.ssoVerify.mockResolvedValue({
            sub: "user-1",
            token_type: "DPoP",
            cnf: { jkt: "bound-key" },
        });
        await expect(verifySsoAccessToken("dpop-token")).resolves.toBeNull();
    });

    it("小程序 Bearer 入口拒绝只有 cnf.jkt 的令牌", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user-1", cnf: { jkt: "bound-key" } });
        const request = new NextRequest("http://localhost/api/user/diary", {
            headers: { authorization: "Bearer dpop-token" },
        });
        await expect(verifyMpBearerToken(request)).resolves.toBeNull();
    });
});

describe("本地 access 的 sid 撤销", () => {
    it("sid 对应 refresh 已撤销时拒绝本地 access", async () => {
        mocks.verifyToken.mockResolvedValue({ sub: "user-1", tokenVersion: 0, oauthSessionId: "sid-1" });
        mocks.refreshFindFirst.mockResolvedValue(null);

        await expect(getLocalSessionDbUser()).resolves.toBeNull();
        expect(mocks.refreshFindFirst).toHaveBeenCalledWith({
            where: {
                userId: "user-1",
                oauthSessionId: "sid-1",
                revokedAt: null,
                expiresAt: { gt: expect.any(Date) },
            },
            select: { id: true },
        });
    });

    it("sid 仍有活跃 refresh 时允许本地 access", async () => {
        mocks.verifyToken.mockResolvedValue({ sub: "user-1", tokenVersion: 0, oauthSessionId: "sid-1" });
        mocks.refreshFindFirst.mockResolvedValue({ id: "refresh-1" });

        await expect(getLocalSessionDbUser()).resolves.toMatchObject({ id: "user-1" });
    });
});
