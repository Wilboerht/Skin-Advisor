import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    settingUpsert: vi.fn(),
    settingDeleteMany: vi.fn(),
    settingFindMany: vi.fn(),
    settingUpdate: vi.fn(),
    settingFindUnique: vi.fn(),
    createSigned: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        setting: {
            upsert: mocks.settingUpsert,
            deleteMany: mocks.settingDeleteMany,
            findMany: mocks.settingFindMany,
            update: mocks.settingUpdate,
            findUnique: mocks.settingFindUnique,
        },
    },
}));
vi.mock("@/lib/internal-api", () => ({
    createSignedInternalApiHeaders: (...args: unknown[]) => mocks.createSigned(...args),
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import {
    enqueueMainConsentSync,
    mainConsentSyncPendingKey,
    processPendingMainConsentSync,
    syncOrQueueMainConsent,
} from "../main-consent-sync";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
    vi.clearAllMocks();
    mocks.createSigned.mockResolvedValue({ headers: { "X-Test": "1" } });
    mocks.settingUpsert.mockResolvedValue({});
    mocks.settingDeleteMany.mockResolvedValue({ count: 1 });
    mocks.settingUpdate.mockResolvedValue({});
    mocks.settingFindMany.mockResolvedValue([]);
});

describe("main-consent-sync", () => {
    it("同步成功清理待同步队列", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
        const state = await syncOrQueueMainConsent({ userId: "u1", action: "grant" });
        expect(state).toBe("ok");
        expect(mocks.settingDeleteMany).toHaveBeenCalledWith({
            where: { key: mainConsentSyncPendingKey("u1") },
        });
        expect(mocks.settingUpsert).not.toHaveBeenCalled();
    });

    it("可重试失败落持久化队列并返回 queued", async () => {
        fetchMock.mockResolvedValue(new Response("err", { status: 503 }));
        const state = await syncOrQueueMainConsent({
            userId: "u1",
            action: "revoke",
            document: "PRIVACY",
        });
        expect(state).toBe("queued");
        expect(mocks.settingUpsert).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { key: mainConsentSyncPendingKey("u1") },
                update: expect.objectContaining({
                    value: expect.objectContaining({
                        action: "revoke",
                        document: "PRIVACY",
                        attempts: 0,
                    }),
                }),
            })
        );
        expect(mocks.settingDeleteMany).not.toHaveBeenCalled();
    });

    it("未配置内部密钥 skipped 时保留既有队列并入队当前意图，不误删 pending", async () => {
        mocks.createSigned.mockResolvedValue(null);
        const state = await syncOrQueueMainConsent({ userId: "u1", action: "grant" });
        expect(state).toBe("ok");
        expect(mocks.settingDeleteMany).not.toHaveBeenCalled();
        expect(mocks.settingUpsert).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { key: mainConsentSyncPendingKey("u1") },
                update: expect.objectContaining({
                    value: expect.objectContaining({ action: "grant", attempts: 0 }),
                }),
            })
        );
    });

    it("cron 重放遇到 skipped 保留队列行等待配置恢复", async () => {
        mocks.settingFindMany.mockResolvedValue([
            {
                key: mainConsentSyncPendingKey("u1"),
                value: {
                    action: "grant",
                    document: undefined,
                    attempts: 2,
                    updatedAt: new Date().toISOString(),
                },
            },
        ]);
        mocks.createSigned.mockResolvedValue(null);
        const stats = await processPendingMainConsentSync();
        expect(stats).toEqual({ processed: 1, synced: 0, failed: 1, dropped: 0 });
        expect(mocks.settingDeleteMany).not.toHaveBeenCalled();
        expect(mocks.settingUpdate).not.toHaveBeenCalled();
    });

    it("cron 重放成功后删除队列行", async () => {
        mocks.settingFindMany.mockResolvedValue([
            {
                key: mainConsentSyncPendingKey("u2"),
                value: { action: "revoke", document: "PRIVACY", attempts: 1 },
            },
        ]);
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
        const stats = await processPendingMainConsentSync();
        expect(stats.synced).toBe(1);
        expect(mocks.settingDeleteMany).toHaveBeenCalledWith({
            where: { key: mainConsentSyncPendingKey("u2") },
        });
    });

    it("cron 重放失败累计 attempts 达到上限后丢弃", async () => {
        mocks.settingFindMany.mockResolvedValue([
            {
                key: mainConsentSyncPendingKey("u3"),
                value: { action: "grant", attempts: 19 },
            },
        ]);
        fetchMock.mockResolvedValue(new Response("err", { status: 500 }));
        const stats = await processPendingMainConsentSync();
        expect(stats).toEqual({ processed: 1, synced: 0, failed: 0, dropped: 1 });
        expect(mocks.settingDeleteMany).toHaveBeenCalledWith({
            where: { key: mainConsentSyncPendingKey("u3") },
        });
    });

    it("enqueue 使用原子 upsert 重置为最新意图", async () => {
        const ok = await enqueueMainConsentSync({ userId: "u4", action: "grant" });
        expect(ok).toBe(true);
        expect(mocks.settingFindUnique).not.toHaveBeenCalled();
        expect(mocks.settingUpsert).toHaveBeenCalledWith(
            expect.objectContaining({
                update: expect.objectContaining({
                    value: expect.objectContaining({ attempts: 0, action: "grant" }),
                }),
            })
        );
    });
});
