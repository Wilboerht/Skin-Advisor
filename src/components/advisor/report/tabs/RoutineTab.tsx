"use client";

import { Info, Moon, Sparkles, Sun } from "lucide-react";
import type { ConsultantIssue } from "@/lib/advisor-utils";
import type { RoutinePlan as RoutinePlanData, RoutineStep } from "@/lib/routine-plan";

interface RoutineTabProps {
    plan: RoutinePlanData | null;
    routineNote?: string;
    issues?: ConsultantIssue[];
}

function StepList({ steps, night = false }: { steps: RoutineStep[]; night?: boolean }) {
    if (steps.length === 0) {
        return <p className={night ? "text-[12px] text-white/65" : "text-[12px] text-brand-ink-soft"}>暂无步骤</p>;
    }
    return (
        <ol className="space-y-4 md:space-y-5">
            {steps.map((step, index) => (
                <li key={`${index}-${step.text}`} className="flex gap-3">
                    <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${night ? "bg-white/16 text-white" : "bg-[#E9E2D8] text-brand-bronze-dark"}`}>
                        {index + 1}
                    </span>
                    <div className="min-w-0">
                        <p className={`text-[14px] font-medium leading-[1.7] ${night ? "text-white" : "text-brand-charcoal"}`}>
                            {step.text}
                        </p>
                        {step.productName && (
                            <span className={`mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-[11px] leading-[1.4] ${night ? "bg-white/14 text-white/90" : "bg-card/85 text-brand-charcoal-light"}`}>
                                <Sparkles className={`h-3 w-3 shrink-0 ${night ? "text-white/80" : "text-brand-bronze"}`} strokeWidth={2} aria-hidden="true" />
                                <span className="truncate">{step.productName}</span>
                            </span>
                        )}
                        {step.howToUse && (
                            <p className={`mt-1.5 text-[12px] leading-[1.7] line-clamp-3 ${night ? "text-white/80" : "text-brand-ink-soft"}`}>
                                {step.howToUse}
                            </p>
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

    return (
        <div className="mx-auto w-full max-w-[1040px] space-y-8 md:space-y-10">
            <p className="text-[13px] leading-[1.85] text-brand-ink-soft">
                按派系骨架与推荐产品生成；问题卡中的护理方案是针对性说明，实际执行顺序以本表为准。
            </p>

            {plan ? (
                <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-[24px] bg-[#F1ECE2] p-5 md:p-8">
                        <p className="mb-5 flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-primary md:mb-6">
                            <Sun className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                            晨间
                        </p>
                        <StepList steps={plan.morning} />
                    </div>
                    <div className="rounded-[24px] bg-[#7C6E61] p-5 text-white md:p-8">
                        <p className="mb-5 flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-white md:mb-6">
                            <Moon className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                            夜间
                        </p>
                        <StepList steps={plan.night} night />
                    </div>
                </div>
            ) : (
                <div className="space-y-3">
                    {fallbackPlans.map((issue, index) => (
                        <div key={`${issue.title}-${index}`} className="rounded-[24px] bg-[#F1ECE2] p-5 md:p-6">
                            <p className="text-[14px] font-medium leading-[1.6] text-brand-charcoal">{issue.title}</p>
                            <p className="mt-2 text-[13px] leading-[1.85] text-brand-charcoal-light">{issue.skincarePlan}</p>
                        </div>
                    ))}
                </div>
            )}

            {routineNote && (
                <div className="flex items-start gap-2 rounded-[24px] bg-[#EFEAE2] px-5 py-4 md:px-6 md:py-5">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze-dark" strokeWidth={1.8} aria-hidden="true" />
                    <p className="text-[13px] leading-[1.85] text-brand-charcoal">
                        <span className="font-medium">本次为你微调：</span>
                        {routineNote}
                    </p>
                </div>
            )}

            {(plan?.formulaCore || plan?.note || plan?.onlyOneSet) && (
                <div className="space-y-2 text-[12px] leading-[1.8] text-brand-ink-soft">
                    {plan?.formulaCore && <p>护肤公式：{plan.formulaCore}</p>}
                    {plan?.note && <p>注意：{plan.note}</p>}
                    {plan?.onlyOneSet && <p>极简组合：{plan.onlyOneSet}</p>}
                </div>
            )}
        </div>
    );
}
