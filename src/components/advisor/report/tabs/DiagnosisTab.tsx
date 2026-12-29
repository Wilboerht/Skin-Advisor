"use client";

import { useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ChevronDown, HeartHandshake, Stethoscope } from "lucide-react";
import type { ConsultantIssue, ConsultantReport } from "@/lib/advisor-utils";
import type { FaceAnalysisResult } from "@/lib/advisor-utils";
import { DIMENSION_LABELS } from "@/lib/advisor-labels";
import { getScoreBand } from "@/lib/score-bands";
import { SEVERITY_BADGE_STYLES } from "@/lib/severity-badge";
import { stripConsultantStepLabels, splitConsultantSentences } from "@/lib/consultant-text";
import { getSkinTypeByIpKey } from "@/lib/result-content";
import { cn } from "@/lib/utils";
import { REPORT_CARD_SHADOW_CLASS } from "../ReportPanel";

interface DiagnosisTabProps {
    report: ConsultantReport;
    faceAnalysis: FaceAnalysisResult | null;
    persona?: string;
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
                <p key={index} className="flex gap-2 text-[13.5px] leading-[1.8] text-brand-charcoal">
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

type IssueDetailTab = "plan" | "causes" | "caution";

export function DiagnosisTab({ report, faceAnalysis, persona }: DiagnosisTabProps) {
    const issues = Array.isArray(report.issues) ? report.issues : [];
    const strengths = Array.isArray(report.strengths) ? report.strengths : [];
    const personaData = persona ? getSkinTypeByIpKey(persona) : undefined;
    const fallbackStrength = personaData?.m5?.advantages?.find(
        (advantage) => !NEGATIVE_STRENGTH_PATTERN.test(advantage.title),
    );
    const reduceMotion = useReducedMotion();
    // 手风琴单开：默认展开第一项，点击当前项收起；与检测数据维度列表的交互口径一致
    const [expandedIndex, setExpandedIndex] = useState<number | null>(0);
    // 展开后用分段切换查看详情，默认先看可执行的调理方案，降低长文阅读压力
    const [detailTab, setDetailTab] = useState<IssueDetailTab>("plan");

    const toggleIssue = (index: number) => {
        if (expandedIndex === index) {
            setExpandedIndex(null);
            return;
        }
        setDetailTab("plan");
        setExpandedIndex(index);
    };

    return (
        <div className="w-full space-y-6 md:space-y-10">
            {issues.length > 0 && (
                <section
                    aria-label="问题诊断列表"
                    className="space-y-3 md:space-y-4"
                >
                    <div className="flex items-end justify-between gap-3 px-0.5">
                        <h2 className="text-[16px] font-medium leading-[1.5] text-brand-primary md:text-[20px] md:leading-[1.45] md:tracking-[0.02em]">
                            问题诊断
                        </h2>
                        <span className="pb-0.5 shrink-0 text-[12px] tabular-nums text-brand-ink-soft">
                            共 {issues.length} 项
                        </span>
                    </div>
                    {issues.map((issue, issueIndex) => {
                        const isExpanded = expandedIndex === issueIndex;
                        const bodyId = `diagnosis-issue-${issueIndex}`;
                        const severityStyle = SEVERITY_BADGE_STYLES[issue.severity] ?? SEVERITY_BADGE_STYLES.mild;
                        const severityLabel = SEVERITY_LABELS[issue.severity] ?? SEVERITY_LABELS.mild;
                        return (
                            <article
                                key={`${issue.title}-${issueIndex}`}
                                className={cn(
                                    "overflow-hidden rounded-[20px] border border-brand-border/50 bg-card transition-[border-color,background-color] duration-200 motion-reduce:transition-none md:rounded-[24px]",
                                    REPORT_CARD_SHADOW_CLASS,
                                    isExpanded && "border-brand-bronze/25 bg-[linear-gradient(155deg,#FFFDF8_0%,#FBF5EC_100%)]",
                                )}
                            >
                                <h3 className="min-w-0">
                                    <button
                                        type="button"
                                        onClick={() => toggleIssue(issueIndex)}
                                        aria-expanded={isExpanded}
                                        aria-controls={isExpanded ? bodyId : undefined}
                                        className="group flex w-full cursor-pointer select-none items-start justify-between gap-3 px-4 py-4 text-left transition-colors hover:bg-brand-surface-warm/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:px-5"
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
                                            <span className="mt-1.5 block text-[16px] font-medium leading-[1.45] tracking-[0.01em] text-brand-primary md:text-[20px]">
                                                {issue.title}
                                            </span>
                                            {!isExpanded && (
                                                <span className="mt-1.5 line-clamp-2 block text-[12.5px] leading-[1.7] text-brand-ink-soft">
                                                    {stripConsultantStepLabels(issue.observation)}
                                                </span>
                                            )}
                                        </span>
                                        <span className="mt-0.5 flex shrink-0 items-center gap-1 text-[12px] text-brand-ink-soft/85">
                                            {isExpanded ? "收起" : "展开"}
                                            <ChevronDown
                                                className={cn(
                                                    "h-4 w-4 shrink-0 transition-[transform,color] duration-200 motion-reduce:transition-none group-hover:text-brand-charcoal",
                                                    isExpanded && "rotate-180 text-brand-charcoal",
                                                )}
                                                strokeWidth={1.7}
                                                aria-hidden="true"
                                            />
                                        </span>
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
                                            <div className="space-y-4 border-t border-brand-border/45 px-4 pb-5 pt-4 md:px-5">
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <span aria-hidden="true" className="h-3.5 w-[3px] rounded-full bg-brand-bronze/60" />
                                                        <p className="text-[12px] font-semibold leading-[1.4] tracking-[0.04em] text-brand-bronze-dark">
                                                            表现与依据
                                                        </p>
                                                    </div>
                                                    <p className="mt-2 text-[13.5px] leading-[1.8] text-brand-charcoal">
                                                        {stripConsultantStepLabels(issue.observation)}
                                                    </p>
                                                    <EvidencePills issue={issue} dimensions={faceAnalysis?.dimensions} />
                                                </div>

                                                <div className="overflow-hidden rounded-[16px] border border-brand-border/45 bg-card/65">
                                                    <div
                                                        role="group"
                                                        aria-label="诊断详情分类"
                                                        className="flex w-full gap-1 border-b border-brand-border/40 bg-brand-surface-warm/55 p-1.5"
                                                    >
                                                        {([
                                                            { key: "plan" as const, label: "调理方案" },
                                                            { key: "causes" as const, label: "原因" },
                                                            ...(issue.medicalBoundary?.trim()
                                                                ? [{ key: "caution" as const, label: "注意事项" }]
                                                                : []),
                                                        ]).map((tab) => {
                                                            const selected = detailTab === tab.key;
                                                            return (
                                                                <button
                                                                    key={tab.key}
                                                                    type="button"
                                                                    aria-pressed={selected}
                                                                    onClick={() => setDetailTab(tab.key)}
                                                                    className={cn(
                                                                        "inline-flex h-9 flex-1 cursor-pointer items-center justify-center rounded-full px-2 text-[12.5px] leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/30",
                                                                        selected
                                                                            ? "bg-card font-medium text-brand-charcoal"
                                                                            : "font-normal text-brand-ink-soft hover:text-brand-charcoal",
                                                                    )}
                                                                >
                                                                    {tab.label}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>

                                                    <div id={`diagnosis-issue-detail-${issueIndex}`} className="p-4">
                                                        {detailTab === "plan" && (
                                                            <div className="grid gap-4 md:grid-cols-2 md:gap-6">
                                                                <div>
                                                                    <p className="text-[12px] font-semibold leading-[1.5] tracking-[0.03em] text-brand-ink-soft">护理方案</p>
                                                                    <div className="mt-2">
                                                                        <PlanLines text={issue.skincarePlan} />
                                                                    </div>
                                                                </div>
                                                                <div className="border-t border-brand-border/35 pt-4 md:border-0 md:pt-0">
                                                                    <p className="text-[12px] font-semibold leading-[1.5] tracking-[0.03em] text-brand-ink-soft">生活调整</p>
                                                                    <div className="mt-2">
                                                                        <PlanLines text={issue.lifestylePlan} />
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        )}

                                                        {detailTab === "causes" && (
                                                            <div className="space-y-4">
                                                                <div>
                                                                    <p className="text-[12px] font-semibold leading-[1.5] tracking-[0.03em] text-brand-ink-soft">直接诱因</p>
                                                                    <div className="mt-2">
                                                                        <PlanLines text={issue.directCauses} />
                                                                    </div>
                                                                </div>
                                                                {issue.indirectCauses?.trim() && (
                                                                    <div className="border-t border-brand-border/35 pt-4">
                                                                        <p className="text-[12px] font-semibold leading-[1.5] tracking-[0.03em] text-brand-ink-soft">间接诱因 · 生活习惯</p>
                                                                        <p className="mt-1.5 text-[13.5px] leading-[1.8] text-brand-charcoal-light">
                                                                            {stripConsultantStepLabels(issue.indirectCauses)}
                                                                        </p>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}

                                                        {detailTab === "caution" && issue.medicalBoundary?.trim() && (
                                                            <p className="flex items-start gap-2 text-[13px] leading-[1.8] text-brand-ink-soft">
                                                                <Stethoscope className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze-dark/75" strokeWidth={1.7} aria-hidden="true" />
                                                                <span>
                                                                    <span className="font-medium text-brand-charcoal">就医边界 · </span>
                                                                    {stripConsultantStepLabels(issue.medicalBoundary)}
                                                                </span>
                                                            </p>
                                                        )}
                                                    </div>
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
                <div className={cn("flex flex-col items-center rounded-[20px] border border-brand-border/50 bg-card px-4 py-7 text-center md:rounded-[24px]", REPORT_CARD_SHADOW_CLASS)}>
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-selected text-brand-bronze-dark">
                        <HeartHandshake className="h-[18px] w-[18px]" strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <p className="mt-3 text-[16px] font-medium leading-[1.5] text-brand-primary">本次未发现需要重点关注的问题</p>
                    <p className="mt-1 text-[13.5px] leading-[1.8] text-brand-ink-soft">继续保持规律作息与基础防晒保湿即可。</p>
                </div>
            )}

            {(strengths.length > 0 || fallbackStrength) && (
                <section
                    aria-labelledby="diagnosis-strengths-title"
                    className={cn("rounded-[20px] border border-brand-border/50 bg-card p-4 md:rounded-[24px] md:p-6", REPORT_CARD_SHADOW_CLASS)}
                >
                    <h3
                        id="diagnosis-strengths-title"
                        className="flex items-center gap-2 text-[16px] font-medium leading-[1.5] text-brand-success"
                    >
                        <HeartHandshake className="h-4 w-4 text-brand-success" strokeWidth={1.7} aria-hidden="true" />
                        你的优势
                    </h3>
                    <ul className="mt-3 space-y-2.5">
                        {strengths.length > 0 ? (
                            strengths.map((strength, index) => (
                                <li key={index} className="flex gap-2 text-[13.5px] leading-[1.8] text-brand-charcoal">
                                    <span aria-hidden="true" className="mt-[0.7em] h-1 w-1 shrink-0 rounded-full bg-brand-success/70" />
                                    <span>{strength}</span>
                                </li>
                            ))
                        ) : (
                            <li className="flex gap-2 text-[13.5px] leading-[1.8] text-brand-charcoal">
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
