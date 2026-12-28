"use client";

import { useState } from "react";
import { AlertCircle, ChevronDown, FlaskConical, Info, Moon, Package, Sparkles, Sun } from "lucide-react";
import type { ConsultantIssue } from "@/lib/advisor-utils";
import type { RoutinePlan as RoutinePlanData, RoutineStep } from "@/lib/routine-plan";
import { cn } from "@/lib/utils";

interface RoutineTabProps {
    plan: RoutinePlanData | null;
    routineNote?: string;
    issues?: ConsultantIssue[];
}

type StepTone = "morning" | "night";

function StepItem({ step, index, tone }: { step: RoutineStep; index: number; tone: StepTone }) {
    const [usageExpanded, setUsageExpanded] = useState(false);
    const usage = step.howToUse?.trim();
    const usageIsLong = Boolean(usage && usage.length > 48);
    const isNight = tone === "night";

    return (
        <li className="flex gap-3">
            <span
                className={cn(
                    "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border bg-white/80 text-[12px] font-semibold tabular-nums",
                    isNight
                        ? "border-brand-azure/25 text-brand-ink-soft"
                        : "border-brand-bronze/20 text-brand-bronze-dark",
                )}
            >
                {index + 1}
            </span>
            <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium leading-[1.55] text-brand-charcoal">
                    {step.text}
                </p>
                {step.productName && (
                    <p className="mt-1.5 flex items-start gap-1.5 text-[13px] font-normal leading-[1.65] text-brand-charcoal-light">
                        <Sparkles
                            className={cn(
                                "mt-[3px] h-3 w-3 shrink-0",
                                isNight ? "text-brand-azure" : "text-brand-bronze-dark/75",
                            )}
                            strokeWidth={1.8}
                            aria-hidden="true"
                        />
                        <span className="min-w-0 break-words">{step.productName}</span>
                    </p>
                )}
                {usage && (
                    <div className="mt-2.5 rounded-[12px] border border-brand-charcoal/[0.05] bg-white/60 px-3 py-2.5">
                        <p className="text-[12px] font-medium tracking-[0.03em] text-brand-ink-soft/90">使用方法</p>
                        <p
                            className={cn(
                                "mt-1 whitespace-pre-line text-[13px] leading-[1.75] text-brand-ink-soft",
                                usageIsLong && !usageExpanded && "line-clamp-2",
                            )}
                        >
                            {usage}
                        </p>
                        {usageIsLong && (
                            <button
                                type="button"
                                onClick={() => setUsageExpanded((prev) => !prev)}
                                aria-expanded={usageExpanded}
                                className={cn(
                                    "mt-1 inline-flex min-h-9 cursor-pointer items-center gap-0.5 text-[12px] font-medium transition-colors hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                                    isNight ? "text-brand-ink-soft" : "text-brand-bronze-dark",
                                )}
                            >
                                {usageExpanded ? "收起" : "展开使用方法"}
                                <ChevronDown
                                    className={cn(
                                        "h-3 w-3 transition-transform duration-200 motion-reduce:transition-none",
                                        usageExpanded && "rotate-180",
                                    )}
                                    strokeWidth={1.8}
                                    aria-hidden="true"
                                />
                            </button>
                        )}
                    </div>
                )}
            </div>
        </li>
    );
}

function StepList({ steps, tone }: { steps: RoutineStep[]; tone: StepTone }) {
    if (steps.length === 0) {
        return (
            <p className="rounded-[14px] border border-dashed border-brand-border/60 bg-white/35 px-3 py-4 text-center text-[13px] leading-[1.7] text-brand-ink-soft">
                暂无步骤
            </p>
        );
    }
    return (
        <ol className="space-y-4">
            {steps.map((step, index) => (
                <StepItem key={`${index}-${step.text}`} step={step} index={index} tone={tone} />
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

    return (
        <div className="mx-auto w-full max-w-[1040px]">
            <div className="mb-4 flex items-start gap-2.5 rounded-[16px] border border-brand-border/45 bg-brand-surface-warm/45 px-4 py-3 md:mb-6">
                <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-card/80 text-brand-bronze-dark/85">
                    <Info className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                </span>
                <p className="min-w-0 text-[13px] leading-[1.75] tracking-[0.01em] text-brand-ink-soft">
                    根据你的肤质派系与推荐产品定制；问题卡中的护理方案是针对性补充，
                    <span className="font-medium text-brand-charcoal-light">实际执行顺序以这里为准</span>。
                </p>
            </div>
            <div className="space-y-6 md:space-y-8">
            {plan ? (
                <div className="grid gap-3 md:grid-cols-2 md:gap-4">
                    <section className="rounded-[22px] border border-brand-bronze/15 bg-brand-surface-warm/60 p-4 md:rounded-[24px] md:p-5">
                        <div className="mb-4 flex items-center justify-between gap-3 border-b border-brand-bronze/15 pb-3.5">
                            <p className="flex items-center gap-2.5 text-[16px] font-semibold leading-[1.5] text-brand-primary">
                                <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-brand-bronze/15 bg-white/75 text-brand-bronze-dark">
                                    <Sun className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                晨间
                            </p>
                            <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-white/80 bg-white/60 px-2.5 text-[12px] text-brand-ink-soft">
                                <span className="font-semibold tabular-nums text-brand-charcoal">{plan.morning.length}</span>
                                步
                            </span>
                        </div>
                        <StepList steps={plan.morning} tone="morning" />
                    </section>
                    <section className="rounded-[22px] border border-brand-azure/15 bg-brand-azure/[0.055] p-4 md:rounded-[24px] md:p-5">
                        <div className="mb-4 flex items-center justify-between gap-3 border-b border-brand-azure/15 pb-3.5">
                            <p className="flex items-center gap-2.5 text-[16px] font-semibold leading-[1.5] text-brand-primary">
                                <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-brand-azure/15 bg-white/75 text-brand-azure">
                                    <Moon className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                夜间
                            </p>
                            <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-white/80 bg-white/60 px-2.5 text-[12px] text-brand-ink-soft">
                                <span className="font-semibold tabular-nums text-brand-charcoal">{plan.night.length}</span>
                                步
                            </span>
                        </div>
                        <StepList steps={plan.night} tone="night" />
                    </section>
                </div>
            ) : (
                <div className="space-y-3">
                    {fallbackPlans.map((issue, index) => (
                        <div key={`${issue.title}-${index}`} className="rounded-[22px] border border-brand-border/45 bg-brand-surface-warm/55 p-4 md:rounded-[24px] md:p-6">
                            <p className="text-[15px] font-medium leading-[1.6] text-brand-charcoal">{issue.title}</p>
                            <p className="mt-2 text-[13.5px] leading-[1.8] text-brand-charcoal-light">{issue.skincarePlan}</p>
                        </div>
                    ))}
                </div>
            )}

            {(routineNote || formulaItems.length > 0) && (
                <section className="rounded-[20px] border border-brand-border/45 bg-brand-surface-warm/40 p-4 md:rounded-[24px] md:p-5">
                    {routineNote && (
                        <div className="flex items-start gap-2.5">
                            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze-dark" strokeWidth={1.8} aria-hidden="true" />
                            <p className="text-[13.5px] leading-[1.8] text-brand-charcoal">
                                <span className="font-medium">本次为你微调：</span>
                                {routineNote}
                            </p>
                        </div>
                    )}
                    {formulaItems.length > 0 && (
                        <dl
                            className={cn(
                                "space-y-3.5",
                                routineNote && "mt-4 border-t border-brand-charcoal/[0.08] pt-4",
                            )}
                        >
                            {formulaItems.map((item) => {
                                const Icon = item.label === "注意"
                                    ? AlertCircle
                                    : item.label === "极简组合"
                                        ? Package
                                        : FlaskConical;
                                return (
                                    <div key={item.label}>
                                        <dt className="flex items-center gap-1.5 text-[12px] font-medium leading-[1.5] tracking-[0.02em] text-brand-ink-soft">
                                            <Icon
                                                className="h-3.5 w-3.5 shrink-0 text-brand-bronze-dark/75"
                                                strokeWidth={1.7}
                                                aria-hidden="true"
                                            />
                                            {item.label}
                                        </dt>
                                        <dd className="mt-1 pl-5 text-[13.5px] leading-[1.8] text-brand-charcoal-light">{item.value}</dd>
                                    </div>
                                );
                            })}
                        </dl>
                    )}
                </section>
            )}
            </div>
        </div>
    );
}
