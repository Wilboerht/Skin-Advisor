import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSubsiteAccountDisabled } from "@/lib/sso-auth";
import { accountDisabledResponse } from "@/lib/api-response";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { getPreviousSummaryForUser } from "@/lib/report/previous-summary";
import { enforceDataConsent } from "@/lib/consent-guard";
import { logger } from "@/lib/logger";

const SESSION_ID_RE = /^[0-9A-Za-z-]{8,128}$/;

/**
 * 上一份测肤报告摘要（含归档冷层，用于趋势对比）
 * GET /api/advisor/reports/previous-summary?before=<ISO>&exclude=<sessionId>
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user) {
        if (await isSubsiteAccountDisabled(req)) return accountDisabledResponse();
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const consentError = await enforceDataConsent(user.id);
    if (consentError) return consentError;

    const ip = getClientIP(req);
    const limit = await rateLimit(`report-previous-summary-${ip}`, "default", {
        maxRequests: 60,
        windowMs: 60 * 1000,
    });
    if (!limit.success) {
        return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
    }

    try {
        const { searchParams } = new URL(req.url);
        const beforeRaw = searchParams.get("before");
        const before = beforeRaw ? new Date(beforeRaw) : null;
        const exclude = (searchParams.get("exclude") || "").trim();
        if (beforeRaw && (!before || Number.isNaN(before.getTime()))) {
            return NextResponse.json({ error: "无效的 before 参数" }, { status: 400 });
        }
        if (exclude && !SESSION_ID_RE.test(exclude)) {
            return NextResponse.json({ error: "无效的 exclude 参数" }, { status: 400 });
        }

        const summary = await getPreviousSummaryForUser(user.id, {
            before,
            excludeSessionId: exclude || null,
        });
        return NextResponse.json({ summary });
    } catch (e) {
        logger.error("[reports/previous-summary] failed", { error: String(e) });
        return NextResponse.json({ error: "加载上一份报告摘要失败" }, { status: 500 });
    }
}
