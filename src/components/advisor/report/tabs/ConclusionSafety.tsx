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
    const excludedCount = notes?.excluded.length ?? 0;
    const activeCount = notes?.actives.length ?? 0;
    const conflictCount = notes?.conflicts.length ?? 0;
    const doctorCount = notes?.whenToSeeDoctor.length ?? 0;
    const hasNotes = Boolean(notes && (
        excludedCount > 0
        || activeCount > 0
        || conflictCount > 0
        || notes.patchTest
        || notes.sunProtection
        || doctorCount > 0
    ));

    if (!notes || !hasNotes) return null;
    const summaryParts = [
        excludedCount > 0 ? `已避开 ${excludedCount} 项风险成分` : null,
        activeCount > 0 ? `${activeCount} 项活性成分` : null,
        conflictCount > 0 ? `${conflictCount} 条叠加禁忌` : null,
    ].filter(Boolean);
    const summaryText = summaryParts.join(" · ") || [
        notes.patchTest ? "斑贴测试" : null,
        notes.sunProtection ? "防晒建议" : null,
        doctorCount > 0 ? "就医边界" : null,
    ].filter(Boolean).join(" · ");

    return (
        <section aria-label="安全摘要" className="mx-auto mt-4 w-full max-w-[1200px] px-4 sm:px-6 md:mt-16 md:px-10">
            <div className={cn("overflow-hidden rounded-[20px] border border-brand-success/15 bg-[linear-gradient(155deg,#FFFDF8_0%,#F6F5EC_100%)] md:rounded-[24px]", REPORT_CARD_SHADOW_CLASS)}>
                <button
                    type="button"
                    onClick={() => setOpen((value) => !value)}
                    aria-expanded={open}
                    aria-controls="safety-summary-panel"
                    className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-4 text-left transition-opacity active:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-success/30 md:px-6 md:py-5"
                >
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-brand-success/10 text-brand-success">
                            <ShieldCheck className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                            <span className="block text-[15px] font-semibold leading-[1.4] text-brand-primary md:text-[17px]">
                                安全摘要
                            </span>
                            <span className="mt-0.5 line-clamp-2 block text-[12px] leading-[1.5] text-brand-ink-soft">
                                {summaryText}
                            </span>
                        </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[12px] font-medium text-brand-bronze-dark transition-colors group-hover:bg-brand-surface-warm/60 md:gap-1.5">
                        {open ? "收起" : "查看"}
                        <ChevronDown
                            className={cn("h-4 w-4 transition-transform duration-300 motion-reduce:transition-none", open && "rotate-180")}
                            strokeWidth={1.7}
                            aria-hidden="true"
                        />
                    </span>
                </button>

                <AnimatePresence initial={false}>
                    {open && (
                        <m.div
                            key="safety-content"
                            id="safety-summary-panel"
                            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
                            transition={{ duration: reduceMotion ? 0 : 0.3, ease: [0.22, 1, 0.36, 1] }}
                            className="overflow-hidden"
                        >
                            <div className="border-t border-brand-border/45 bg-card/30 px-4 pb-5 pt-4 md:px-6 md:pb-6 md:pt-4">
                                <SafetyPanel notes={notes} />
                            </div>
                        </m.div>
                    )}
                </AnimatePresence>
            </div>
        </section>
    );
}
