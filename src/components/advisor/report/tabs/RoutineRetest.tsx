"use client";

import { CalendarClock, CalendarPlus } from "lucide-react";
import { REPORT_CARD_SHADOW_CLASS } from "@/components/advisor/report/ReportPanel";
import { cn } from "@/lib/utils";

interface RoutineRetestProps {
    retestFocus: string[];
    onAddRetestReminder: () => void;
}

export function RoutineRetest({
    retestFocus,
    onAddRetestReminder,
}: RoutineRetestProps) {
    return (
        <section aria-labelledby="retest-title" className="mx-auto mt-6 w-full max-w-[1200px] px-4 sm:px-6 md:mt-16 md:px-10">
            <h3 id="retest-title" className="px-1 text-[16px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]">
                复测计划
            </h3>
            <div className={cn("mt-3 flex flex-col gap-4 rounded-[22px] border border-brand-border/50 bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between md:mt-4 md:rounded-[24px] md:px-12 md:py-6", REPORT_CARD_SHADOW_CLASS)}>
                <div>
                    <p className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-charcoal">
                        <CalendarClock className="h-4 w-4 shrink-0 text-brand-bronze-dark" strokeWidth={1.8} aria-hidden="true" />
                        建议 4 周后复测
                    </p>
                    <p className="mt-1.5 text-[13.5px] leading-[1.8] text-brand-ink-soft">
                        {retestFocus.length > 0
                            ? `复测时重点看：${retestFocus.join("、")}。同一光线、素颜拍摄，对比会更可靠。`
                            : "同一光线、素颜拍摄，4 周后复测对比更可靠。"}
                    </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={onAddRetestReminder}
                        className="inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-brand-selected px-4 text-[13.5px] font-medium text-brand-charcoal transition-colors hover:bg-brand-selected/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2"
                    >
                        <CalendarPlus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                        添加到日历
                    </button>
                </div>
            </div>
        </section>
    );
}
