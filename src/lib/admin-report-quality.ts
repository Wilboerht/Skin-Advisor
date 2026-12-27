import prisma from "@/lib/prisma";
import {
  advisorAnalyticsWindowKey,
  resolveAdvisorAnalyticsWindow,
  type AdvisorAnalyticsDays,
} from "@/lib/admin-analytics-window";
import { bumpSharedCacheVersion, getSharedCacheVersion } from "@/lib/shared-cache";

export const ADMIN_REPORT_QUALITY_DAYS = 30;

export interface AdminReportQualitySourceCount {
  source: string;
  count: number;
}

export interface AdminRecentFallback {
  sessionId: string;
  userId: string | null;
  model: string | null;
  fallbackReason: string | null;
  diagnosisFindingCount: number;
  issueCount: number;
  durationMs: number | null;
  createdAt: Date;
}

export interface AdminReportQualitySummary {
  days: number;
  totalReports: number;
  aiNarrative: number;
  fallback: number;
  fallbackRate: number;
  avgDurationMs: number;
  avgQueueWaitMs: number;
  avgTextGenerationMs: number;
  avgProductSelectionMs: number;
  avgPersistMs: number;
  avgDiagnosisFindingCount: number;
  avgIssueCount: number;
  avgCoverageScored: number;
  bySource: AdminReportQualitySourceCount[];
}

const CACHE_TTL_MS = 30_000;
const CACHE_NAMESPACE = "admin-report-quality";
const cache = new Map<
  string,
  { value: AdminReportQualitySummary; expiresAt: number; version: number }
>();
const inflight = new Map<string, Promise<AdminReportQualitySummary>>();

/** 测试/后台需要立即刷新时使用 */
export function invalidateAdminReportQualityCache(): void {
  cache.clear();
  inflight.clear();
  void bumpSharedCacheVersion(CACHE_NAMESPACE);
}

export async function getAdminReportQualitySummary(
  days: AdvisorAnalyticsDays | number = ADMIN_REPORT_QUALITY_DAYS,
  offsetDays = 0,
): Promise<AdminReportQualitySummary> {
  const window = resolveAdvisorAnalyticsWindow(days, offsetDays);
  const key = advisorAnalyticsWindowKey(window.days, window.offsetDays);
  const version = await getSharedCacheVersion(CACHE_NAMESPACE);

  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now() && cached.version === version) return cached.value;

  const pending = inflight.get(key);
  if (pending) return pending;

  const task = loadAdminReportQualitySummary(
    window.from,
    window.to,
    window.days,
  )
    .then((value) => {
      cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS, version });
      if (cache.size > 20) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, task);
  return task;
}

/**
 * 最近的规则兜底会话，供主站控制中台逐条下钻到完整报告。
 * 只返回会话/用户 ID 与兜底原因，不返回姓名/手机等 PII。
 */
export async function getAdminRecentFallbacks(
  days: AdvisorAnalyticsDays | number = ADMIN_REPORT_QUALITY_DAYS,
  limit = 5,
): Promise<AdminRecentFallback[]> {
  const window = resolveAdvisorAnalyticsWindow(days, 0);
  const take = Math.min(50, Math.max(1, Math.floor(limit)));
  return prisma.reportQualityLog.findMany({
    where: {
      createdAt: { gte: window.from, lt: window.to },
      narrativeSource: "fallback",
    },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      sessionId: true,
      userId: true,
      model: true,
      fallbackReason: true,
      diagnosisFindingCount: true,
      issueCount: true,
      durationMs: true,
      createdAt: true,
    },
  });
}

async function loadAdminReportQualitySummary(
  from: Date,
  to: Date,
  days: number,
): Promise<AdminReportQualitySummary> {
  const where = { createdAt: { gte: from, lt: to } };
  const [aggregate, sourceGroups] = await Promise.all([
    prisma.reportQualityLog.aggregate({
      where,
      _count: { id: true },
      _avg: {
        durationMs: true,
        diagnosisFindingCount: true,
        issueCount: true,
        coverageScored: true,
        queueWaitMs: true,
        textGenerationMs: true,
        productSelectionMs: true,
        persistMs: true,
      },
    }),
    prisma.reportQualityLog.groupBy({
      by: ["narrativeSource"],
      where,
      _count: { id: true },
    }),
  ]);

  const totalReports = aggregate._count.id;
  const fallback =
    sourceGroups.find((item) => item.narrativeSource === "fallback")?._count
      .id ?? 0;
  const fallbackRate =
    totalReports > 0 ? Math.round((fallback / totalReports) * 1000) / 10 : 0;

  return {
    days,
    totalReports,
    aiNarrative: Math.max(0, totalReports - fallback),
    fallback,
    fallbackRate,
    avgDurationMs: aggregate._avg.durationMs ?? 0,
    avgQueueWaitMs: aggregate._avg.queueWaitMs ?? 0,
    avgTextGenerationMs: aggregate._avg.textGenerationMs ?? 0,
    avgProductSelectionMs: aggregate._avg.productSelectionMs ?? 0,
    avgPersistMs: aggregate._avg.persistMs ?? 0,
    avgDiagnosisFindingCount: aggregate._avg.diagnosisFindingCount ?? 0,
    avgIssueCount: aggregate._avg.issueCount ?? 0,
    avgCoverageScored: aggregate._avg.coverageScored ?? 0,
    bySource: sourceGroups.map((item) => ({
      source: item.narrativeSource,
      count: item._count.id,
    })),
  };
}
