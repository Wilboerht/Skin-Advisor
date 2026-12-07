import { NextRequest, NextResponse } from "next/server";
import { authorizeInternalRequest } from "@/lib/internal-api";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { getAdminFunnelSummary } from "@/lib/admin-funnel";
import {
  getAdminRecentFallbacks,
  getAdminReportQualitySummary,
} from "@/lib/admin-report-quality";
import { getAdminAICostSummaryWindow } from "@/lib/admin-ai-costs";
import {
  ADVISOR_AI_SUCCESS_WARN_PERCENT,
  ADVISOR_REPORT_FALLBACK_WARN_PERCENT,
} from "@/config/ai";
import { parseAdvisorAnalyticsDays } from "@/lib/admin-analytics-window";
import { logger } from "@/lib/logger";

export const maxDuration = 15;
export const dynamic = "force-dynamic";

type AnalyticsSection = "funnel" | "reportQuality" | "aiCosts";

function withPrevious<T>(
  current: T,
  previous: PromiseSettledResult<T>,
): T & { previous?: T } {
  if (previous.status === "fulfilled") {
    return { ...current, previous: previous.value };
  }
  return current as T & { previous?: T };
}

/**
 * 内部接口：测肤子站管理端摘要（供主站控制中台概览卡片调用）
 *
 * GET /api/internal/admin/analytics?days=7|30|90
 *   → { success, data: { periodDays, funnel, reportQuality, aiCosts, thresholds, failed, generatedAt } }
 *
 * - 系统级接口，无 userId；HMAC 验签 + IP 限流
 * - 单个板块失败时返回 null，其余板块继续返回
 * - 每个板块附带上一同长度周期的 previous，供主站展示环比
 */
export async function GET(request: NextRequest) {
  const auth = await authorizeInternalRequest(request, {
    legacy: "bearer-advisor-secret",
    requireSigned: true,
    allowedProjects: ["advisor"],
  });
  if (!auth.ok) {
    const message =
      auth.reason === "advisor_secret_not_configured"
        ? "ADVISOR_INTERNAL_SECRET not configured"
        : "Unauthorized";
    return NextResponse.json(
      { error: message },
      { status: auth.status ?? 401 },
    );
  }

  const days = parseAdvisorAnalyticsDays(
    request.nextUrl.searchParams.get("days"),
  );
  if (days === null) {
    return NextResponse.json(
      { error: "Invalid days; expected 7, 30 or 90" },
      { status: 400 },
    );
  }

  const ip = getClientIP(request);
  const ipLimit = await rateLimit(
    `internal-admin-analytics-ip-${ip}`,
    "default",
    {
      maxRequests: 60,
      windowMs: 60 * 1000,
    },
  );
  if (!ipLimit.success) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const [
    funnelResult,
    previousFunnelResult,
    qualityResult,
    previousQualityResult,
    recentFallbacksResult,
    costResult,
    previousCostResult,
  ] = await Promise.allSettled([
    getAdminFunnelSummary(days),
    getAdminFunnelSummary(days, days),
    getAdminReportQualitySummary(days),
    getAdminReportQualitySummary(days, days),
    getAdminRecentFallbacks(days, 5),
    getAdminAICostSummaryWindow(days),
    getAdminAICostSummaryWindow(days, days),
  ]);

  const failed: AnalyticsSection[] = [];
  if (funnelResult.status === "rejected") {
    failed.push("funnel");
    logger.warn("[internal/admin/analytics] funnel unavailable", {
      error: String(funnelResult.reason),
    });
  } else if (previousFunnelResult.status === "rejected") {
    logger.warn("[internal/admin/analytics] previous funnel unavailable", {
      error: String(previousFunnelResult.reason),
    });
  }
  if (qualityResult.status === "rejected") {
    failed.push("reportQuality");
    logger.warn("[internal/admin/analytics] report quality unavailable", {
      error: String(qualityResult.reason),
    });
  } else if (previousQualityResult.status === "rejected") {
    logger.warn(
      "[internal/admin/analytics] previous report quality unavailable",
      {
        error: String(previousQualityResult.reason),
      },
    );
  }
  if (
    recentFallbacksResult.status === "rejected" &&
    qualityResult.status === "fulfilled"
  ) {
    logger.warn("[internal/admin/analytics] recent fallbacks unavailable", {
      error: String(recentFallbacksResult.reason),
    });
  }
  if (costResult.status === "rejected") {
    failed.push("aiCosts");
    logger.warn("[internal/admin/analytics] AI costs unavailable", {
      error: String(costResult.reason),
    });
  } else if (previousCostResult.status === "rejected") {
    logger.warn("[internal/admin/analytics] previous AI costs unavailable", {
      error: String(previousCostResult.reason),
    });
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        periodDays: days,
        funnel:
          funnelResult.status === "fulfilled"
            ? withPrevious(funnelResult.value, previousFunnelResult)
            : null,
        reportQuality:
          qualityResult.status === "fulfilled"
            ? {
                ...withPrevious(qualityResult.value, previousQualityResult),
                ...(recentFallbacksResult.status === "fulfilled"
                  ? { recentFallbacks: recentFallbacksResult.value }
                  : {}),
              }
            : null,
        aiCosts:
          costResult.status === "fulfilled"
            ? withPrevious(costResult.value, previousCostResult)
            : null,
        thresholds: {
          fallbackRatePercent: ADVISOR_REPORT_FALLBACK_WARN_PERCENT,
          aiSuccessRatePercent: ADVISOR_AI_SUCCESS_WARN_PERCENT,
        },
        failed,
        generatedAt: new Date().toISOString(),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
