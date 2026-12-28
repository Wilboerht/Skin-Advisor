import { describe, expect, it } from "vitest";
import { buildReportNotificationTasks } from "./notification-scheduling";

const completedAt = new Date("2026-11-01T00:00:00.000Z");

describe("buildReportNotificationTasks", () => {
    it("创建即时与预约通知，去重键和时间语义一致", () => {
        const tasks = buildReportNotificationTasks({
            userId: "user-1",
            sessionId: "session-1",
            completedAt,
            userName: "用户 A",
            score: 82,
            primaryConcern: "色斑",
            reportUrl: "https://smart.example.com/reports/session-1",
            product: {
                id: "product-1",
                name: "产品 A",
                category: "精华",
                image: "/product.png",
                price: "100",
                reason: "适合",
            },
        });

        expect(tasks.map((task) => task.type)).toEqual([
            "report_ready",
            "lifecycle_day1",
            "lifecycle_day3",
            "lifecycle_day7",
        ]);
        expect(tasks[0].nextAttemptAt).toBeUndefined();
        expect(tasks[1].nextAttemptAt?.toISOString()).toBe("2026-11-02T00:00:00.000Z");
        expect(tasks[2].nextAttemptAt?.toISOString()).toBe("2026-11-04T00:00:00.000Z");
        expect(tasks[3].nextAttemptAt?.toISOString()).toBe("2026-11-08T00:00:00.000Z");
        expect(tasks[0].dedupeKey).toBe("report-ready:session-1:user-1");
        expect(tasks[2].payload).not.toHaveProperty("productUrl");
        expect(tasks[2].payload).toMatchObject({
            reportUrl: "https://smart.example.com/reports/session-1",
            productName: "产品 A",
        });
        expect(tasks[3].payload).toMatchObject({
            reportUrl: "https://smart.example.com/reports/session-1",
            feedbackUrl: "https://smart.example.com/reports/session-1",
        });
    });
});
