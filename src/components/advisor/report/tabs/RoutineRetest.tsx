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
        <section aria-labelledby="retest-title" className="mx-auto mt-12 w-full max-w-[1280px] px-4 md:mt-16 md:px-10">
            <h3 id="retest-title" className="px-1 text-[20px] font-semibold tracking-[0.02em] text-brand-primary md:text-[22px]">
                复测计划
            </h3>
            <div className="mt-4 flex flex-col gap-4 rounded-[22px] bg-card px-7 py-6 shadow-[0_18px_50px_-42px_rgba(0,38,62,0.35)] sm:flex-row sm:items-center sm:justify-between md:px-12">
                <div>
                    <p className="text-[16px] font-medium text-brand-charcoal">建议 4 周后复测</p>
                    <p className="mt-1.5 text-[12px] leading-[1.8] text-brand-ink-soft">
                        {retestFocus.length > 0
                            ? `复测时重点看：${retestFocus.join("、")}。同一光线、素颜拍摄，对比会更可靠。`
                            : "同一光线、素颜拍摄，4 周后复测对比更可靠。"}
                    </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={onAddRetestReminder}
                        className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-brand-charcoal-light/25 bg-card px-4 text-[13px] font-medium text-brand-charcoal-light transition-colors hover:border-brand-charcoal-light/45 hover:bg-brand-charcoal-light/[0.06]"
                    >
                        <CalendarPlus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                        添加到日历
                    </button>
                    {reTestBlockedReason ? (
                        <span className="inline-flex h-10 items-center justify-center rounded-full border border-brand-charcoal-light/15 bg-card/60 px-5 text-[12px] font-light text-brand-ink-soft">
                            {reTestBlockedReason === "login"
                                ? "登录后可重新测肤"
                                : reTestBlockedReason === "lifetime"
                                    ? "测肤次数已用完"
                                    : "今日测试次数已用完"}
                        </span>
                    ) : (
                        <Link
                            href="/questions?edit=true"
                            className="inline-flex h-10 items-center justify-center rounded-full border border-brand-charcoal-light/25 bg-card px-5 text-[13px] font-medium text-brand-charcoal-light transition-colors hover:border-brand-charcoal-light/45 hover:bg-brand-charcoal-light/[0.06]"
                        >
                            重新测肤
                        </Link>
                    )}
                </div>
            </div>
        </section>
    );
}
