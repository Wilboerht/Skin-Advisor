import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
    getSessionUser: vi.fn(),
    upsertLocalUser: vi.fn(),
    resolveOfficialAccessToken: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    fetch: vi.fn(),
}));

vi.mock("@/lib/sso-auth", () => ({
    getSessionUser: mocks.getSessionUser,
    upsertLocalUser: mocks.upsertLocalUser,
    normalizeSsoAvatarUrl: (avatar?: string | null) => {
        const trimmed = typeof avatar === "string" ? avatar.trim() : "";
        if (!trimmed) return undefined;
        if (trimmed.startsWith("//")) return `https:${trimmed}`;
        if (trimmed.startsWith("/")) return `https://nihplod.cn${trimmed}`;
        return trimmed;
    },
}));

vi.mock("@/lib/account-bff", () => ({
    resolveOfficialAccessToken: mocks.resolveOfficialAccessToken,
    OFFICIAL_BASE_URL: "https://nihplod.cn",
    maskPhone: (phone?: string | null) => {
        if (!phone) return null;
        if (phone.length <= 7) return phone;
        return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
    },
}));

vi.mock("@/lib/prisma", () => ({
    default: { user: { findUnique: mocks.findUnique, update: mocks.update } },
}));

vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.stubGlobal("fetch", mocks.fetch);

import { GET, PATCH } from "../profile/route";

const sessionUser = { id: "u1", role: "user", tokenVersion: 0, phone: "13812341234" };

const baseLocalRow = {
    name: "小明",
    avatarUrl: "https://nihplod.cn/uploads/a.png",
    gender: "female",
    phoneNumber: "13812341234",
    membershipLevel: "GOLD",
    accountCreatedAt: new Date("2024-03-01T08:00:00.000Z"),
    birthday: "1995-06-01T00:00:00.000Z",
    hasPassword: true,
    profileSyncedAt: new Date("2026-12-20T00:00:00.000Z"),
    officialProfileSyncedAt: new Date("2026-12-20T00:00:00.000Z"),
};

function fakeReq(body?: unknown, options?: { sync?: boolean }): NextRequest {
    const url = `http://localhost/api/account/profile${options?.sync ? "?sync=1" : ""}`;
    return {
        headers: new Headers(),
        url,
        nextUrl: new URL(url),
        json: async () => body,
    } as unknown as NextRequest;
}

function jsonResponse(status: number, data: unknown): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "content-type": "application/json" },
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSessionUser.mockResolvedValue(sessionUser);
    mocks.resolveOfficialAccessToken.mockResolvedValue("at-1");
    mocks.upsertLocalUser.mockResolvedValue(null);
});

describe("GET /api/account/profile", () => {
    it("未登录返回 401", async () => {
        mocks.getSessionUser.mockResolvedValue(null);
        const res = await GET(fakeReq());
        expect(res.status).toBe(401);
    });

    it("默认只返回本地快照，不阻塞回源 userinfo", async () => {
        mocks.findUnique.mockResolvedValue(baseLocalRow);
        const res = await GET(fakeReq());
        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({
            nickname: "小明",
            avatar: "https://nihplod.cn/uploads/a.png",
            gender: "female",
            phone: "138****1234",
            membershipLevel: "GOLD",
            accountCreatedAt: "2024-03-01T08:00:00.000Z",
            birthday: "1995-06-01T00:00:00.000Z",
            hasPassword: true,
            officialStatus: "cached",
            officialSyncedAt: "2026-12-20T00:00:00.000Z",
        });
        expect(mocks.fetch).not.toHaveBeenCalled();
        expect(mocks.resolveOfficialAccessToken).not.toHaveBeenCalled();
    });

    it("无官方缓存时默认返回 unknown 状态", async () => {
        mocks.findUnique.mockResolvedValue({
            ...baseLocalRow,
            accountCreatedAt: null,
            birthday: null,
            hasPassword: null,
            officialProfileSyncedAt: null,
        });
        const res = await GET(fakeReq());
        const body = await res.json();
        expect(body.officialStatus).toBe("unknown");
        expect(body.officialSyncedAt).toBeNull();
        expect(body.accountCreatedAt).toBeNull();
    });

    it("sync=1 回源成功：返回并缓存生日/密码/主站账号创建时间/头像", async () => {
        const localRow = {
            ...baseLocalRow,
            avatarUrl: "/uploads/old.png",
            accountCreatedAt: null,
            birthday: null,
            hasPassword: null,
        };
        mocks.findUnique.mockResolvedValue(localRow);
        mocks.fetch.mockResolvedValue(jsonResponse(200, {
            sub: "u1",
            avatar: "/uploads/new.png",
            birthday: "1995-06-01T00:00:00.000Z",
            has_password: true,
            account_created_at: "2024-03-01T08:00:00.000Z",
        }));
        let updatedData: Record<string, unknown> | undefined;
        mocks.update.mockImplementation(async (args: { data: Record<string, unknown> }) => {
            updatedData = args.data;
            return { ...localRow, ...args.data, avatarUrl: "https://nihplod.cn/uploads/new.png" };
        });

        const res = await GET(fakeReq(undefined, { sync: true }));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body).toMatchObject({
            nickname: "小明",
            avatar: "https://nihplod.cn/uploads/new.png",
            membershipLevel: "GOLD",
            accountCreatedAt: "2024-03-01T08:00:00.000Z",
            birthday: "1995-06-01T00:00:00.000Z",
            hasPassword: true,
            officialStatus: "ok",
            officialSyncedAt: expect.any(String),
        });
        const [url, init] = mocks.fetch.mock.calls[0];
        expect(String(url)).toContain("/api/oauth/userinfo");
        expect(init.headers.Authorization).toBe("Bearer at-1");
        expect(init.cache).toBe("no-store");
        expect(updatedData).toMatchObject({
            avatarUrl: "https://nihplod.cn/uploads/new.png",
            birthday: "1995-06-01T00:00:00.000Z",
            hasPassword: true,
            accountCreatedAt: new Date("2024-03-01T08:00:00.000Z"),
            profileSyncedAt: expect.any(Date),
            officialProfileSyncedAt: expect.any(Date),
        });
    });

    it("sync=1 上游异常/超时：保留本地缓存并返回 unavailable", async () => {
        mocks.findUnique.mockResolvedValue(baseLocalRow);
        mocks.fetch.mockRejectedValue(new Error("timeout"));
        const res = await GET(fakeReq(undefined, { sync: true }));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.officialStatus).toBe("unavailable");
        expect(body.birthday).toBe("1995-06-01T00:00:00.000Z");
        expect(body.hasPassword).toBe(true);
        expect(body.accountCreatedAt).toBe("2024-03-01T08:00:00.000Z");
        expect(mocks.update).not.toHaveBeenCalled();
    });

    it("sync=1 上游返回 401：标记 unauthorized，不覆盖缓存", async () => {
        mocks.findUnique.mockResolvedValue(baseLocalRow);
        mocks.fetch.mockResolvedValue(jsonResponse(401, { error: "invalid_token" }));
        const res = await GET(fakeReq(undefined, { sync: true }));
        const body = await res.json();
        expect(body.officialStatus).toBe("unauthorized");
        expect(body.hasPassword).toBe(true);
        expect(mocks.update).not.toHaveBeenCalled();
    });

    it("sync=1 无官方 token：标记 unauthorized", async () => {
        mocks.findUnique.mockResolvedValue(baseLocalRow);
        mocks.resolveOfficialAccessToken.mockResolvedValue(null);
        const res = await GET(fakeReq(undefined, { sync: true }));
        const body = await res.json();
        expect(body.officialStatus).toBe("unauthorized");
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("本地无记录时 sync=1 返回空字段但不写库", async () => {
        mocks.findUnique.mockResolvedValue(null);
        mocks.fetch.mockResolvedValue(jsonResponse(200, { sub: "u1", has_password: true }));
        const res = await GET(fakeReq(undefined, { sync: true }));
        await expect(res.json()).resolves.toEqual({
            nickname: null,
            avatar: null,
            gender: null,
            phone: null,
            membershipLevel: null,
            accountCreatedAt: null,
            birthday: null,
            hasPassword: null,
            officialStatus: "ok",
            officialSyncedAt: null,
        });
        expect(mocks.update).not.toHaveBeenCalled();
    });

    it("本地同步写入失败时仍返回本次官方结果", async () => {
        const localRow = { ...baseLocalRow, avatarUrl: "/uploads/old.png", birthday: null, hasPassword: null, accountCreatedAt: null };
        mocks.findUnique.mockResolvedValue(localRow);
        mocks.fetch.mockResolvedValue(jsonResponse(200, {
            avatar: "/uploads/new.png",
            birthday: "1995-06-01T00:00:00.000Z",
            has_password: false,
            account_created_at: "2024-03-01T08:00:00.000Z",
        }));
        mocks.update.mockRejectedValue(new Error("db down"));
        const res = await GET(fakeReq(undefined, { sync: true }));
        const body = await res.json();
        expect(body.officialStatus).toBe("ok");
        expect(body.avatar).toBe("https://nihplod.cn/uploads/new.png");
        expect(body.birthday).toBe("1995-06-01T00:00:00.000Z");
        expect(body.hasPassword).toBe(false);
        expect(body.accountCreatedAt).toBe("2024-03-01T08:00:00.000Z");
    });
});

describe("PATCH /api/account/profile", () => {
    it("未登录返回 401", async () => {
        mocks.getSessionUser.mockResolvedValue(null);
        const res = await PATCH(fakeReq({ nickname: "x" }));
        expect(res.status).toBe(401);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("空 body 返回 400", async () => {
        const res = await PATCH(fakeReq({}));
        expect(res.status).toBe(400);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("昵称超过 20 字符返回 400", async () => {
        const res = await PATCH(fakeReq({ nickname: "a".repeat(21) }));
        expect(res.status).toBe(400);
    });

    it("avatar 非 http(s) URL 返回 400", async () => {
        const res = await PATCH(fakeReq({ avatar: "ftp://evil/x.png" }));
        expect(res.status).toBe(400);
    });

    it("生日非法日期返回 400", async () => {
        const res = await PATCH(fakeReq({ birthday: "2023-02-30" }));
        expect(res.status).toBe(400);
    });

    it("成功透传官网响应并同步本地（含生日与缓存时间）", async () => {
        mocks.fetch.mockResolvedValue(jsonResponse(200, {
            nickname: "新昵称",
            avatar: "https://nihplod.cn/uploads/b.png",
            gender: "male",
            birthday: "1995-06-01T00:00:00.000Z",
            has_password: true,
            account_created_at: "2024-03-01T08:00:00.000Z",
        }));

        const res = await PATCH(fakeReq({ nickname: "新昵称", gender: "male" }));
        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({
            nickname: "新昵称",
            avatar: "https://nihplod.cn/uploads/b.png",
            gender: "male",
            birthday: "1995-06-01T00:00:00.000Z",
        });

        const [url, init] = mocks.fetch.mock.calls[0];
        expect(String(url)).toContain("/api/oauth/userinfo");
        expect(init.method).toBe("PATCH");
        expect(init.headers.Authorization).toBe("Bearer at-1");
        expect(JSON.parse(init.body)).toEqual({ nickname: "新昵称", gender: "male" });

        expect(mocks.upsertLocalUser).toHaveBeenCalledWith(
            { sub: "u1" },
            expect.objectContaining({
                nickname: "新昵称",
                gender: "male",
                birthday: "1995-06-01T00:00:00.000Z",
                hasPassword: true,
                accountCreatedAt: "2024-03-01T08:00:00.000Z",
            }),
            { profileSyncedAt: expect.any(Date) }
        );
    });

    it("PATCH 返回相对头像地址时归一化为绝对地址", async () => {
        mocks.fetch.mockResolvedValue(jsonResponse(200, { success: true, avatar: "/uploads/b.png" }));

        const res = await PATCH(fakeReq({ avatar: "https://smart.nihplod.cn/uploads/b.png" }));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.avatar).toBe("https://nihplod.cn/uploads/b.png");
        expect(mocks.upsertLocalUser).toHaveBeenCalledWith(
            { sub: "u1" },
            expect.objectContaining({ avatar: "/uploads/b.png" }),
            { profileSyncedAt: expect.any(Date) }
        );
    });

    it("PATCH 返回 avatar: null 时清除本地头像缓存", async () => {
        mocks.fetch.mockResolvedValue(jsonResponse(200, { success: true, nickname: "n", avatar: null }));

        const res = await PATCH(fakeReq({ nickname: "n" }));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.avatar).toBeNull();
        expect(mocks.upsertLocalUser).toHaveBeenCalledWith(
            { sub: "u1" },
            expect.objectContaining({ avatar: null }),
            { profileSyncedAt: expect.any(Date) }
        );
    });

    it("官网返回 403 birthday_locked 时透传 403 + 可读文案", async () => {
        mocks.fetch.mockResolvedValue(jsonResponse(403, { error: "birthday_locked" }));
        const res = await PATCH(fakeReq({ birthday: "1990-01-01" }));
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.error).toBe("birthday_locked");
        expect(body.message).toContain("生日");
        expect(mocks.upsertLocalUser).not.toHaveBeenCalled();
    });

    it("官网返回 401 时返回 401", async () => {
        mocks.fetch.mockResolvedValue(jsonResponse(401, { error: "unauthorized" }));
        const res = await PATCH(fakeReq({ nickname: "x" }));
        expect(res.status).toBe(401);
    });

    it("官网 400 校验错误透传状态码与说明", async () => {
        mocks.fetch.mockResolvedValue(jsonResponse(400, {
            error: "invalid_request",
            error_description: "头像地址不合法，请使用官方头像上传接口",
        }));
        const res = await PATCH(fakeReq({ avatar: "https://smart.nihplod.cn/uploads/avatars/a.jpg" }));
        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.error).toBe("invalid_request");
        expect(body.message).toContain("头像地址");
    });

    it("官网 5xx 返回 502", async () => {
        mocks.fetch.mockResolvedValue(jsonResponse(500, {}));
        const res = await PATCH(fakeReq({ nickname: "x" }));
        expect(res.status).toBe(502);
    });

    it("上游异常/超时返回 502", async () => {
        mocks.fetch.mockRejectedValue(new Error("fetch failed"));
        const res = await PATCH(fakeReq({ nickname: "x" }));
        expect(res.status).toBe(502);
    });
});
