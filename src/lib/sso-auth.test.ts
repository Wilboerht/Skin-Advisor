import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * 微信小程序 Bearer 认证通道测试（src/lib/sso-auth.ts）
 *
 * 重点保障：
 * - 有效 Bearer → mpVerifier 验签后 upsertLocalUser 建档并返回 SessionUser
 * - 无效/过期/被撤销 Bearer → null，且不回落 Cookie 路径
 * - 无 Authorization 头 → Cookie 旧路径行为完全不变
 */

const mocks = vi.hoisted(() => ({
    ssoVerify: vi.fn(),
    mpVerify: vi.fn(),
    upsert: vi.fn(),
    userFindUnique: vi.fn(),
    cookies: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    verifyToken: vi.fn(),
    isDisabledUser: vi.fn(),
    isMainUserActive: vi.fn(),
    fetch: vi.fn(),
}));

vi.mock("@nihplod/sso-verify", () => ({
    createTokenVerifier: (opts: { audience?: string }) => ({
        // 按 audience 区分两个验签器：ssoVerifier（子站 client_id）与 mpVerifier（小程序）
        verify: opts.audience === "wechat-mp-skin" ? mocks.mpVerify : mocks.ssoVerify,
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
    verifyToken: mocks.verifyToken,
}));
vi.mock("@/lib/permissions", () => ({
    UserRole: { USER: "user", ADMIN: "admin" },
    isDisabledUser: mocks.isDisabledUser,
}));
vi.mock("@/lib/prisma", () => ({
    default: { user: { upsert: mocks.upsert, findUnique: mocks.userFindUnique } },
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: mocks.warn, error: mocks.error, info: mocks.info },
}));
vi.mock("@/lib/main-user-status", () => ({
    isMainUserActive: (...args: unknown[]) => mocks.isMainUserActive(...args),
}));

import {
    getSessionUser,
    isSubsiteAccountDisabled,
    verifyMpBearerToken,
    markAccessTokenRevoked,
    normalizeSsoAvatarUrl,
    resetProfileSyncBackoffForTests,
    upsertLocalUser,
    MP_CLIENT_ID,
} from "./sso-auth";

const dbUser = {
    id: "user_mp_1",
    email: null,
    phoneNumber: "13800000000",
    name: "小程序用户",
    avatarUrl: null,
    membershipLevel: "GOLD",
    totalSpent: 1200,
    gender: null,
    // 默认资料已同步：现有用例不应触发 userinfo 回源
    profileSyncedAt: new Date(),
    role: "user",
    dailyTestLimit: null,
    tokenVersion: 0,
};

function reqWith(headers: Record<string, string>): NextRequest {
    return new NextRequest("http://localhost/api/user/diary", { headers });
}
const bearerReq = (token: string) => reqWith({ authorization: `Bearer ${token}` });

beforeEach(() => {
    vi.clearAllMocks();
    resetProfileSyncBackoffForTests();
    mocks.isMainUserActive.mockResolvedValue(true);
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.fetch.mockRejectedValue(new Error("unexpected fetch"));
    mocks.cookies.mockResolvedValue({ get: () => undefined, set: vi.fn() });
    mocks.isDisabledUser.mockReturnValue(false);
    mocks.upsert.mockResolvedValue(dbUser);
    mocks.verifyToken.mockResolvedValue(null);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("MP_CLIENT_ID", () => {
    it("未配置 SSO_MP_CLIENT_ID 时默认为 wechat-mp-skin", () => {
        expect(MP_CLIENT_ID).toBe("wechat-mp-skin");
    });
});

describe("verifyMpBearerToken", () => {
    it("有效 Bearer token 返回 payload", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1", aud: "wechat-mp-skin" });
        const payload = await verifyMpBearerToken(bearerReq("valid-mp-token"));
        expect(payload?.sub).toBe("user_mp_1");
        expect(mocks.mpVerify).toHaveBeenCalledWith("valid-mp-token");
        expect(mocks.ssoVerify).not.toHaveBeenCalled();
    });

    it("无 Authorization 头返回 null，不调用验签", async () => {
        expect(await verifyMpBearerToken(reqWith({}))).toBeNull();
        expect(mocks.mpVerify).not.toHaveBeenCalled();
    });

    it("格式不符（非 Bearer scheme）返回 null，不调用验签", async () => {
        expect(await verifyMpBearerToken(reqWith({ authorization: "Basic abc" }))).toBeNull();
        expect(mocks.mpVerify).not.toHaveBeenCalled();
    });

    it("验签失败（无效/过期）返回 null，只记 warn", async () => {
        mocks.mpVerify.mockResolvedValue(null);
        expect(await verifyMpBearerToken(bearerReq("bad-mp-token"))).toBeNull();
        expect(mocks.warn).toHaveBeenCalled();
        expect(mocks.error).not.toHaveBeenCalled();
    });

    it("验签抛异常返回 null，只记 warn", async () => {
        mocks.mpVerify.mockRejectedValue(new Error("jwks unreachable"));
        expect(await verifyMpBearerToken(bearerReq("error-mp-token"))).toBeNull();
        expect(mocks.warn).toHaveBeenCalled();
        expect(mocks.error).not.toHaveBeenCalled();
    });

    it("命中本地撤销黑名单的 token 直接拒绝，不回源验签", async () => {
        markAccessTokenRevoked("revoked-mp-token");
        expect(await verifyMpBearerToken(bearerReq("revoked-mp-token"))).toBeNull();
        expect(mocks.mpVerify).not.toHaveBeenCalled();
    });
});

describe("isSubsiteAccountDisabled", () => {
    it("有效 Bearer + 本地角色禁用 → true", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        mocks.userFindUnique.mockResolvedValue({ role: "disabled" });
        mocks.isDisabledUser.mockImplementation((role: string) => role === "disabled");

        expect(await isSubsiteAccountDisabled(bearerReq("disabled-token"))).toBe(true);
        expect(mocks.userFindUnique).toHaveBeenCalledWith({
            where: { id: "user_mp_1" },
            select: { role: true },
        });
    });

    it("有效 Bearer + 本地角色正常 → false", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        mocks.userFindUnique.mockResolvedValue({ role: "user" });

        expect(await isSubsiteAccountDisabled(bearerReq("active-token"))).toBe(false);
    });

    it("无凭证 → false，不查本地用户", async () => {
        expect(await isSubsiteAccountDisabled(reqWith({}))).toBe(false);
        expect(mocks.userFindUnique).not.toHaveBeenCalled();
    });
});

describe("getSessionUser Bearer 通道", () => {
    it("有效 Bearer → upsertLocalUser 建档/同步并返回 SessionUser", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        const user = await getSessionUser(bearerReq("valid-mp-token-2"));
        expect(mocks.upsert).toHaveBeenCalledTimes(1);
        expect(mocks.upsert.mock.calls[0][0].where).toEqual({ id: "user_mp_1" });
        expect(user).toMatchObject({
            id: "user_mp_1",
            name: "小程序用户",
            membershipLevel: "GOLD",
            totalSpent: 1200,
        });
        // profileSyncedAt 新鲜：不回源 userinfo
        expect(mocks.fetch).not.toHaveBeenCalled();
        // 未触碰 Cookie 路径与浏览器端验签器
        expect(mocks.cookies).not.toHaveBeenCalled();
        expect(mocks.ssoVerify).not.toHaveBeenCalled();
    });

    it("主站状态非 ACTIVE → 返回 null，且不 upsert 本地用户", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        mocks.isMainUserActive.mockResolvedValue(false);

        const user = await getSessionUser(bearerReq("banned-mp-token"));

        expect(user).toBeNull();
        expect(mocks.isMainUserActive).toHaveBeenCalledWith("user_mp_1");
        expect(mocks.upsert).not.toHaveBeenCalled();
    });

    it("profileSyncedAt 为空 → 回源 userinfo 并同步本地资料", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        mocks.upsert
            .mockResolvedValueOnce({ ...dbUser, name: "", membershipLevel: null, profileSyncedAt: null })
            .mockResolvedValueOnce({
                ...dbUser,
                name: "新昵称",
                membershipLevel: "DIAMOND",
                totalSpent: 2000,
                profileSyncedAt: new Date(),
            });
        mocks.fetch.mockResolvedValue({
            ok: true,
            json: async () => ({
                nickname: "新昵称",
                avatar: "/uploads/avatar.png",
                membership_level: "DIAMOND",
                total_spent: 2000,
            }),
        });

        const user = await getSessionUser(bearerReq("stale-mp-token"));

        expect(mocks.fetch).toHaveBeenCalledTimes(1);
        expect(mocks.fetch.mock.calls[0][0]).toBe("https://sso.internal/api/oauth/userinfo");
        expect(mocks.upsert).toHaveBeenCalledTimes(2);
        // upsertLocalUser 最终调用 prisma.user.upsert({ where, update, create, select })
        expect(mocks.upsert.mock.calls[1][0].update).toMatchObject({
            name: "新昵称",
            avatarUrl: "https://nihplod.cn/uploads/avatar.png",
            membershipLevel: "DIAMOND",
            totalSpent: 2000,
            profileSyncedAt: expect.any(Date),
        });
        expect(user).toMatchObject({
            id: "user_mp_1",
            name: "新昵称",
            membershipLevel: "DIAMOND",
            totalSpent: 2000,
        });
    });

    it("userinfo 含生日/密码状态/主站账号创建时间时同步写入本地缓存", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        mocks.upsert
            .mockResolvedValueOnce({ ...dbUser, profileSyncedAt: null })
            .mockResolvedValueOnce({ ...dbUser, profileSyncedAt: new Date() });
        mocks.fetch.mockResolvedValue({
            ok: true,
            json: async () => ({
                nickname: "测试昵称",
                birthday: "1995-06-01T00:00:00.000Z",
                has_password: true,
                account_created_at: "2024-03-01T08:00:00.000Z",
            }),
        });

        await getSessionUser(bearerReq("profile-cache-token"));

        expect(mocks.fetch).toHaveBeenCalledTimes(1);
        expect(mocks.upsert.mock.calls[1][0].update).toMatchObject({
            name: "测试昵称",
            birthday: "1995-06-01T00:00:00.000Z",
            hasPassword: true,
            accountCreatedAt: new Date("2024-03-01T08:00:00.000Z"),
            officialProfileSyncedAt: expect.any(Date),
        });
    });

    it("profileSyncedAt 新鲜但 membershipLevel 为空 → 仍回源补齐会员", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1", scope: "openid profile membership" });
        mocks.upsert
            .mockResolvedValueOnce({ ...dbUser, membershipLevel: null, profileSyncedAt: new Date() })
            .mockResolvedValueOnce({ ...dbUser, membershipLevel: "SILVER", profileSyncedAt: new Date() });
        mocks.fetch.mockResolvedValue({
            ok: true,
            json: async () => ({ membership_level: "SILVER", total_spent: 1200 }),
        });

        const user = await getSessionUser(bearerReq("partial-sync-token"));

        expect(mocks.fetch).toHaveBeenCalledTimes(1);
        expect(mocks.upsert).toHaveBeenCalledTimes(2);
        expect(mocks.upsert.mock.calls[1][0].update).toMatchObject({ membershipLevel: "SILVER" });
        expect(user).toMatchObject({ membershipLevel: "SILVER" });
    });

    it("userinfo 回源失败 → 保留本地资料，不阻断鉴权", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        mocks.upsert.mockResolvedValue({ ...dbUser, profileSyncedAt: null });
        mocks.fetch.mockRejectedValue(new Error("network down"));

        const user = await getSessionUser(bearerReq("stale-mp-token-2"));

        expect(mocks.fetch).toHaveBeenCalledTimes(1);
        expect(mocks.upsert).toHaveBeenCalledTimes(1);
        expect(user).toMatchObject({
            id: "user_mp_1",
            name: "小程序用户",
            membershipLevel: "GOLD",
        });
        // fetchSsoUserinfo 内部已 fail-soft，不回源成功时保留本地资料
        expect(user?.name).toBe("小程序用户");
    });

    it("userinfo 回源失败后的 60 秒内不再重复回源", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        mocks.upsert.mockResolvedValue({ ...dbUser, membershipLevel: null, profileSyncedAt: null });
        mocks.fetch.mockRejectedValue(new Error("network down"));

        await getSessionUser(bearerReq("backoff-token-1"));
        expect(mocks.fetch).toHaveBeenCalledTimes(1);

        // 模拟退避期内另一个请求：不应再次等待 userinfo
        mocks.fetch.mockClear();
        mocks.upsert.mockClear();
        mocks.upsert.mockResolvedValue({ ...dbUser, membershipLevel: null, profileSyncedAt: null });

        await getSessionUser(bearerReq("backoff-token-2"));
        expect(mocks.fetch).not.toHaveBeenCalled();
        expect(mocks.upsert).toHaveBeenCalledTimes(1);
    });

    it("Bearer 无效/过期 → 返回 null，不回落 Cookie 逻辑", async () => {
        mocks.mpVerify.mockResolvedValue(null);
        const user = await getSessionUser(bearerReq("expired-mp-token"));
        expect(user).toBeNull();
        expect(mocks.cookies).not.toHaveBeenCalled();
        expect(mocks.ssoVerify).not.toHaveBeenCalled();
        expect(mocks.upsert).not.toHaveBeenCalled();
    });

    it("非 Bearer 的 Authorization 头同样锁定 Bearer 分支，不回落 Cookie", async () => {
        const user = await getSessionUser(reqWith({ authorization: "Basic abc" }));
        expect(user).toBeNull();
        expect(mocks.cookies).not.toHaveBeenCalled();
        expect(mocks.ssoVerify).not.toHaveBeenCalled();
    });

    it("被禁用用户 Bearer 验签通过也返回 null", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        mocks.isDisabledUser.mockReturnValue(true);
        const user = await getSessionUser(bearerReq("valid-mp-token-3"));
        expect(user).toBeNull();
    });
});

describe("头像三态同步与地址归一化", () => {
    it("相对路径/协议相对地址归一化为绝对地址", () => {
        expect(normalizeSsoAvatarUrl("/uploads/a.png")).toBe("https://nihplod.cn/uploads/a.png");
        expect(normalizeSsoAvatarUrl("//cdn.example.com/a.png")).toBe("https://cdn.example.com/a.png");
        expect(normalizeSsoAvatarUrl(" https://thirdwx.qlogo.cn/a.png ")).toBe("https://thirdwx.qlogo.cn/a.png");
        expect(normalizeSsoAvatarUrl("")).toBeUndefined();
        expect(normalizeSsoAvatarUrl(null)).toBeUndefined();
    });

    it("主站明确返回 null/空串时清除本地头像", async () => {
        await upsertLocalUser({ sub: "user_mp_1" } as Parameters<typeof upsertLocalUser>[0], { avatar: null });
        expect(mocks.upsert.mock.calls[0][0].update).toMatchObject({ avatarUrl: null });

        mocks.upsert.mockClear();
        await upsertLocalUser({ sub: "user_mp_1" } as Parameters<typeof upsertLocalUser>[0], { avatar: "" });
        expect(mocks.upsert.mock.calls[0][0].update).toMatchObject({ avatarUrl: null });
    });

    it("未携带 avatar 字段时不触碰本地头像", async () => {
        await upsertLocalUser({ sub: "user_mp_1" } as Parameters<typeof upsertLocalUser>[0], { nickname: "新昵称" });
        expect(mocks.upsert.mock.calls[0][0].update).not.toHaveProperty("avatarUrl");
    });

    it("回源 userinfo 返回 avatar: null 时清除本地旧头像", async () => {
        mocks.mpVerify.mockResolvedValue({ sub: "user_mp_1" });
        mocks.upsert
            .mockResolvedValueOnce({
                ...dbUser,
                avatarUrl: "https://nihplod.cn/uploads/old.png",
                profileSyncedAt: new Date(0),
            })
            .mockResolvedValueOnce({ ...dbUser, avatarUrl: null, profileSyncedAt: new Date() });
        mocks.fetch.mockResolvedValue({
            ok: true,
            json: async () => ({ avatar: null }),
        });

        const user = await getSessionUser(bearerReq("stale-avatar-token"));

        expect(mocks.fetch).toHaveBeenCalledTimes(1);
        expect(mocks.upsert).toHaveBeenCalledTimes(2);
        expect(mocks.upsert.mock.calls[1][0].update).toMatchObject({ avatarUrl: null });
        expect(user?.avatar).toBeNull();
    });
});

describe("getSessionUser Cookie 旧路径（无 Authorization 头）", () => {
    it("无任何 Cookie → 返回 null（走 verifySsoToken → 静默轮换 → 本地 JWT 兜底）", async () => {
        const user = await getSessionUser(reqWith({}));
        expect(user).toBeNull();
        // 确认确实走了 Cookie 路径而非 Bearer 分支
        expect(mocks.cookies).toHaveBeenCalled();
        expect(mocks.mpVerify).not.toHaveBeenCalled();
    });

    it("SSO Cookie token 有效 → upsert 并返回 SessionUser（行为不变）", async () => {
        mocks.cookies.mockResolvedValue({
            get: (name: string) =>
                name === "__Host-nihplod_sso_at" ? { value: "cookie-sso-token" } : undefined,
            set: vi.fn(),
        });
        mocks.ssoVerify.mockResolvedValue({ sub: "user_sso_1" });
        mocks.upsert.mockResolvedValue({ ...dbUser, id: "user_sso_1", name: "网页用户" });
        const user = await getSessionUser(reqWith({}));
        expect(mocks.ssoVerify).toHaveBeenCalledWith("cookie-sso-token");
        expect(mocks.mpVerify).not.toHaveBeenCalled();
        expect(user).toMatchObject({ id: "user_sso_1", name: "网页用户" });
    });
});
