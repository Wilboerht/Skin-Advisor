/**
 * 管理端分析周期工具：主站控制中台与内部接口共用 7/30/90 天口径。
 * 所有窗口均以「当前时间」为终点，按 offsetDays 向前平移。
 */
export const ADVISOR_ANALYTICS_DAYS = [7, 30, 90] as const;

export type AdvisorAnalyticsDays = (typeof ADVISOR_ANALYTICS_DAYS)[number];

export const DEFAULT_ADVISOR_ANALYTICS_DAYS: AdvisorAnalyticsDays = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export function isAdvisorAnalyticsDays(
  value: number,
): value is AdvisorAnalyticsDays {
  return (ADVISOR_ANALYTICS_DAYS as readonly number[]).includes(value);
}

export function parseAdvisorAnalyticsDays(
  value: string | null | undefined,
): AdvisorAnalyticsDays | null {
  if (value === null || value === undefined || value === "") {
    return DEFAULT_ADVISOR_ANALYTICS_DAYS;
  }
  const parsed = Number(value);
  return isAdvisorAnalyticsDays(parsed) ? parsed : null;
}

export function normalizeAdvisorAnalyticsDays(
  value: number,
): AdvisorAnalyticsDays {
  return isAdvisorAnalyticsDays(value) ? value : DEFAULT_ADVISOR_ANALYTICS_DAYS;
}

export interface AdvisorAnalyticsWindow {
  days: AdvisorAnalyticsDays;
  offsetDays: number;
  /** 窗口起点（含） */
  from: Date;
  /** 窗口终点（不含） */
  to: Date;
}

export function resolveAdvisorAnalyticsWindow(
  daysInput: number,
  offsetDaysInput = 0,
  now = Date.now(),
): AdvisorAnalyticsWindow {
  const days = normalizeAdvisorAnalyticsDays(daysInput);
  const offsetDays =
    Number.isFinite(offsetDaysInput) && offsetDaysInput > 0
      ? Math.floor(offsetDaysInput)
      : 0;
  const to = new Date(now - offsetDays * DAY_MS);
  const from = new Date(to.getTime() - days * DAY_MS);
  return { days, offsetDays, from, to };
}

export function advisorAnalyticsWindowKey(
  days: number,
  offsetDays = 0,
): string {
  return `${normalizeAdvisorAnalyticsDays(days)}:${Math.max(0, Math.floor(offsetDays))}`;
}
