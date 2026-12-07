import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    status: "ready",
    set: vi.fn(),
    exists: vi.fn(),
    get: vi.fn(),
    del: vi.fn(),
    eval: vi.fn(),
    connect: vi.fn(),
}));

vi.mock("ioredis", () => ({
    default: class RedisMock {
        status = mocks.status;
        on() { return this; }
        disconnect() {}
        connect = mocks.connect;
        set = mocks.set;
        exists = mocks.exists;
        get = mocks.get;
        del = mocks.del;
        eval = mocks.eval;
    },
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.status = "ready";
    mocks.set.mockRejectedValue(new Error("redis down"));
    mocks.exists.mockRejectedValue(new Error("redis down"));
    mocks.get.mockRejectedValue(new Error("redis down"));
    mocks.del.mockRejectedValue(new Error("redis down"));
    mocks.eval.mockRejectedValue(new Error("redis down"));
    mocks.connect.mockRejectedValue(new Error("redis down"));
});

afterEach(() => {
    delete process.env.REDIS_URL;
});

describe("distributed-state failure policy", () => {
    it("未配置 Redis 时允许单实例内存状态", async () => {
        delete process.env.REDIS_URL;
        const state = await import("./distributed-state");
        await expect(state.consumeOnce("test", "once", 1000)).resolves.toBe(true);
        await expect(state.consumeOnce("test", "once", 1000)).resolves.toBe(false);
        await expect(state.exists("test", "once")).resolves.toBe(true);
        await expect(state.put("test", "revoked", 1000)).resolves.toBe(true);
        await expect(state.consumeDistributedRateLimit("ip", 1, 1000)).resolves.toBeNull();
    });

    it("配置了 Redis 但无法连接时不回退内存", async () => {
        process.env.REDIS_URL = "redis://127.0.0.1:6379/0";
        mocks.status = "connecting";
        const state = await import("./distributed-state");
        await expect(state.consumeOnce("test", "nonce", 1000)).resolves.toBe(false);
    });

    it("Redis 命令失败时安全操作全部 fail-closed", async () => {
        process.env.REDIS_URL = "redis://127.0.0.1:6379/0";
        const state = await import("./distributed-state");
        await expect(state.consumeOnce("test", "nonce", 1000)).resolves.toBe(false);
        await expect(state.exists("test", "nonce")).resolves.toBe(true);
        await expect(state.put("test", "revoked", 1000)).resolves.toBe(false);
        await expect(state.readSharedJson("test", "result")).resolves.toEqual({ available: false });
        await expect(state.writeSharedJson("test", "result", null, 1000)).resolves.toBe(false);
        await expect(state.release("test", "nonce")).rejects.toThrow("redis down");
        await expect(state.consumeDistributedRateLimit("ip", 1, 1000)).resolves.toMatchObject({
            success: false,
            remaining: 0,
            degraded: true,
        });
    });
});
