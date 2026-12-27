import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
    getSessionUser: vi.fn(),
    getAccessToken: vi.fn(),
    refreshSessionFromCookie: vi.fn(),
    verify: vi.fn(),
    hasSsoSessionCookies: vi.fn(),
    fetch: vi.fn(),
    updateMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: { user: { updateMany: mocks.updateMany } },
}));

vi.mock("@/lib/sso-auth", () => ({
    getSessionUser: mocks.getSessionUser,
    getAccessToken: mocks.getAccessToken,
    refreshSessionFromCookie: mocks.refreshSessionFromCookie,
    ssoVerifier: { verify: mocks.verify },
    mpVerifier: { verify: vi.fn().mockResolvedValue(null) },
    hasSsoSessionCookies: mocks.hasSsoSessionCookies,
}));

vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.stubGlobal("fetch", mocks.fetch);

import { GET } from "../membership/route";

function fakeReq(): NextRequest {
    return { headers: new Headers() } as unknown as NextRequest;
}

function jsonResponse(status: number, data: unknown): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "content-type": "application/json" },
    });
}

const membershipPayload = {
    membershipLevel: "GOLD",
    memberId: "M-001",
    totalSpent: 3200,
    currentLevel: { level: "GOLD" },
    nextLevel: { level: "DIAMOND" },
    allLevels: ["REGULAR", "SILVER", "GOLD", "DIAMOND"],
};

beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAccessToken.mockResolvedValue("at-1");
    mocks.verify.mockResolvedValue({ sub: "u-m" });
    mocks.hasSsoSessionCookies.mockResolvedValue(false);
    mocks.updateMany.mockResolvedValue({ count: 1 });
});

describe("GET /api/account/membership", () => {
    it("未登录返回 401", async () => {
        mocks.getSessionUser.mockResolvedValue(null);
        const res = await GET(fakeReq());
        expect(res.status).toBe(401);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("原样透传官网会员数据", async () => {
        mocks.getSessionUser.mockResolvedValue({ id: "u-m1", role: "user", tokenVersion: 0 });
        mocks.fetch.mockResolvedValue(jsonResponse(200, membershipPayload));

        const res = await GET(fakeReq());
        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual(membershipPayload);

        const [url, init] = mocks.fetch.mock.calls[0];
        expect(String(url)).toContain("/api/oauth/membership");
        expect(init.headers.Authorization).toBe("Bearer at-1");
    });

    it("不缓存会员结果：连续请求回源最新等级并回写本地缓存", async () => {
        mocks.getSessionUser.mockResolvedValue({ id: "u-m2", role: "user", tokenVersion: 0 });
        mocks.fetch
            .mockResolvedValueOnce(jsonResponse(200, membershipPayload))
            .mockResolvedValueOnce(jsonResponse(200, {
                ...membershipPayload,
                membershipLevel: "DIAMOND",
                totalSpent: 12000,
                accountCreatedAt: "2024-03-01T08:00:00.000Z",
            }));

        const first = await GET(fakeReq());
        const second = await GET(fakeReq());
        expect(first.status).toBe(200);
        expect(second.status).toBe(200);
        expect(first.headers.get("cache-control")).toBe("no-store");
        expect(second.headers.get("cache-control")).toBe("no-store");
        expect(mocks.fetch).toHaveBeenCalledTimes(2);
        expect((mocks.fetch.mock.calls[0][1] as RequestInit).cache).toBe("no-store");
        await expect(second.json()).resolves.toMatchObject({
            membershipLevel: "DIAMOND",
            totalSpent: 12000,
        });
        expect(mocks.updateMany).toHaveBeenLastCalledWith({
            where: { id: "u-m2" },
            data: {
                membershipLevel: "DIAMOND",
                totalSpent: 12000,
                accountCreatedAt: new Date("2024-03-01T08:00:00.000Z"),
            },
        });
    });

    it("本地缓存回写失败不影响会员响应", async () => {
        mocks.getSessionUser.mockResolvedValue({ id: "u-m6", role: "user", tokenVersion: 0 });
        mocks.fetch.mockResolvedValue(jsonResponse(200, membershipPayload));
        mocks.updateMany.mockRejectedValueOnce(new Error("db down"));
        const res = await GET(fakeReq());
        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual(membershipPayload);
    });

    it("官网 401 返回 401", async () => {
        mocks.getSessionUser.mockResolvedValue({ id: "u-m3", role: "user", tokenVersion: 0 });
        mocks.fetch.mockResolvedValue(jsonResponse(401, { error: "unauthorized" }));
        const res = await GET(fakeReq());
        expect(res.status).toBe(401);
    });

    it("官网异常/超时返回 502", async () => {
        mocks.getSessionUser.mockResolvedValue({ id: "u-m4", role: "user", tokenVersion: 0 });
        mocks.fetch.mockRejectedValue(new Error("timeout"));
        const res = await GET(fakeReq());
        expect(res.status).toBe(502);
    });

    it("SSO Cookie 存在但 access/refresh 均失效时，不回退微信 USER_* Cookie", async () => {
        // 共享设备/切换登录方式场景：浏览器仍带 SSO Cookie（已失效），
        // 不得回退到上一微信账号残留的 USER_* token。
        mocks.getSessionUser.mockResolvedValue({ id: "u-m5", role: "user", tokenVersion: 0 });
        mocks.getAccessToken.mockResolvedValue("expired-at");
        mocks.verify.mockResolvedValue(null);
        mocks.refreshSessionFromCookie.mockResolvedValue(null);
        mocks.hasSsoSessionCookies.mockResolvedValue(true);

        const res = await GET(fakeReq());
        expect(res.status).toBe(401);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });
});
