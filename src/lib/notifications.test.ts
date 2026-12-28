import { beforeEach, describe, expect, it, vi } from "vitest";
import { enqueueNotification, processNotificationTasks, type NotificationDb } from "./notifications";
import { deliverWechatTemplate } from "./notification-delivery";

vi.mock("./notification-delivery", () => ({
    deliverWechatTemplate: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ default: {} }));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn() },
}));

const delivery = vi.mocked(deliverWechatTemplate);

function task(overrides: Record<string, unknown> = {}) {
    return {
        id: "task-1",
        type: "report_ready",
        channel: "wechat",
        userId: "user-1",
        sessionId: "session-1",
        dedupeKey: "report-ready:session-1:user-1",
        payload: { userId: "user-1", score: 80 },
        status: "PENDING",
        attempts: 0,
        nextAttemptAt: new Date(),
        leaseToken: null,
        leaseExpiresAt: null,
        createdAt: new Date(),
        ...overrides,
    };
}

function database(rows = [task()]) {
    const notificationTask = {
        upsert: vi.fn(),
        findMany: vi.fn().mockResolvedValue(rows),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    const db = {
        notificationTask,
        notificationPreference: { findUnique: vi.fn().mockResolvedValue(null) },
        notificationDailyQuota: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        $queryRaw: vi.fn().mockResolvedValue([{ count: 1 }]),
    } as unknown as NotificationDb;
    return { notificationTask, db };
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("notification outbox", () => {
    it("按 dedupeKey 幂等入队且不重写已有任务", async () => {
        const { db, notificationTask } = database();
        await enqueueNotification({
            type: "report_ready",
            userId: "user-1",
            sessionId: "session-1",
            dedupeKey: "unique-key",
            payload: { userId: "user-1" },
        }, db);
        expect(notificationTask.upsert).toHaveBeenCalledWith({
            where: { dedupeKey: "unique-key" },
            create: expect.objectContaining({ status: "PENDING" }),
            update: {},
        });
    });

    it("主站接收后结束租约并标记 ACCEPTED", async () => {
        const { db, notificationTask } = database();
        delivery.mockResolvedValue({ success: true, retryable: false, status: 200 });
        const stats = await processNotificationTasks({ limit: 1 }, db);
        expect(stats).toMatchObject({ claimed: 1, accepted: 1, dead: 0 });
        expect(notificationTask.updateMany).toHaveBeenNthCalledWith(2, {
            where: { id: "task-1", leaseToken: expect.any(String) },
            data: expect.objectContaining({
                status: "ACCEPTED",
                acceptedAt: expect.any(Date),
                upstreamTaskIds: [],
                leaseToken: null,
                leaseExpiresAt: null,
                nextAttemptAt: null,
            }),
        });
    });

    it("临时失败进入 RETRY 并保留补偿时间", async () => {
        const { db, notificationTask } = database();
        delivery.mockResolvedValue({ success: false, retryable: true, status: 503, error: "upstream unavailable" });
        const stats = await processNotificationTasks({ limit: 1 }, db);
        expect(stats).toMatchObject({ claimed: 1, retrying: 1, accepted: 0 });
        expect(notificationTask.updateMany).toHaveBeenNthCalledWith(2, {
            where: { id: "task-1", leaseToken: expect.any(String) },
            data: expect.objectContaining({ status: "RETRY", nextAttemptAt: expect.any(Date) }),
        });
    });

    it("永久失败或达到次数上限进入 DEAD", async () => {
        const { db, notificationTask } = database([task({ attempts: 9 })]);
        delivery.mockResolvedValue({ success: false, retryable: true, error: "still failing" });
        const stats = await processNotificationTasks({ limit: 1 }, db);
        expect(stats.dead).toBe(1);
        expect(notificationTask.updateMany).toHaveBeenNthCalledWith(2, {
            where: { id: "task-1", leaseToken: expect.any(String) },
            data: expect.objectContaining({ status: "DEAD", nextAttemptAt: null }),
        });
    });

    it("已停用的通知类型直接取消，不校验偏好也不调用上游", async () => {
        const { db } = database([task({ type: "lifecycle_day3" })]);
        const stats = await processNotificationTasks({ limit: 1 }, db);
        expect(stats.cancelled).toBe(1);
        expect(db.notificationPreference.findUnique).not.toHaveBeenCalled();
        expect(delivery).not.toHaveBeenCalled();
    });

    it("用户关闭通知类型时标记 CANCELLED，不调用上游", async () => {
        const { db } = database();
        db.notificationPreference.findUnique = vi.fn().mockResolvedValue({ enabled: false });
        const stats = await processNotificationTasks({ limit: 1 }, db);
        expect(stats.cancelled).toBe(1);
        expect(delivery).not.toHaveBeenCalled();
    });

    it("达到频率上限时延迟到下一自然日", async () => {
        const { db } = database();
        db.$queryRaw = vi.fn().mockResolvedValue([]);
        const stats = await processNotificationTasks({ limit: 1 }, db);
        expect(stats.retrying).toBe(1);
        expect(delivery).not.toHaveBeenCalled();
    });

    it("按并发上限处理任务，避免串行超时", async () => {
        const rows = Array.from({ length: 8 }, (_, index) => task({
            id: `task-${index}`,
            dedupeKey: `key-${index}`,
        }));
        const { db } = database(rows);
        let active = 0;
        let maxActive = 0;
        delivery.mockImplementation(async () => {
            active++;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            active--;
            return { success: true, retryable: false, status: 200 };
        });
        const stats = await processNotificationTasks({ limit: 10, concurrency: 3 }, db);
        expect(stats.accepted).toBe(8);
        expect(maxActive).toBeGreaterThan(1);
        expect(maxActive).toBeLessThanOrEqual(3);
    });

    it("竞争认领失败时不会发送", async () => {
        const { db, notificationTask } = database();
        notificationTask.updateMany.mockResolvedValue({ count: 0 });
        const stats = await processNotificationTasks({ limit: 1 }, db);
        expect(stats.leaseLost).toBe(1);
        expect(delivery).not.toHaveBeenCalled();
    });
});
