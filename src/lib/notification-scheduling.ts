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

/**
 * 当前仅保留两个核心服务通知：
 * - report_ready：报告生成后立即入队并即时投递；
 * - retest：由主站每日 cron 通过 /api/internal/retest-due 按最近一次测肤扫描发送。
 * 生命周期回顾/产品建议/反馈邀请/换季推荐已停用，不再按报告排期。
 */
export function buildReportNotificationTasks(
    input: ReportNotificationSchedulingInput
): EnqueueNotificationInput[] {
    const { userId, sessionId, score, primaryConcern, reportUrl } = input;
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
    ];
}
