import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupNotificationTasks, requeueNotificationTasks } from "./notifications";

const { deleteNotificationTask, updateNotificationTask, deleteQuota } = vi.hoisted(() => ({
    deleteNotificationTask: vi.fn(),
    updateNotificationTask: vi.fn(),
    deleteQuota: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        notificationTask: {
            deleteMany: deleteNotificationTask,
            updateMany: updateNotificationTask,
        },
        notificationDailyQuota: { deleteMany: deleteQuota },
    },
}));
vi.mock("@/lib/notification-delivery", () => ({ deliverWechatTemplate: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
    vi.clearAllMocks();
    deleteNotificationTask.mockResolvedValue({ count: 2 });
    updateNotificationTask.mockResolvedValue({ count: 2 });
    deleteQuota.mockResolvedValue({ count: 3 });
});

describe("cleanupNotificationTasks", () => {
    it("按终态分别清理通知，并清理短期频控记录", async () => {
        const result = await cleanupNotificationTasks();
        expect(result).toEqual({ sent: 2, dead: 2, cancelled: 2, quotas: 3 });
        expect(deleteNotificationTask).toHaveBeenCalledTimes(3);
        expect(deleteNotificationTask).toHaveBeenCalledWith({
            where: {
                status: { in: ["DELIVERED", "SENT"] },
                OR: [
                    { sentAt: { lt: expect.any(Date) } },
                    { sentAt: null, updatedAt: { lt: expect.any(Date) } },
                ],
            },
        });
        expect(deleteNotificationTask).toHaveBeenCalledWith({
            where: { status: "DEAD", updatedAt: { lt: expect.any(Date) } },
        });
        expect(deleteNotificationTask).toHaveBeenCalledWith({
            where: { status: "CANCELLED", updatedAt: { lt: expect.any(Date) } },
        });
        expect(deleteQuota).toHaveBeenCalledWith({ where: { date: { lt: expect.any(Date) } } });
    });

    it("重放仅重置 DEAD 任务", async () => {
        const count = await requeueNotificationTasks(["task-1", "task-2"]);
        expect(count).toBe(2);
        expect(updateNotificationTask).toHaveBeenCalledWith({
            where: { status: "DEAD", id: { in: ["task-1", "task-2"] } },
            data: expect.objectContaining({
                status: "PENDING",
                attempts: 0,
                nextAttemptAt: expect.any(Date),
                lastError: null,
            }),
        });
    });
});
