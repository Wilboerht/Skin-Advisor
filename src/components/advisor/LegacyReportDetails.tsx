"use client";

import { BookOpen } from "lucide-react";
import type { ComprehensiveResult } from "@/lib/analysis-result";
import { cn } from "@/lib/utils";
import { REPORT_CARD_SHADOW_CLASS } from "./report/ReportPanel";

interface LegacyReportDetailsProps {
    result: ComprehensiveResult;
}

/**
 * v1 报告只读详情：旧版 analysis.details / lifestyleTips 仍然有价值，
 * 不再只显示“报告已升级”而把用户已有内容藏起来。
 */
export function LegacyReportDetails({ result }: LegacyReportDetailsProps) {
    const details = Array.isArray(result.analysis?.details) ? result.analysis.details : [];
    const tips = Array.isArray(result.analysis?.lifestyleTips) ? result.analysis.lifestyleTips : [];
    if (details.length === 0 && tips.length === 0) return null;

    return (
        <section aria-label="旧版报告详情">
            <h4 className="mb-4 text-[16px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]">
                旧版报告详情 <span className="text-[12px] font-light text-brand-ink-soft">（Legacy Report）</span>
            </h4>
            <div className="grid gap-3 md:grid-cols-2 md:gap-4">
                {details.length > 0 && (
            <div className={cn("rounded-[20px] border border-brand-border/40 bg-[#F4EFE7] p-4 md:rounded-[24px] md:border-0 md:bg-[#EFEAE2] md:p-5", REPORT_CARD_SHADOW_CLASS)}>
                <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium leading-[1.5] text-brand-primary">
                            <BookOpen className="h-4 w-4 text-brand-bronze-dark" strokeWidth={1.7} aria-hidden="true" />
                            分析详情
                        </p>
                        <ul className="space-y-2">
                            {details.map((item, index) => (
                                <li key={`legacy-detail-${index}`} className="text-[13.5px] leading-[1.8] text-brand-charcoal-light">
                                    {item}
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
                {tips.length > 0 && (
                    <div className={cn("rounded-[20px] border border-brand-border/40 bg-[#F4EFE7] p-4 md:rounded-[24px] md:border-0 md:bg-[#EFEAE2] md:p-5", REPORT_CARD_SHADOW_CLASS)}>
                        <p className="mb-2 text-[13px] font-medium leading-[1.5] text-brand-primary">生活建议</p>
                        <ul className="space-y-2">
                            {tips.map((item, index) => (
                                <li key={`legacy-tip-${index}`} className="text-[13.5px] leading-[1.8] text-brand-charcoal-light">
                                    {item}
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>
        </section>
    );
}
