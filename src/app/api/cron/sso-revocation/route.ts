import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { retrySsoRevocationTasks } from "@/lib/sso-revocation";
import { logger } from "@/lib/logger";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) {
        return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
    }
    const provided = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : "";
    const a = Buffer.from(provided);
    const b = Buffer.from(cronSecret);
    if (a.length !== b.length || a.length === 0 || !timingSafeEqual(a, b)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const stats = await retrySsoRevocationTasks({
            limit: 50,
            concurrency: 8,
            timeBudgetMs: 45_000,
        });
        const failed = stats.failed > 0;
        if (failed) {
            logger.error("[SSO Revocation Cron] One or more revocations failed", { stats });
        }
        return NextResponse.json({
            success: !failed,
            deferred: stats.remaining > 0,
            timestamp: new Date().toISOString(),
            stats,
        }, { status: failed ? 503 : 200 });
    } catch (error) {
        logger.error("[SSO Revocation Cron] Failed", { error: String(error) });
        return NextResponse.json({ success: false, error: "Revocation retry failed" }, { status: 500 });
    }
}
