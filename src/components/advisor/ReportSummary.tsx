"use client";

import { ArrowRight, Sparkles, Target } from "lucide-react";
import type { ComprehensiveResult } from "@/lib/analysis-result";
import type { ConsultantIssue } from "@/lib/advisor-utils";

interface ReportSummaryProps {
    result: ComprehensiveResult;
}

const SEVERITY_LABELS: Record<ConsultantIssue["severity"], string> = {
    mild: "轻微",
    moderate: "中度",
    severe: "重点",
};

function firstSentence(text?: string): string {
    if (!text) return "";
    const trimmed = text.trim();
    const match = trimmed.match(/^[^。！？!?]{4,120}[。！？!?]?/);
    return (match?.[0] ?? trimmed).slice(0, 150);
}

/** 报告结论三卡：整体底子 / 最需关注 / 接下来先做（设计稿 9） */
export function ReportSummary({ result }: ReportSummaryProps) {
    const report = result.consultantReport;
    const severityRank: Record<ConsultantIssue["severity"], number> = {
        severe: 3,
        moderate: 2,
        mild: 1,
    };
    const topIssue = [...(report?.issues ?? [])].sort(
        (a, b) => severityRank[b.severity] - severityRank[a.severity]
    )[0];
    const overview = report?.overview || result.analysis.summary || "本次报告已生成，请查看下方详细分析。";
    const nextStep = (topIssue?.skincarePlan ? firstSentence(topIssue.skincarePlan) : "")
        || "先按下方每日方案完成基础清洁、保湿与防晒，4 周后复测对比。";

    return (
        <section aria-label="报告结论摘要">
            <div className="grid gap-3 md:grid-cols-[1.08fr_1fr_0.92fr]">
                <div className="flex flex-col rounded-[24px] bg-[#EFEAE2] p-5 md:min-h-[260px] md:p-8">
                    <p className="inline-flex items-center gap-1.5 text-[18px] font-medium text-brand-primary md:text-[22px]">
                        <Sparkles className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                        整体底子
                    </p>
                    <p className="mt-4 text-[14px] leading-[1.85] text-brand-charcoal line-clamp-7 md:mt-5 md:leading-[1.9]">
                        {overview}
                    </p>
                </div>

                <div className="flex flex-col rounded-[24px] bg-[#F5EFE5] p-5 md:min-h-[260px] md:p-8">
                    <p className="inline-flex items-center gap-1.5 text-[18px] font-medium text-brand-primary md:text-[22px]">
                        <Target className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                        最需关注
                    </p>
                    {topIssue ? (
                        <>
                            <p className="mt-4 flex flex-wrap items-center gap-2 text-[14px] font-medium leading-[1.7] text-brand-charcoal md:mt-5">
                                {topIssue.title}
                                <span className="rounded-full bg-[#EADFCE] px-2.5 py-0.5 text-[10px] font-normal text-brand-bronze-dark">
                                    {SEVERITY_LABELS[topIssue.severity]}
                                </span>
                            </p>
                            <p className="mt-2.5 text-[13px] leading-[1.8] text-brand-ink-soft line-clamp-5 md:mt-3">
                                {firstSentence(topIssue.observation)}
                            </p>
                        </>
                    ) : (
                        <p className="mt-4 text-[14px] leading-[1.8] text-brand-ink-soft md:mt-5">
                            本次未发现需要重点关注的问题，保持基础护理即可。
                        </p>
                    )}
                </div>

                <div className="flex flex-col rounded-[24px] bg-[#E6DBCB] p-5 md:min-h-[260px] md:p-8">
                    <p className="inline-flex items-center gap-1.5 text-[18px] font-medium text-brand-primary md:text-[22px]">
                        <ArrowRight className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                        接下来先做
                    </p>
                    <p className="mt-4 text-[14px] leading-[1.85] text-brand-charcoal line-clamp-7 md:mt-5 md:leading-[1.9]">
                        {nextStep}
                    </p>
                </div>
            </div>
        </section>
    );
}
