"use client";

import { useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ChevronDown, ShieldCheck } from "lucide-react";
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
    const summaryParts = [
        activeCount > 0 ? `${activeCount} 项活性成分` : null,
        conflictCount > 0 ? `${conflictCount} 条叠加禁忌` : null,
    ].filter(Boolean);

    return (
        <section aria-label="安全摘要" className="mx-auto mt-6 w-full max-w-[1200px] px-4 sm:px-6 md:mt-16 md:px-10">
            <div className={cn("overflow-hidden rounded-[20px] border border-brand-border/50 bg-card md:rounded-[24px] max-md:shadow-none", REPORT_CARD_SHADOW_CLASS)}>
                <button
                    type="button"
                    onClick={() => setOpen((value) => !value)}
                    aria-expanded={open}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-4 text-left transition-colors hover:bg-brand-surface-warm/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal/20 md:px-6 md:py-5"
                >
                    <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-brand-surface-warm/75 text-brand-bronze-dark">
                            <ShieldCheck className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                            <span className="block text-[15px] font-medium leading-[1.4] text-brand-primary md:text-[17px]">
                                安全摘要
                            </span>
                            <span className="mt-0.5 block truncate text-[12px] leading-[1.5] text-brand-ink-soft">
                                {summaryParts.join(" · ")}
                            </span>
                        </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-normal text-brand-charcoal/85 md:gap-1.5">
                        {open ? "收起" : "查看"}
                        <ChevronDown
                            className={cn("h-4 w-4 transition-transform duration-300", open && "rotate-180")}
                            strokeWidth={1.7}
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
                            <div className="border-t border-brand-border/45 px-4 pb-5 pt-4 md:px-6 md:pb-6 md:pt-4">
                                <SafetyPanel notes={notes} />
                            </div>
                        </m.div>
                    )}
                </AnimatePresence>
            </div>
        </section>
    );
}
