import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    upsert: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
    count: vi.fn(),
    findFirst: vi.fn(),
    fetch: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        ssoRevocationTask: {
            upsert: mocks.upsert,
            findMany: mocks.findMany,
            updateMany: mocks.updateMany,
            deleteMany: mocks.deleteMany,
            count: mocks.count,
            findFirst: mocks.findFirst,
        },
    },
}));
vi.mock("@/lib/auth-config", () => ({
    getJwtSecret: () => new TextEncoder().encode("test-secret-at-least-32-characters-long"),
}));
vi.mock("@/lib/sso-config", () => ({ SSO_SERVER_BASE_URL: "https://sso.internal" }));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { revokeSsoToken, retrySsoRevocationTasks } from "./sso-revocation";

beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SSO_CLIENT_ID = "client-1";
    process.env.SSO_CLIENT_SECRET = "secret-1";
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.upsert.mockResolvedValue({});
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.deleteMany.mockResolvedValue({ count: 1 });
    mocks.count.mockResolvedValue(0);
    mocks.findFirst.mockResolvedValue(null);
});

describe("SSO revocation persistence", () => {
    it("失败时加密入队，cron 解密重试成功后删除", async () => {
        mocks.fetch.mockResolvedValue({ ok: false, status: 500 });
        const token = "refresh-token-sensitive-value";
        await expect(revokeSsoToken(token, "refresh_token")).resolves.toBe(false);
        expect(mocks.fetch).toHaveBeenCalledTimes(2);
        expect(mocks.upsert).toHaveBeenCalledTimes(1);

        const queued = mocks.upsert.mock.calls[0][0].create;
        expect(queued.tokenCiphertext).not.toContain(token);
        expect(queued.tokenHash).toMatch(/^[a-f0-9]{64}$/);

        mocks.findMany.mockResolvedValue([{
            id: "task-1",
            ...queued,
            nextRetryAt: new Date(),
            attempts: 0,
        }]);
        mocks.fetch.mockReset();
        mocks.fetch.mockResolvedValue({ ok: true, status: 200 });

        await expect(retrySsoRevocationTasks()).resolves.toMatchObject({ revoked: 1, failed: 0, expired: 0 });
        const retryBody = mocks.fetch.mock.calls[0][1].body as URLSearchParams;
        expect(retryBody.get("token")).toBe(token);
        expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { id: "task-1" } });
    });

    it("重试按配置的并发上限执行", async () => {
        mocks.fetch.mockResolvedValue({ ok: false, status: 500 });
        await revokeSsoToken("token-for-concurrency", "refresh_token");
        const queued = mocks.upsert.mock.calls[0][0].create;
        mocks.findMany.mockResolvedValue(Array.from({ length: 6 }, (_, index) => ({
            ...queued,
            id: `task-${index}`,
            nextRetryAt: new Date(),
            attempts: 0,
        })));

        let active = 0;
        let maxActive = 0;
        mocks.fetch.mockReset();
        mocks.fetch.mockImplementation(async () => {
            active++;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, 20));
            active--;
            return { ok: true, status: 200 };
        });

        await expect(retrySsoRevocationTasks({
            limit: 6,
            concurrency: 2,
            timeBudgetMs: 1000,
        })).resolves.toMatchObject({ revoked: 6, failed: 0, expired: 0 });
        expect(maxActive).toBeLessThanOrEqual(2);
    });
});


    it("永久 4xx 和剩余积压会进入监控指标", async () => {
        mocks.fetch.mockResolvedValue({ ok: false, status: 500 });
        await revokeSsoToken("token-for-permanent-failure", "refresh_token");
        const queued = mocks.upsert.mock.calls[0][0].create;
        mocks.findMany.mockResolvedValue([{
            ...queued,
            id: "task-permanent",
            nextRetryAt: new Date(),
            attempts: 2,
        }]);
        mocks.fetch.mockReset();
        mocks.fetch.mockResolvedValue({ ok: false, status: 401 });
        mocks.count.mockResolvedValue(1);
        const oldest = new Date("2026-12-01T00:00:00Z");
        mocks.findFirst.mockResolvedValue({ nextRetryAt: oldest });

        await expect(retrySsoRevocationTasks()).resolves.toMatchObject({
            failed: 1,
            remaining: 1,
            maxAttempts: 3,
            permanentFailures: 1,
            oldestRetryAt: oldest.toISOString(),
        });
    });
