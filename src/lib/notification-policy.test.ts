import { describe, expect, it, vi } from "vitest";
import {
    buildPrimaryConcern,
    isNotificationEnabled,
    releaseNotificationQuota,
    reserveNotificationQuota,
} from "./notification-policy";
import type { NotificationDb } from "./notifications";

describe("notification policy", () => {
    it("将报告关注点限制在主站允许的 100 字符内", () => {
        const concerns = Array.from({ length: 20 }, (_, index) => `关注问题${index}`.repeat(20));
        expect(buildPrimaryConcern(concerns).length).toBeLessThanOrEqual(100);
        expect(buildPrimaryConcern([])).toBe("肤色暗沉或不均");
    });

    it("用户设置优先于默认偏好", async () => {
        const db = {
            notificationPreference: {
                findUnique: vi.fn()
                    .mockResolvedValueOnce(null)
                    .mockResolvedValueOnce({ enabled: true }),
            },
        } as unknown as NotificationDb;
        await expect(isNotificationEnabled("user-1", "season_change", db)).resolves.toBe(false);
        await expect(isNotificationEnabled("user-1", "season_change", db)).resolves.toBe(true);
    });

    it("频控使用数据库原子 upsert，并可在发送失败时释放", async () => {
        const db = {
            $queryRaw: vi.fn().mockResolvedValue([{ count: 1 }]),
            notificationDailyQuota: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        } as unknown as NotificationDb;
        await expect(reserveNotificationQuota("user-1", "lifecycle_day3", db)).resolves.toBe(true);
        expect(db.$queryRaw).toHaveBeenCalledOnce();
        await releaseNotificationQuota("user-1", "lifecycle_day3", db);
        expect(db.notificationDailyQuota.updateMany).toHaveBeenCalledWith({
            where: {
                userId: "user-1",
                date: expect.any(Date),
                topic: "promotional",
                count: { gt: 0 },
            },
            data: { count: { decrement: 1 } },
        });
    });
});
