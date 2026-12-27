import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHmac } from "crypto";
import { NextRequest } from "next/server";

const SECRET = "test-webhook-secret-at-least-32-chars";

const mocks = vi.hoisted(() => ({
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    statusEventCreate: vi.fn(),
    statusEventFindUnique: vi.fn(),
    transaction: vi.fn(),
    revokeAllLocalRefreshTokens: vi.fn(),
    rateLimit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        $transaction: mocks.transaction,
        user: { findUnique: mocks.findUnique, updateMany: mocks.updateMany },
        statusWebhookEvent: {
            create: mocks.statusEventCreate,
            findUnique: mocks.statusEventFindUnique,
        },
    },
}));

vi.mock("@/lib/auth", () => ({
    revokeAllLocalRefreshTokens: mocks.revokeAllLocalRefreshTokens,
}));

vi.mock("@/lib/ratelimit", () => ({
    rateLimit: mocks.rateLimit,
    getClientIP: () => "127.0.0.1",
}));

vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { POST } from "../status-webhook/route";

function sign(body: string, timestamp: number, secret: string = SECRET): string {
    return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

function makeRequest(body: unknown, options?: { sign?: boolean; secret?: string; timestamp?: number }): NextRequest {
    const rawBody = typeof body === "string" ? body : JSON.stringify(body);
    const headers = new Headers({ "content-type": "application/json" });
    if (options?.sign !== false) {
        const ts = options?.timestamp ?? Math.floor(Date.now() / 1000);
        headers.set("x-webhook-signature", `t=${ts},v1=${sign(rawBody, ts, options?.secret)}`);
    }
    return new NextRequest("https://advisor.test/api/auth/status-webhook", {
        method: "POST",
        headers,
        body: rawBody,
    });
}

function statusPayload(overrides: Record<string, unknown> = {}) {
    return {
        event: "account_status_change",
        sub: "user_1",
        old_status: "ACTIVE",
        new_status: "BANNED",
        source: "admin",
        timestamp: new Date().toISOString(),
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    process.env.SSO_WEBHOOK_SECRET = SECRET;
    mocks.rateLimit.mockResolvedValue({ success: true, remaining: 59, reset: 0, limit: 60 });
    mocks.revokeAllLocalRefreshTokens.mockResolvedValue(2);
    mocks.statusEventCreate.mockResolvedValue({});
    mocks.statusEventFindUnique.mockResolvedValue(null);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({
        user: { findUnique: mocks.findUnique, updateMany: mocks.updateMany },
        statusWebhookEvent: { create: mocks.statusEventCreate },
    }));
});

afterEach(() => {
    delete process.env.SSO_WEBHOOK_SECRET;
});

describe("POST /api/auth/status-webhook", () => {
    it("验签失败（签名不符）返回 401", async () => {
        const res = await POST(makeRequest(statusPayload(), { secret: "wrong-secret-wrong-secret-00" }));
        expect(res.status).toBe(401);
        expect(mocks.findUnique).not.toHaveBeenCalled();
    });

    it("缺少签名头返回 401", async () => {
        const res = await POST(makeRequest(statusPayload(), { sign: false }));
        expect(res.status).toBe(401);
    });

    it("时间戳超出 5 分钟窗口返回 401", async () => {
        const staleTs = Math.floor(Date.now() / 1000) - 600;
        const res = await POST(makeRequest(statusPayload(), { timestamp: staleTs }));
        expect(res.status).toBe(401);
    });

    it("封号（BANNED）：role 置 disabled、存 previousRole、tokenVersion 递增、撤销 refresh token", async () => {
        mocks.findUnique.mockResolvedValue({ id: "user_1", role: "user", previousRole: null, lastStatusEventAt: null });
        mocks.updateMany.mockResolvedValue({ count: 1 });

        const res = await POST(makeRequest(statusPayload({ new_status: "BANNED" })));
        expect(res.status).toBe(200);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: expect.objectContaining({ id: "user_1" }),
            data: {
                role: "disabled",
                previousRole: "user",
                mainStatusDisabled: true,
                tokenVersion: { increment: 1 },
                lastStatusEventAt: expect.any(Date),
            },
        });
        expect(mocks.statusEventCreate).toHaveBeenCalledTimes(1);
        expect(mocks.revokeAllLocalRefreshTokens).toHaveBeenCalledWith("user_1", expect.anything());
    });

    it("删除（deleted）按禁用处理", async () => {
        mocks.findUnique.mockResolvedValue({ id: "user_1", role: "user", previousRole: null, lastStatusEventAt: null });
        mocks.updateMany.mockResolvedValue({ count: 1 });

        const res = await POST(makeRequest(statusPayload({ new_status: "deleted" })));
        expect(res.status).toBe(200);
        expect(mocks.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ role: "disabled" }) })
        );
    });

    it("删除（DELETED 大写）也按禁用处理", async () => {
        mocks.findUnique.mockResolvedValue({ id: "user_1", role: "user", previousRole: null, lastStatusEventAt: null });
        mocks.updateMany.mockResolvedValue({ count: 1 });

        const res = await POST(makeRequest(statusPayload({ new_status: "DELETED" })));
        expect(res.status).toBe(200);
        expect(mocks.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ role: "disabled" }) })
        );
    });

    it("未知用户幂等返回 200，不写库", async () => {
        mocks.findUnique.mockResolvedValue(null);
        const res = await POST(makeRequest(statusPayload()));
        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ ok: true });
        expect(mocks.updateMany).not.toHaveBeenCalled();
        expect(mocks.statusEventCreate).not.toHaveBeenCalled();
    });

    it("解冻（ACTIVE）：优先恢复 previousRole 并清空", async () => {
        mocks.findUnique.mockResolvedValue({ id: "user_1", role: "disabled", previousRole: "user", lastStatusEventAt: null });
        mocks.updateMany.mockResolvedValue({ count: 1 });

        const res = await POST(makeRequest(statusPayload({ old_status: "BANNED", new_status: "ACTIVE" })));
        expect(res.status).toBe(200);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: expect.objectContaining({ id: "user_1" }),
            data: { role: "user", previousRole: null, mainStatusDisabled: false, lastStatusEventAt: expect.any(Date) },
        });
        expect(mocks.revokeAllLocalRefreshTokens).not.toHaveBeenCalled();
    });

    it("解冻时 previousRole 缺失回退为普通 user", async () => {
        mocks.findUnique.mockResolvedValue({ id: "user_1", role: "disabled", previousRole: null, lastStatusEventAt: null });
        mocks.updateMany.mockResolvedValue({ count: 1 });

        const res = await POST(makeRequest(statusPayload({ new_status: "ACTIVE" })));
        expect(res.status).toBe(200);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: expect.objectContaining({ id: "user_1" }),
            data: { role: "user", previousRole: null, mainStatusDisabled: false, lastStatusEventAt: expect.any(Date) },
        });
    });

    it("解冻（ACTIVE）不覆盖子站管理员禁用（localDisabled=true 保持禁用）", async () => {
        mocks.findUnique.mockResolvedValue({
            id: "user_1",
            role: "disabled",
            previousRole: "user",
            lastStatusEventAt: null,
            localDisabled: true,
        });
        mocks.updateMany.mockResolvedValue({ count: 1 });

        const res = await POST(makeRequest(statusPayload({ new_status: "ACTIVE" })));
        expect(res.status).toBe(200);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: expect.objectContaining({ id: "user_1" }),
            data: {
                role: "disabled",
                previousRole: "user",
                mainStatusDisabled: false,
                lastStatusEventAt: expect.any(Date),
            },
        });
    });

    it("已是禁用态时只推进事件时间，不重复递增 tokenVersion", async () => {
        mocks.findUnique.mockResolvedValue({ id: "user_1", role: "disabled", previousRole: "user", lastStatusEventAt: null });

        const res = await POST(makeRequest(statusPayload({ new_status: "SUSPENDED" })));
        expect(res.status).toBe(200);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: expect.objectContaining({ id: "user_1" }),
            data: { lastStatusEventAt: expect.any(Date), mainStatusDisabled: true },
        });
        expect(mocks.revokeAllLocalRefreshTokens).toHaveBeenCalledWith("user_1", expect.anything());
    });

    it("撤销失败后同一事件重试会重新执行完整事务", async () => {
        mocks.findUnique.mockResolvedValue({ id: "user_1", role: "user", previousRole: null, lastStatusEventAt: null });
        mocks.revokeAllLocalRefreshTokens
            .mockRejectedValueOnce(new Error("transient database failure"))
            .mockResolvedValueOnce(2);
        const payload = statusPayload({ event_id: "event-retry" });

        expect((await POST(makeRequest(payload))).status).toBe(500);
        expect((await POST(makeRequest(payload))).status).toBe(200);
        expect(mocks.revokeAllLocalRefreshTokens).toHaveBeenCalledTimes(2);
        expect(mocks.statusEventCreate).toHaveBeenCalledTimes(2);
    });

    it("同一事件重放：事务因事件 ID 冲突回滚后返回成功并撤销 refresh token", async () => {
        mocks.findUnique.mockResolvedValue({ id: "user_1", role: "user", previousRole: null, lastStatusEventAt: null });
        const payload = statusPayload({ event_id: "event-1" });
        mocks.statusEventCreate.mockRejectedValueOnce({ code: "P2002" });
        mocks.statusEventFindUnique.mockResolvedValue({ userId: "user_1", newStatus: "BANNED" });

        const res = await POST(makeRequest(payload));
        expect(res.status).toBe(200);
        // updateMany 在事务内执行过，但 create 冲突会让事务整体回滚
        expect(mocks.updateMany).toHaveBeenCalled();
        expect(mocks.revokeAllLocalRefreshTokens).toHaveBeenCalledWith("user_1");
    });

    it("历史禁用事件已提交但撤销未完成时，重试仍会补做撤销", async () => {
        const eventAt = new Date();
        mocks.findUnique.mockResolvedValue({
            id: "user_1",
            role: "disabled",
            previousRole: "user",
            lastStatusEventAt: eventAt,
        });
        const res = await POST(makeRequest(statusPayload({ timestamp: eventAt.toISOString() })));
        expect(res.status).toBe(200);
        expect(mocks.revokeAllLocalRefreshTokens).toHaveBeenCalledWith("user_1", expect.anything());
        expect(mocks.updateMany).not.toHaveBeenCalled();
    });

    it("旧事件乱序到达时不覆盖新状态", async () => {
        mocks.findUnique.mockResolvedValue({
            id: "user_1",
            role: "user",
            previousRole: null,
            lastStatusEventAt: new Date("2026-11-05T12:00:00.000Z"),
        });
        const res = await POST(makeRequest(statusPayload({ timestamp: "2026-11-05T11:00:00.000Z" })));
        expect(res.status).toBe(200);
        expect(mocks.updateMany).not.toHaveBeenCalled();
        expect(mocks.statusEventCreate).not.toHaveBeenCalled();
        expect(mocks.revokeAllLocalRefreshTokens).not.toHaveBeenCalled();
    });

    it("限流命中返回 429", async () => {
        mocks.rateLimit.mockResolvedValue({ success: false, remaining: 0, reset: 0, limit: 60 });
        const res = await POST(makeRequest(statusPayload()));
        expect(res.status).toBe(429);
        expect(mocks.findUnique).not.toHaveBeenCalled();
    });
});
