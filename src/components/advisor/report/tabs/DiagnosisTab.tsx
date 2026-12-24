"use client";

import { HeartHandshake, HelpCircle, Sparkles, Stethoscope } from "lucide-react";
import type { ConsultantIssue, ConsultantReport } from "@/lib/advisor-utils";
import type { FaceAnalysisResult } from "@/lib/advisor-utils";
import { DIMENSION_LABELS } from "@/lib/advisor-labels";
import { getScoreBand } from "@/lib/score-bands";
import { stripConsultantStepLabels, splitConsultantSentences } from "@/lib/consultant-text";
import { getSkinTypeByIpKey } from "@/lib/result-content";
import { ReportFeedbackButton } from "@/components/advisor/ReportFeedbackButton";

interface DiagnosisTabProps {
    report: ConsultantReport;
    faceAnalysis: FaceAnalysisResult | null;
    persona?: string;
    sessionId?: string;
}

const SEVERITY_LABELS: Record<ConsultantIssue["severity"], string> = {
    mild: "轻微",
    moderate: "中度",
    severe: "重点",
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
        <div className="mt-4 flex flex-wrap gap-2">
            {chips.map((chip) => {
                const band = getScoreBand(chip.score);
                return (
                    <span
                        key={chip.key}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px]"
                        style={{
                            color: band?.color ?? "var(--color-brand-charcoal)",
                            background: band?.background ?? "rgba(241,237,230,0.9)",
                        }}
                    >
                        {chip.label}
                        <span className="font-semibold">{chip.score} 分</span>
                        {band && <span className="opacity-80">· {band.label}</span>}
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

    return (
        <div className="mx-auto w-full max-w-[1060px] space-y-8 md:space-y-12">
            {issues.map((issue, issueIndex) => (
                <article key={`${issue.title}-${issueIndex}`} className="space-y-6 border-b border-brand-charcoal/10 pb-10 last:border-b-0 last:pb-0 md:space-y-8 md:pb-12">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <div className="flex shrink-0 items-center gap-2.5">
                            <span className="text-[14px] font-semibold tracking-[0.04em] text-brand-bronze-dark">
                                {String(issueIndex + 1).padStart(2, "0")}
                            </span>
                            <span className="rounded-full bg-[#EAE3D9] px-2.5 py-1 text-[11px] font-medium leading-none text-brand-bronze-dark">
                                {SEVERITY_LABELS[issue.severity]}
                            </span>
                        </div>
                        <h3 className="text-[18px] font-semibold leading-[1.45] tracking-[0.01em] text-brand-primary md:text-[20px]">
                            {issue.title}
                        </h3>
                    </div>

                    <div className="rounded-[24px] bg-[#F2EEE8] px-5 py-4 md:px-8 md:py-6">
                        <p className="text-[13px] leading-[1.9] text-brand-charcoal">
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
                            <div className="mt-4">
                                <p className="text-[13px] font-medium leading-[1.5] text-brand-charcoal">间接诱因 · 生活习惯</p>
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
                            <div className="rounded-[24px] bg-[#E9EEF4] p-5 md:p-6">
                                <p className="text-[13px] font-medium leading-[1.5] text-brand-charcoal">护理方案</p>
                                <div className="mt-3">
                                    <PlanLines text={issue.skincarePlan} />
                                </div>
                            </div>
                            <div className="rounded-[24px] bg-[#E9E2D8] p-5 md:p-6">
                                <p className="text-[13px] font-medium leading-[1.5] text-brand-charcoal">生活调整</p>
                                <div className="mt-3">
                                    <PlanLines text={issue.lifestylePlan} />
                                </div>
                            </div>
                        </div>
                    </section>

                    {issue.medicalBoundary?.trim() && (
                        <p className="flex items-start gap-2 text-[12px] font-light leading-[1.75] text-brand-ink-soft">
                            <Stethoscope className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} aria-hidden="true" />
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
                </article>
            ))}

            {issues.length === 0 && (
                <p className="text-[13px] leading-[1.85] text-brand-ink-soft">
                    本次检测未发现需要重点关注的问题，继续保持规律作息与基础防晒保湿即可。
                </p>
            )}

            {(strengths.length > 0 || fallbackStrength) && (
                <section>
                    <h3 className="text-[18px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]">你的优势</h3>
                    <div className="mt-3 space-y-3 border-t border-brand-charcoal/10 pt-4">
                        {strengths.length > 0 ? (
                            strengths.map((strength, index) => (
                                <p key={index} className="flex items-start gap-2 text-[13px] leading-[1.85] text-brand-charcoal">
                                    <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze" strokeWidth={1.7} aria-hidden="true" />
                                    {strength}
                                </p>
                            ))
                        ) : (
                            <p className="flex items-start gap-2 text-[13px] leading-[1.85] text-brand-charcoal">
                                <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze" strokeWidth={1.7} aria-hidden="true" />
                                <span>
                                    <span className="font-medium">{fallbackStrength!.title}。</span>
                                    {fallbackStrength!.content}
                                </span>
                            </p>
                        )}
                    </div>
                </section>
            )}
        </div>
    );
}
