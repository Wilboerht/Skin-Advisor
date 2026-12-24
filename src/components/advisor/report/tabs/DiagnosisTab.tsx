"use client";

import { useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ChevronDown, HeartHandshake, HelpCircle, Sparkles, Stethoscope } from "lucide-react";
import type { ConsultantIssue, ConsultantReport } from "@/lib/advisor-utils";
import type { FaceAnalysisResult } from "@/lib/advisor-utils";
import { DIMENSION_LABELS } from "@/lib/advisor-labels";
import { getScoreBand } from "@/lib/score-bands";
import { SEVERITY_BADGE_STYLES } from "@/lib/severity-badge";
import { stripConsultantStepLabels, splitConsultantSentences } from "@/lib/consultant-text";
import { getSkinTypeByIpKey } from "@/lib/result-content";
import { ReportFeedbackButton } from "@/components/advisor/ReportFeedbackButton";
import { cn } from "@/lib/utils";

interface DiagnosisTabProps {
    report: ConsultantReport;
    faceAnalysis: FaceAnalysisResult | null;
    persona?: string;
    sessionId?: string;
}

const SEVERITY_LABELS: Record<ConsultantIssue["severity"], string> = {
    mild: "轻度",
    moderate: "中度",
    severe: "重度",
};

const NEGATIVE_STRENGTH_PATTERN = /(受损|敏感|升高|明显|风险|较差|失衡|堵塞|泛红|干燥|痘|斑|纹|脆弱|炎症|应激|问题|不足)/;

function PlanLines({ text }: { text: string }) {
    return (
        <div className="space-y-2">
            {splitConsultantSentences(stripConsultantStepLabels(text)).map((line, index) => (
                <p key={index} className="flex gap-2 text-[13px] leading-[1.85] text-brand-charcoal">
                    <span aria-hidden="true" className="mt-[0.7em] h-1 w-1 shrink-0 rounded-full bg-brand-bronze/70" />
                    <span>{line}</span>
                </p>
            ))}
        </div>
    );
}

function EvidencePills({
    issue,
    dimensions,
}: {
    issue: ConsultantIssue;
    dimensions?: FaceAnalysisResult["dimensions"];
}) {
    const chips: Array<{ key: string; label: string; score: number }> = [];
    for (const key of issue.relatedDimensions) {
        const dimension = dimensions?.[key];
        if (!dimension || typeof dimension.score !== "number" || dimension.notVisible) continue;
        const label = DIMENSION_LABELS[key];
        if (!label) continue;
        chips.push({ key, label, score: dimension.score });
    }

    if (chips.length === 0) return null;
    return (
        <div className="mt-3.5 flex flex-wrap gap-2">
            {chips.map((chip) => {
                const band = getScoreBand(chip.score);
                return (
                    <span
                        key={chip.key}
                        className={cn(
                            "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium leading-none",
                            !band && "border-brand-border bg-[#EAE3D9] text-brand-bronze-dark",
                        )}
                        style={band ? { color: band.color, background: band.background, borderColor: band.border } : undefined}
                    >
                        {chip.label}
                        <span className="font-semibold tabular-nums">{chip.score} 分</span>
                        {band && <span className="opacity-75">· {band.label}</span>}
                    </span>
                );
            })}
        </div>
    );
}

export function DiagnosisTab({ report, faceAnalysis, persona, sessionId }: DiagnosisTabProps) {
    const issues = Array.isArray(report.issues) ? report.issues : [];
    const strengths = Array.isArray(report.strengths) ? report.strengths : [];
    const personaData = persona ? getSkinTypeByIpKey(persona) : undefined;
    const fallbackStrength = personaData?.m5?.advantages?.find(
        (advantage) => !NEGATIVE_STRENGTH_PATTERN.test(advantage.title),
    );
    const reduceMotion = useReducedMotion();
    // 手风琴单开：默认展开第一项，点击当前项收起；与检测数据维度列表的交互口径一致
    const [expandedIndex, setExpandedIndex] = useState<number | null>(0);

    const toggleIssue = (index: number) => {
        setExpandedIndex((prev) => (prev === index ? null : index));
    };

    return (
        <div className="mx-auto w-full max-w-[1060px] space-y-8 md:space-y-10">
            {issues.length > 0 && (
                <section aria-label="问题诊断列表" className="space-y-3">
                    {issues.map((issue, issueIndex) => {
                        const isExpanded = expandedIndex === issueIndex;
                        const bodyId = `diagnosis-issue-${issueIndex}`;
                        const severityStyle = SEVERITY_BADGE_STYLES[issue.severity] ?? SEVERITY_BADGE_STYLES.mild;
                        const severityLabel = SEVERITY_LABELS[issue.severity] ?? SEVERITY_LABELS.mild;
                        return (
                            <article
                                key={`${issue.title}-${issueIndex}`}
                                className="overflow-hidden rounded-[24px] bg-brand-surface-warm/65 transition-colors duration-200 motion-reduce:transition-none"
                            >
                                <h3 className="min-w-0">
                                    <button
                                        type="button"
                                        onClick={() => toggleIssue(issueIndex)}
                                        aria-expanded={isExpanded}
                                        aria-controls={isExpanded ? bodyId : undefined}
                                        className="group flex w-full cursor-pointer select-none items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-brand-surface-warm/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:px-5 md:py-4"
                                    >
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-center gap-2">
                                                <span className="shrink-0 text-[13px] font-semibold tabular-nums tracking-[0.04em] text-brand-bronze-dark">
                                                    {String(issueIndex + 1).padStart(2, "0")}
                                                </span>
                                                <span className={cn("inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] font-medium leading-none", severityStyle)}>
                                                    {severityLabel}
                                                </span>
                                            </span>
                                            <span className="mt-1.5 block text-[18px] font-medium leading-[1.45] tracking-[0.01em] text-brand-primary md:text-[20px]">
                                                {issue.title}
                                            </span>
                                        </span>
                                        <ChevronDown
                                            className={cn(
                                                "mt-1 h-4 w-4 shrink-0 text-brand-ink-soft/65 transition-[transform,color] duration-200 motion-reduce:transition-none group-hover:text-brand-charcoal",
                                                isExpanded && "rotate-180 text-brand-charcoal",
                                            )}
                                            strokeWidth={1.7}
                                            aria-hidden="true"
                                        />
                                    </button>
                                </h3>

                                <AnimatePresence initial={false}>
                                    {isExpanded && (
                                        <m.div
                                            key="issue-body"
                                            id={bodyId}
                                            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                            animate={{ height: "auto", opacity: 1 }}
                                            exit={
                                                reduceMotion
                                                    ? { opacity: 0, pointerEvents: "none" }
                                                    : { height: 0, opacity: 0, pointerEvents: "none" }
                                            }
                                            transition={{ duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
                                            className="overflow-hidden"
                                        >
                                            <div className="space-y-6 border-t border-brand-charcoal/[0.06] px-4 pb-4 pt-4 md:px-5">
                                                <div>
                                                    <p className="text-[13px] leading-[1.85] text-brand-charcoal">
                                                        {stripConsultantStepLabels(issue.observation)}
                                                    </p>
                                                    <EvidencePills issue={issue} dimensions={faceAnalysis?.dimensions} />
                                                </div>

                                                <section>
                                                    <h4 className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-primary">
                                                        <HelpCircle className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                                                        为什么会出现这个问题
                                                    </h4>
                                                    <p className="mt-3 text-[13px] leading-[1.85] text-brand-charcoal">
                                                        {stripConsultantStepLabels(issue.directCauses)}
                                                    </p>
                                                    {issue.indirectCauses?.trim() && (
                                                        <div className="mt-4 border-t border-brand-charcoal/[0.06] pt-4">
                                                            <p className="text-[14px] font-medium leading-[1.5] text-brand-charcoal">间接诱因 · 生活习惯</p>
                                                            <p className="mt-1.5 text-[13px] leading-[1.85] text-brand-charcoal-light">
                                                                {stripConsultantStepLabels(issue.indirectCauses)}
                                                            </p>
                                                        </div>
                                                    )}
                                                </section>

                                                <section>
                                                    <h4 className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-primary">
                                                        <Sparkles className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                                                        怎么办
                                                    </h4>
                                                    <div className="mt-3 grid gap-3 md:grid-cols-2 md:gap-4">
                                                        <div className="rounded-[20px] bg-card/70 p-4 md:p-5">
                                                            <p className="text-[14px] font-medium leading-[1.5] text-brand-primary">护理方案</p>
                                                            <div className="mt-3">
                                                                <PlanLines text={issue.skincarePlan} />
                                                            </div>
                                                        </div>
                                                        <div className="rounded-[20px] bg-card/70 p-4 md:p-5">
                                                            <p className="text-[14px] font-medium leading-[1.5] text-brand-primary">生活调整</p>
                                                            <div className="mt-3">
                                                                <PlanLines text={issue.lifestylePlan} />
                                                            </div>
                                                        </div>
                                                    </div>
                                                </section>

                                                {issue.medicalBoundary?.trim() && (
                                                    <p className="flex items-start gap-2 text-[12px] font-light leading-[1.75] text-brand-ink-soft">
                                                        <Stethoscope className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze-dark/75" strokeWidth={1.7} aria-hidden="true" />
                                                        <span>
                                                            <span className="font-medium">就医边界 · </span>
                                                            {stripConsultantStepLabels(issue.medicalBoundary)}
                                                        </span>
                                                    </p>
                                                )}

                                                <div className="flex justify-end">
                                                    <ReportFeedbackButton
                                                        sessionId={sessionId}
                                                        targetType="finding"
                                                        targetKey={`issue-${issueIndex + 1}`}
                                                        targetLabel={issue.title}
                                                    />
                                                </div>
                                            </div>
                                        </m.div>
                                    )}
                                </AnimatePresence>
                            </article>
                        );
                    })}
                </section>
            )}

            {issues.length === 0 && (
                <div className="flex flex-col items-center rounded-[24px] bg-brand-surface-warm/65 px-5 py-8 text-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-selected text-brand-bronze-dark">
                        <HeartHandshake className="h-[18px] w-[18px]" strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <p className="mt-3 text-[15px] font-medium leading-[1.5] text-brand-primary">本次未发现需要重点关注的问题</p>
                    <p className="mt-1 text-[13px] leading-[1.85] text-brand-ink-soft">继续保持规律作息与基础防晒保湿即可。</p>
                </div>
            )}

            {(strengths.length > 0 || fallbackStrength) && (
                <section
                    aria-labelledby="diagnosis-strengths-title"
                    className="rounded-[24px] border border-brand-success/25 bg-brand-success/[0.08] p-5 md:p-6"
                >
                    <h3
                        id="diagnosis-strengths-title"
                        className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-success"
                    >
                        <HeartHandshake className="h-4 w-4 text-brand-success" strokeWidth={1.7} aria-hidden="true" />
                        你的优势
                    </h3>
                    <ul className="mt-3 space-y-2.5">
                        {strengths.length > 0 ? (
                            strengths.map((strength, index) => (
                                <li key={index} className="flex gap-2 text-[13px] leading-[1.85] text-brand-charcoal">
                                    <span aria-hidden="true" className="mt-[0.7em] h-1 w-1 shrink-0 rounded-full bg-brand-success/70" />
                                    <span>{strength}</span>
                                </li>
                            ))
                        ) : (
                            <li className="flex gap-2 text-[13px] leading-[1.85] text-brand-charcoal">
                                <span aria-hidden="true" className="mt-[0.7em] h-1 w-1 shrink-0 rounded-full bg-brand-success/70" />
                                <span>
                                    <span className="font-medium">{fallbackStrength!.title}。</span>
                                    {fallbackStrength!.content}
                                </span>
                            </li>
                        )}
                    </ul>
                </section>
            )}
        </div>
    );
}
