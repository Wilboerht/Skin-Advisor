import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { getNotificationBacklogStats, processNotificationTasks } from "@/lib/notifications";
import { sendAlert } from "@/lib/alerting";
import { logger } from "@/lib/logger";
import { reconcileWithErrorLogging } from "@/lib/notification-reconciliation";
import { scheduleSeasonChangeCampaign } from "@/lib/season-change";

export const maxDuration = 90;
let hadDeadTasks = false;

function isAuthorized(request: NextRequest): boolean {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) return process.env.NODE_ENV !== "production";
    const authorization = request.headers.get("authorization") || "";
    const provided = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    const a = Buffer.from(provided);
    const b = Buffer.from(cronSecret);
    return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
    if (!isAuthorized(request)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const reconciliation = await reconcileWithErrorLogging({ limit: 100 });
        let seasonChange: Awaited<ReturnType<typeof scheduleSeasonChangeCampaign>>;
        try {
            seasonChange = await scheduleSeasonChangeCampaign();
        } catch (error) {
            logger.error("[Cron] season change scheduling failed", { error: String(error) });
            seasonChange = { scheduled: 0, candidates: 0, skippedReason: "error" };
        }
        const [stats, backlog] = await Promise.all([
            processNotificationTasks({ limit: 20, concurrency: 5 }),
            getNotificationBacklogStats(),
        ]);
        let alertDelivery: string | undefined;
        if (backlog.dead > 0) {
            hadDeadTasks = true;
            alertDelivery = (await sendAlert({
                key: `notification-worker-dead:${backlog.dead}:${backlog.oldestDeadAt ?? "unknown"}`,
                level: "error",
                title: "通知任务存在永久失败",
                message: `当前有 ${backlog.dead} 条 DEAD 通知（本轮新增 ${stats.dead + reconciliation.dead} 条），请检查内部 API 配置和上游错误。`,
                metadata: { ...stats, backlog, reconciliation },
            })).status;
        } else if (hadDeadTasks) {
            hadDeadTasks = false;
            alertDelivery = (await sendAlert({
                key: "notification-worker-recovered",
                level: "info",
                title: "通知死信已恢复",
                message: "当前没有 DEAD 通知任务。",
                metadata: { ...stats, backlog, reconciliation },
            })).status;
        }
        return NextResponse.json({
            success: true,
            deferred: stats.scanned === 20 || backlog.pending + backlog.retry > 0,
            stats,
            backlog,
            reconciliation,
            seasonChange,
            alertDelivery,
            timestamp: new Date().toISOString(),
        });
    } catch (error) {
        logger.error("[Cron] notifications failed", { error: String(error) });
        return NextResponse.json({ success: false, error: "通知任务处理失败" }, { status: 500 });
    }
}
