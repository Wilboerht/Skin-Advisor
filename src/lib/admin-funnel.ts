import prisma from "@/lib/prisma";
import {
  advisorAnalyticsWindowKey,
  resolveAdvisorAnalyticsWindow,
  type AdvisorAnalyticsDays,
} from "@/lib/admin-analytics-window";
import { bumpSharedCacheVersion, getSharedCacheVersion } from "@/lib/shared-cache";

export const ADMIN_FUNNEL_DAYS = 30;

export interface AdminFunnelCounts {
  total: number;
  questionnaireStarted: number;
  questionnaireCompleted: number;
  captureStarted: number;
  captureCompleted: number;
  faceAnalyzed: number;
  reportStarted: number;
  reportCompleted: number;
  resultViewed: number;
}

export interface AdminFunnelSummary {
  days: number;
  totalSessions: number;
  reportCompleted: number;
  resultViewed: number;
  reportCompletionRate: number;
}

const CACHE_TTL_MS = 30_000;
const CACHE_NAMESPACE = "admin-funnel";
const cache = new Map<
  string,
  { value: AdminFunnelCounts; expiresAt: number; version: number }
>();
const inflight = new Map<string, Promise<AdminFunnelCounts>>();

/** 测试/后台需要立即刷新时使用 */
export function invalidateAdminFunnelCache(): void {
  cache.clear();
  inflight.clear();
  void bumpSharedCacheVersion(CACHE_NAMESPACE);
}

export async function getAdminFunnelCounts(
  options: {
    days?: number;
    offsetDays?: number;
  } = {},
): Promise<AdminFunnelCounts> {
  const window = resolveAdvisorAnalyticsWindow(
    options.days ?? ADMIN_FUNNEL_DAYS,
    options.offsetDays ?? 0,
  );
  const key = advisorAnalyticsWindowKey(window.days, window.offsetDays);
  const version = await getSharedCacheVersion(CACHE_NAMESPACE);

  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now() && cached.version === version) return cached.value;

  const pending = inflight.get(key);
  if (pending) return pending;

  const task = loadAdminFunnelCounts(window.from, window.to)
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

export function toAdminFunnelSummary(
  counts: AdminFunnelCounts,
  days: number = ADMIN_FUNNEL_DAYS,
): AdminFunnelSummary {
  const reportCompletionRate =
    counts.total > 0
      ? Math.round((counts.reportCompleted / counts.total) * 1000) / 10
      : 0;

  return {
    days,
    totalSessions: counts.total,
    reportCompleted: counts.reportCompleted,
    resultViewed: counts.resultViewed,
    reportCompletionRate,
  };
}

export async function getAdminFunnelSummary(
  days: AdvisorAnalyticsDays | number = ADMIN_FUNNEL_DAYS,
  offsetDays = 0,
): Promise<AdminFunnelSummary> {
  const window = resolveAdvisorAnalyticsWindow(days, offsetDays);
  return toAdminFunnelSummary(
    await getAdminFunnelCounts({
      days: window.days,
      offsetDays: window.offsetDays,
    }),
    window.days,
  );
}

async function loadAdminFunnelCounts(
  from: Date,
  to: Date,
): Promise<AdminFunnelCounts> {
  // 单次 SQL 聚合查询；不把窗口内的 interactions JSON 全量拉到 Node 层，
  // 避免管理端漏斗页在大流量下把内存/序列化 CPU 打满。
  const rows = await prisma.$queryRaw<
    Array<{
      total: number;
      questionnaire_started: number;
      questionnaire_completed: number;
      capture_started: number;
      capture_completed: number;
      face_analyzed: number;
      report_started: number;
      report_completed: number;
      result_viewed: number;
    }>
  >`
        SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE "questionnaireStartedAt" IS NOT NULL
                OR "interactions" @> '[{"type":"questionnaire_start"}]'::jsonb)::int AS questionnaire_started,
            COUNT(*) FILTER (WHERE "questionnaireCompletedAt" IS NOT NULL
                OR "interactions" @> '[{"type":"questionnaire_complete"}]'::jsonb)::int AS questionnaire_completed,
            COUNT(*) FILTER (WHERE "faceScanStartedAt" IS NOT NULL
                OR "interactions" @> '[{"type":"face_scan_start"}]'::jsonb)::int AS capture_started,
            COUNT(*) FILTER (WHERE "interactions" @> '[{"type":"face_scan_complete"}]'::jsonb)::int AS capture_completed,
            COUNT(*) FILTER (WHERE "faceScanCompletedAt" IS NOT NULL)::int AS face_analyzed,
            COUNT(*) FILTER (WHERE "analysisStartedAt" IS NOT NULL
                OR "interactions" @> '[{"type":"analysis_start"}]'::jsonb)::int AS report_started,
            COUNT(*) FILTER (WHERE "completedAt" IS NOT NULL
                OR "interactions" @> '[{"type":"analysis_complete"}]'::jsonb)::int AS report_completed,
            COUNT(*) FILTER (WHERE "resultViewedAt" IS NOT NULL
                OR "interactions" @> '[{"type":"result_view"}]'::jsonb)::int AS result_viewed
        FROM "AdvisorSession"
        WHERE "createdAt" >= ${from} AND "createdAt" < ${to}
    `;
  const row = rows[0];

  if (!row) {
    return {
      total: 0,
      questionnaireStarted: 0,
      questionnaireCompleted: 0,
      captureStarted: 0,
      captureCompleted: 0,
      faceAnalyzed: 0,
      reportStarted: 0,
      reportCompleted: 0,
      resultViewed: 0,
    };
  }

  return {
    total: row.total,
    questionnaireStarted: row.questionnaire_started,
    questionnaireCompleted: row.questionnaire_completed,
    captureStarted: row.capture_started,
    captureCompleted: row.capture_completed,
    faceAnalyzed: row.face_analyzed,
    reportStarted: row.report_started,
    reportCompleted: row.report_completed,
    resultViewed: row.result_viewed,
  };
}
