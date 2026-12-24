"use client";

import { useState } from "react";
import { Info, Moon, Sparkles, Sun } from "lucide-react";
import type { ConsultantIssue } from "@/lib/advisor-utils";
import type { RoutinePlan as RoutinePlanData, RoutineStep } from "@/lib/routine-plan";
import { cn } from "@/lib/utils";

interface RoutineTabProps {
    plan: RoutinePlanData | null;
    routineNote?: string;
    issues?: ConsultantIssue[];
}

function StepList({ steps }: { steps: RoutineStep[] }) {
    if (steps.length === 0) {
        return <p className="text-[13px] leading-[1.85] text-brand-ink-soft">暂无步骤</p>;
    }
    return (
        <ol className="space-y-4">
            {steps.map((step, index) => (
                <li key={`${index}-${step.text}`} className="flex gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-card/80 text-[11px] font-semibold text-brand-charcoal-light">
                        {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-medium leading-[1.6] text-brand-charcoal">
                            {step.text}
                        </p>
                        {(step.productName || step.howToUse) && (
                            <div className="mt-2 space-y-1">
                                {step.productName && (
                                    <p className="flex items-start gap-1.5 text-[12px] font-medium leading-[1.6] text-brand-bronze-dark">
                                        <Sparkles className="mt-[3px] h-3 w-3 shrink-0 text-brand-bronze" strokeWidth={2} aria-hidden="true" />
                                        <span className="min-w-0 break-words">{step.productName}</span>
                                    </p>
                                )}
                                {step.howToUse && (
                                    <p className="text-[12px] leading-[1.75] text-brand-ink-soft">
                                        {step.howToUse}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                </li>
            ))}
        </ol>
    );
}

export function RoutineTab({
    plan,
    routineNote,
    issues = [],
}: RoutineTabProps) {
    const fallbackPlans = issues.filter((issue) => issue.skincarePlan?.trim());
    const formulaItems = [
        plan?.formulaCore ? { label: "护肤公式", value: plan.formulaCore } : null,
        plan?.note ? { label: "注意", value: plan.note } : null,
        plan?.onlyOneSet ? { label: "极简组合", value: plan.onlyOneSet } : null,
    ].filter((item): item is { label: string; value: string } => item !== null);
    const [period, setPeriod] = useState<"morning" | "night">("morning");

    return (
        <div className="mx-auto w-full max-w-[1040px]">
            <p className="mb-5 flex items-start gap-1.5 text-[12px] font-light leading-[1.7] text-brand-ink-soft md:mb-8">
                <Info className="mt-[3px] h-3.5 w-3.5 shrink-0 text-brand-bronze-dark/75" strokeWidth={1.7} aria-hidden="true" />
                <span className="text-balance">这份每日方案是根据你的肤质派系和推荐产品为你量身定制的；问题卡中的护理方案是针对性补充，实际执行顺序以这里为准。</span>
            </p>
            <div className="space-y-8 md:space-y-10">
            {plan ? (
                <section className="rounded-[24px] bg-brand-surface-warm/65 p-4 md:p-6">
                    <div
                        role="tablist"
                        aria-label="早晚护理方案"
                        className="grid grid-cols-2 gap-1 rounded-full bg-card/65 p-1 md:hidden"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={period === "morning"}
                            onClick={() => setPeriod("morning")}
                            className={cn(
                                "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                period === "morning"
                                    ? "bg-brand-selected font-medium text-brand-charcoal shadow-[0_1px_2px_rgba(23,62,85,0.05)]"
                                    : "font-normal text-brand-ink-soft hover:bg-card/70 hover:text-brand-charcoal",
                            )}
                        >
                            <Sun className={cn("h-3.5 w-3.5", period === "morning" ? "text-brand-bronze-dark" : "text-brand-ink-soft/70")} strokeWidth={1.8} aria-hidden="true" />
                            晨间
                            <span className="text-[11px] font-light tabular-nums opacity-70">{plan.morning.length}</span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={period === "night"}
                            onClick={() => setPeriod("night")}
                            className={cn(
                                "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                period === "night"
                                    ? "bg-brand-selected font-medium text-brand-charcoal shadow-[0_1px_2px_rgba(23,62,85,0.05)]"
                                    : "font-normal text-brand-ink-soft hover:bg-card/70 hover:text-brand-charcoal",
                            )}
                        >
                            <Moon className={cn("h-3.5 w-3.5", period === "night" ? "text-brand-charcoal-light" : "text-brand-ink-soft/70")} strokeWidth={1.8} aria-hidden="true" />
                            夜间
                            <span className="text-[11px] font-light tabular-nums opacity-70">{plan.night.length}</span>
                        </button>
                    </div>

                    <div
                        key={period}
                        className="mt-4 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200 md:hidden"
                    >
                        <StepList steps={period === "morning" ? plan.morning : plan.night} />
                    </div>

                    <div className="hidden md:grid md:grid-cols-2 md:gap-8">
                        <div>
                            <div className="mb-4 flex items-center justify-between gap-2">
                                <p className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-primary">
                                    <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-card/80 text-brand-bronze-dark">
                                        <Sun className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                                    </span>
                                    晨间
                                </p>
                                <span className="text-[12px] font-light tabular-nums text-brand-ink-soft">
                                    {plan.morning.length} 步
                                </span>
                            </div>
                            <StepList steps={plan.morning} />
                        </div>
                        <div className="border-l border-brand-border/50 pl-8">
                            <div className="mb-4 flex items-center justify-between gap-2">
                                <p className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-primary">
                                    <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-card/80 text-brand-charcoal-light">
                                        <Moon className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                                    </span>
                                    夜间
                                </p>
                                <span className="text-[12px] font-light tabular-nums text-brand-ink-soft">
                                    {plan.night.length} 步
                                </span>
                            </div>
                            <StepList steps={plan.night} />
                        </div>
                    </div>
                </section>
            ) : (
                <div className="space-y-3">
                    {fallbackPlans.map((issue, index) => (
                        <div key={`${issue.title}-${index}`} className="rounded-[24px] bg-brand-surface-warm/65 p-5 md:p-6">
                            <p className="text-[14px] font-medium leading-[1.6] text-brand-charcoal">{issue.title}</p>
                            <p className="mt-2 text-[13px] leading-[1.85] text-brand-charcoal-light">{issue.skincarePlan}</p>
                        </div>
                    ))}
                </div>
            )}

            {(routineNote || formulaItems.length > 0) && (
                <section className="rounded-[24px] bg-brand-surface-warm/65 p-4 md:p-5">
                    {routineNote && (
                        <div className="flex items-start gap-2">
                            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze-dark" strokeWidth={1.8} aria-hidden="true" />
                            <p className="text-[13px] leading-[1.85] text-brand-charcoal">
                                <span className="font-medium">本次为你微调：</span>
                                {routineNote}
                            </p>
                        </div>
                    )}
                    {formulaItems.length > 0 && (
                        <dl
                            className={cn(
                                "space-y-3.5",
                                routineNote && "mt-4 border-t border-brand-charcoal/10 pt-4",
                            )}
                        >
                            {formulaItems.map((item) => (
                                <div key={item.label}>
                                    <dt className="text-[12px] font-medium leading-[1.5] text-brand-bronze-dark">{item.label}</dt>
                                    <dd className="mt-1 text-[13px] leading-[1.85] text-brand-charcoal-light">{item.value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </section>
            )}
            </div>
        </div>
    );
}
