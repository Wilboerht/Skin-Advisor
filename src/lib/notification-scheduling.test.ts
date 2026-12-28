import { describe, expect, it } from "vitest";
import { buildReportNotificationTasks } from "./notification-scheduling";

const completedAt = new Date("2026-11-01T00:00:00.000Z");

describe("buildReportNotificationTasks", () => {
    it("仅为报告完成通知创建即时任务，不再排期生命周期提醒", () => {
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

        expect(tasks.map((task) => task.type)).toEqual(["report_ready"]);
        expect(tasks[0].nextAttemptAt).toBeUndefined();
        expect(tasks[0].dedupeKey).toBe("report-ready:session-1:user-1");
        expect(tasks[0].payload).toEqual({
            userId: "user-1",
            templateType: "report_ready",
            score: 82,
            primaryConcern: "色斑",
            reportUrl: "https://smart.example.com/reports/session-1",
            sessionId: "session-1",
        });
    });
});
