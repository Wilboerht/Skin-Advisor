import { NextRequest, NextResponse } from "next/server";
import { authorizeInternalRequest } from "@/lib/internal-api";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { parseAdvisorAnalyticsDays } from "@/lib/admin-analytics-window";
import { listAdminReports, type AdminReportSource } from "@/lib/admin-report-list";
import { logger } from "@/lib/logger";

export const maxDuration = 15;
export const dynamic = "force-dynamic";

/**
 * 内部接口：跨用户测肤报告列表。
 *
 * GET /api/internal/admin/reports?q=&days=7|30|90|all&source=all|ai|fallback&page=&limit=
 *
 * - 仅返回报告摘要和脱敏手机号，不返回完整 analysisResult
 * - 只包含已完成、未归档且仍关联用户的报告，保证主站详情链接可打开
 */
export async function GET(request: NextRequest) {
    const auth = await authorizeInternalRequest(request, {
        legacy: "bearer-advisor-secret",
        requireSigned: true,
        allowedProjects: ["advisor"],
    });
    if (!auth.ok) {
        return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
    }

    const ip = getClientIP(request);
    const limitResult = await rateLimit(`internal-admin-reports-ip-${ip}`, "default", {
        maxRequests: 120,
        windowMs: 60 * 1000,
    });
    if (!limitResult.success) {
        return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim().slice(0, 64);
    const daysParam = searchParams.get("days");
    const days = daysParam === "all" ? null : parseAdvisorAnalyticsDays(daysParam);
    if (daysParam !== "all" && days === null) {
        return NextResponse.json({ error: "Invalid days" }, { status: 400 });
    }

    const sourceParam = searchParams.get("source") || "all";
    const source: AdminReportSource =
        sourceParam === "ai" || sourceParam === "fallback" ? sourceParam : null;
    if (sourceParam !== "all" && source === null) {
        return NextResponse.json({ error: "Invalid source" }, { status: 400 });
    }

    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));

    try {
        const data = await listAdminReports({ q, days, source, page, limit });
        return NextResponse.json({ success: true, data });
    } catch (error) {
        logger.error("[internal/admin/reports] failed", { error: String(error) });
        return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
}
