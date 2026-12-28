"use client";

import { useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import type { SafetyNotes } from "@/lib/report-safety";
import { SafetyPanel } from "@/components/advisor/SafetyPanel";
import { cn } from "@/lib/utils";
import { REPORT_CARD_SHADOW_CLASS } from "@/components/advisor/report/ReportPanel";

interface ConclusionSafetyProps {
    notes?: SafetyNotes;
}

export function ConclusionSafety({ notes }: ConclusionSafetyProps) {
    const [open, setOpen] = useState(false);
    const reduceMotion = useReducedMotion();
    const activeCount = notes?.actives.length ?? 0;
    const conflictCount = notes?.conflicts.length ?? 0;

    if (!notes || (activeCount === 0 && conflictCount === 0)) return null;

    return (
        <section aria-label="安全摘要" className="mx-auto mt-6 w-full max-w-[1200px] px-4 sm:px-6 md:mt-16 md:px-10">
            <div className={cn("rounded-[22px] border border-brand-border/50 bg-card md:rounded-[28px]", REPORT_CARD_SHADOW_CLASS)}>
                <button
                    type="button"
                    onClick={() => setOpen((value) => !value)}
                    aria-expanded={open}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 rounded-[22px] px-4 py-4 text-left transition-colors hover:bg-brand-surface-warm/50 md:rounded-[28px] md:px-16 md:py-7"
                >
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 md:gap-x-5">
                        <span className="text-[16px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]">
                            安全摘要
                        </span>
                        <span className="text-[12px] font-light text-brand-ink-soft md:text-[13px]">
                            {activeCount > 0 ? `${activeCount} 项活性成分` : ""}
                            {activeCount > 0 && conflictCount > 0 ? " · " : ""}
                            {conflictCount > 0 ? `${conflictCount} 条叠加禁忌` : ""}
                        </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-normal text-brand-charcoal md:gap-2 md:text-[14px]">
                        <span className="sm:hidden">{open ? "收起" : "查看"}</span>
                        <span className="hidden sm:inline">{open ? "收起安全摘要" : "查看安全摘要"}</span>
                        <ChevronDown
                            className={cn("h-4 w-4 transition-transform duration-300", open && "rotate-180")}
                            strokeWidth={1.6}
                            aria-hidden="true"
                        />
                    </span>
                </button>

                <AnimatePresence initial={false}>
                    {open && (
                        <m.div
                            key="safety-content"
                            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
                            transition={{ duration: reduceMotion ? 0 : 0.3, ease: [0.22, 1, 0.36, 1] }}
                            className="overflow-hidden"
                        >
                            <div className="px-4 pb-5 md:px-16 md:pb-10">
                                <SafetyPanel notes={notes} />
                            </div>
                        </m.div>
                    )}
                </AnimatePresence>
            </div>
        </section>
    );
}
