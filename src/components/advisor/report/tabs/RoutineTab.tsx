"use client";

import { AlertCircle, FlaskConical, Info, Moon, Package, Sparkles, Sun } from "lucide-react";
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
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-card/75 text-[11px] font-medium tabular-nums text-brand-ink-soft">
                        {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-medium leading-[1.55] text-brand-charcoal">
                            {step.text}
                        </p>
                        {(step.productName || step.howToUse) && (
                            <div className="mt-1.5 space-y-1">
                                {step.productName && (
                                    <p className="flex items-start gap-1.5 text-[12px] font-normal leading-[1.6] text-brand-charcoal-light">
                                        <Sparkles className="mt-[3px] h-3 w-3 shrink-0 text-brand-bronze-dark/70" strokeWidth={1.8} aria-hidden="true" />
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

    return (
        <div className="mx-auto w-full max-w-[1040px]">
            <p className="mb-5 flex items-start gap-1.5 text-[12px] font-light leading-[1.7] text-brand-ink-soft md:mb-8">
                <Info className="mt-[3px] h-3.5 w-3.5 shrink-0 text-brand-bronze-dark/75" strokeWidth={1.7} aria-hidden="true" />
                <span className="text-balance">这份每日方案是根据你的肤质派系和推荐产品为你量身定制的；问题卡中的护理方案是针对性补充，实际执行顺序以这里为准。</span>
            </p>
            <div className="space-y-8 md:space-y-10">
            {plan ? (
                <div className="grid gap-3 md:grid-cols-2 md:gap-4">
                    <section className="rounded-[24px] border border-brand-charcoal/[0.04] bg-[linear-gradient(160deg,#FBF5EA_0%,#F6F0E7_58%,#F1EBE1_100%)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_1px_2px_rgba(23,62,85,0.04)]">
                        <div className="mb-4 flex items-center justify-between gap-2 border-b border-brand-charcoal/[0.06] pb-3.5">
                            <p className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-primary">
                                <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-card/80 text-brand-bronze-dark">
                                    <Sun className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                晨间
                            </p>
                            <span className="inline-flex shrink-0 items-baseline gap-1">
                                <span className="text-[17px] font-semibold leading-none tabular-nums text-brand-charcoal">
                                    {plan.morning.length}
                                </span>
                                <span className="text-[12px] font-light text-brand-ink-soft">步</span>
                            </span>
                        </div>
                        <StepList steps={plan.morning} />
                    </section>
                    <section className="rounded-[24px] border border-brand-charcoal/[0.04] bg-[linear-gradient(160deg,#F5F1EA_0%,#EFEAE1_58%,#EAE4DA_100%)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_1px_2px_rgba(23,62,85,0.04)]">
                        <div className="mb-4 flex items-center justify-between gap-2 border-b border-brand-charcoal/[0.06] pb-3.5">
                            <p className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-primary">
                                <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-card/80 text-brand-charcoal-light">
                                    <Moon className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                夜间
                            </p>
                            <span className="inline-flex shrink-0 items-baseline gap-1">
                                <span className="text-[17px] font-semibold leading-none tabular-nums text-brand-charcoal">
                                    {plan.night.length}
                                </span>
                                <span className="text-[12px] font-light text-brand-ink-soft">步</span>
                            </span>
                        </div>
                        <StepList steps={plan.night} />
                    </section>
                </div>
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
                <section className="rounded-[24px] bg-brand-surface-warm/50 p-4 md:p-5">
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
                            {formulaItems.map((item) => {
                                const Icon = item.label === "注意"
                                    ? AlertCircle
                                    : item.label === "极简组合"
                                        ? Package
                                        : FlaskConical;
                                return (
                                    <div key={item.label}>
                                        <dt className="flex items-center gap-1.5 text-[12px] font-medium leading-[1.5] text-brand-ink-soft">
                                            <Icon
                                                className="h-3.5 w-3.5 shrink-0 text-brand-bronze-dark/75"
                                                strokeWidth={1.7}
                                                aria-hidden="true"
                                            />
                                            {item.label}
                                        </dt>
                                        <dd className="mt-1 pl-5 text-[13px] leading-[1.85] text-brand-charcoal-light">{item.value}</dd>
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
