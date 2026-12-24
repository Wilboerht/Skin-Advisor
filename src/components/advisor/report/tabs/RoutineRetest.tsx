"use client";

import Link from "next/link";
import { CalendarPlus } from "lucide-react";

interface RoutineRetestProps {
    retestFocus: string[];
    onAddRetestReminder: () => void;
    reTestBlockedReason?: "login" | "daily" | "lifetime" | null;
}

export function RoutineRetest({
    retestFocus,
    onAddRetestReminder,
    reTestBlockedReason,
}: RoutineRetestProps) {
    return (
        <section aria-labelledby="retest-title" className="mx-auto mt-8 w-full max-w-[1200px] px-4 sm:px-6 md:mt-16 md:px-10">
            <h3 id="retest-title" className="px-1 text-[18px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]">
                复测计划
            </h3>
            <div className="mt-3 flex flex-col gap-4 rounded-[24px] bg-card px-5 py-5 shadow-[0_18px_50px_-42px_rgba(0,38,62,0.35)] sm:flex-row sm:items-center sm:justify-between md:mt-4 md:px-12 md:py-6">
                <div>
                    <p className="text-[15px] font-medium leading-[1.5] text-brand-charcoal">建议 4 周后复测</p>
                    <p className="mt-1.5 text-[13px] leading-[1.85] text-brand-ink-soft">
                        {retestFocus.length > 0
                            ? `复测时重点看：${retestFocus.join("、")}。同一光线、素颜拍摄，对比会更可靠。`
                            : "同一光线、素颜拍摄，4 周后复测对比更可靠。"}
                    </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={onAddRetestReminder}
                        className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-brand-selected px-4 text-[13px] font-medium text-brand-charcoal transition-colors hover:bg-brand-selected/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2"
                    >
                        <CalendarPlus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                        添加到日历
                    </button>
                    {reTestBlockedReason ? (
                        <span className="inline-flex h-10 items-center justify-center rounded-full border border-brand-border/70 bg-card/60 px-5 text-[13px] font-light text-brand-ink-soft">
                            {reTestBlockedReason === "login"
                                ? "登录后可重新测肤"
                                : reTestBlockedReason === "lifetime"
                                    ? "测肤次数已用完"
                                    : "今日测试次数已用完"}
                        </span>
                    ) : (
                        <Link
                            href="/questions?edit=true"
                            className="inline-flex h-10 items-center justify-center rounded-full border border-brand-border/70 bg-card/60 px-5 text-[13px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
                        >
                            重新测肤
                        </Link>
                    )}
                </div>
            </div>
        </section>
    );
}
