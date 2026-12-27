import type { Metadata } from "next";
import Link from "next/link";
import { getAdminFunnelCounts } from "@/lib/admin-funnel";
import {
  ADVISOR_ANALYTICS_DAYS,
  parseAdvisorAnalyticsDays,
} from "@/lib/admin-analytics-window";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "转化漏斗",
  description: "测肤转化漏斗（近 30 天）",
  robots: { index: false, follow: false },
};

interface FunnelStep {
  key: string;
  label: string;
  count: number;
}

export default async function AdminFunnelPage({
  searchParams,
}: {
  searchParams?: Promise<{ days?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const days = parseAdvisorAnalyticsDays(params.days) ?? 30;

  const {
    total,
    questionnaireStarted,
    questionnaireCompleted,
    captureStarted,
    captureCompleted,
    faceAnalyzed,
    reportStarted,
    reportCompleted,
    resultViewed,
  } = await getAdminFunnelCounts({ days });

  const steps: FunnelStep[] = [
    {
      key: "questionnaire_started",
      label: "进入问卷",
      count: questionnaireStarted,
    },
    {
      key: "questionnaire_completed",
      label: "完成问卷",
      count: questionnaireCompleted,
    },
    { key: "capture_started", label: "开始扫脸", count: captureStarted },
    {
      key: "capture_completed",
      label: "完成扫脸拍摄",
      count: captureCompleted,
    },
    { key: "face_analyzed", label: "面部 AI 完成", count: faceAnalyzed },
    { key: "report_started", label: "开始生成报告", count: reportStarted },
    { key: "report_completed", label: "报告完成", count: reportCompleted },
    { key: "result_viewed", label: "查看报告", count: resultViewed },
  ];

  const base = Math.max(1, steps[0]?.count ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">转化漏斗</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            近 {days} 天 · 扫脸事件与分析会话已归并到同一 sessionId · 共{" "}
            {total.toLocaleString("zh-CN")} 个会话
          </p>
        </div>
        <nav className="flex items-center gap-1 text-xs" aria-label="统计周期">
          {ADVISOR_ANALYTICS_DAYS.map((value) => (
            <Link
              key={value}
              href={`/admin/funnel?days=${value}`}
              aria-current={value === days ? "page" : undefined}
              className={
                value === days
                  ? "rounded-full border border-brand-primary/40 bg-brand-primary/10 px-3 py-1 font-medium text-brand-primary"
                  : "rounded-full border border-border/80 px-3 py-1 text-muted-foreground hover:text-foreground"
              }
            >
              近 {value} 天
            </Link>
          ))}
        </nav>
      </div>

      <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-6">
        <div className="space-y-4">
          {steps.map((step, index) => {
            const prev = index > 0 ? steps[index - 1] : null;
            const fromStart = Math.min(1, step.count / base);
            const fromPrev =
              prev && prev.count > 0 ? step.count / prev.count : null;
            return (
              <div key={step.key}>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <span className="w-5 text-right text-[11px] tabular-nums text-muted-foreground">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="text-sm font-medium text-foreground">
                      {step.label}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-3 text-xs">
                    <span className="font-semibold tabular-nums text-foreground">
                      {step.count.toLocaleString("zh-CN")}
                    </span>
                    <span className="w-14 text-right tabular-nums text-muted-foreground">
                      {fromStart > 0
                        ? `${(fromStart * 100).toFixed(1)}%`
                        : "0%"}
                    </span>
                    {fromPrev !== null && (
                      <span
                        className={`w-16 text-right tabular-nums ${fromPrev >= 0.5 ? "text-brand-success" : "text-rose-500"}`}
                      >
                        {(fromPrev * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                </div>
                <div className="ml-7 h-2.5 overflow-hidden rounded-full bg-brand-charcoal/[0.06]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand-primary/70 to-brand-primary"
                    style={{
                      width: `${Math.max(step.count > 0 ? 1.5 : 0, fromStart * 100)}%`,
                    }}
                  />
                </div>
                {index === 3 && (
                  <p className="ml-7 mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                    “完成扫脸拍摄”来自埋点交互；“面部 AI 完成”来自服务端
                    face-analyze 持久化。两步分开可定位拍摄失败还是视觉 AI
                    失败。
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-brand-warning/30 bg-brand-warning/10 px-4 py-3 text-[12px] leading-relaxed text-brand-bronze-dark">
        口径说明：进入问卷/完成问卷来自问卷字段；开始扫脸与完成拍摄来自
        interactions；面部 AI 完成来自 faceScanCompletedAt；
        开始生成/报告完成来自 analysisStartedAt/completedAt；查看报告来自
        resultViewedAt。
      </div>
    </div>
  );
}
