import type { EnqueueNotificationInput } from "@/lib/notifications";
import type { ProductRecommendation } from "@/lib/recommendations";

export interface ReportNotificationSchedulingInput {
    userId: string;
    sessionId: string;
    completedAt: Date;
    userName: string;
    score: number;
    primaryConcern: string;
    reportUrl: string;
    product?: ProductRecommendation;
}

export function buildReportNotificationTasks(
    input: ReportNotificationSchedulingInput
): EnqueueNotificationInput[] {
    const {
        userId,
        sessionId,
        completedAt,
        userName,
        score,
        primaryConcern,
        reportUrl,
        product,
    } = input;
    return [
        {
            type: "report_ready",
            userId,
            sessionId,
            dedupeKey: `report-ready:${sessionId}:${userId}`,
            payload: {
                userId,
                templateType: "report_ready",
                score,
                primaryConcern,
                reportUrl,
                sessionId,
            },
        },
        {
            type: "lifecycle_day1",
            userId,
            sessionId,
            dedupeKey: `lifecycle:day1:${sessionId}:${userId}`,
            nextAttemptAt: new Date(completedAt.getTime() + 86_400_000),
            payload: {
                userId,
                templateType: "lifecycle_day1",
                score,
                primaryConcern,
                reportUrl,
                sessionId,
                userName,
            },
        },
        {
            type: "lifecycle_day3",
            userId,
            sessionId,
            dedupeKey: `lifecycle:day3:${sessionId}:${userId}`,
            nextAttemptAt: new Date(completedAt.getTime() + 3 * 86_400_000),
            payload: {
                userId,
                sessionId,
                templateType: "lifecycle_day3",
                userName,
                reportUrl,
                productName: product?.name || "推荐产品",
            },
        },
        {
            type: "lifecycle_day7",
            userId,
            sessionId,
            dedupeKey: `lifecycle:day7:${sessionId}:${userId}`,
            nextAttemptAt: new Date(completedAt.getTime() + 7 * 86_400_000),
            payload: {
                userId,
                sessionId,
                templateType: "lifecycle_day7",
                userName,
                reportUrl,
                feedbackUrl: reportUrl,
            },
        },
        // 复测提醒统一由主站 cron 通过 /api/internal/retest-due 按“用户最近一次测肤”扫描发送，
        // 子站不再按 session 排期，避免重复发送、已复测仍提醒以及绕过主站偏好/幂等键。
    ];
}
