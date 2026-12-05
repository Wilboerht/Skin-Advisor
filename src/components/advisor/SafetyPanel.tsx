"use client";

import { AlertTriangle, FlaskConical, ShieldCheck, Stethoscope, Sun, TestTube } from "lucide-react";
import type { ConsultantIssue } from "@/lib/advisor-utils";
import type { SafetyNotes } from "@/lib/report-safety";

interface SafetyPanelProps {
    notes?: SafetyNotes;
    /** 报告中的问题卡：中度/重度的就医边界已在问题卡内展示，这里不再重复 */
    issues?: ConsultantIssue[];
}

function Section({
    icon,
    title,
    items,
}: {
    icon: React.ReactNode;
    title: string;
    items: string[];
}) {
    if (items.length === 0) return null;
    return (
        <div className="rounded-xl border border-[var(--color-brand-charcoal)]/10 bg-card/65 p-4">
            <p className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-brand-charcoal)]">
                {icon}
                {title}
            </p>
            <ul className="space-y-1.5">
                {items.map((item, index) => (
                    <li key={`${title}-${index}`} className="flex gap-1.5 text-[12px] leading-[1.7] text-[var(--color-brand-charcoal-light)]">
                        <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-[var(--color-brand-ink-soft)]" />
                        {item}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * 安全与成分：过敏/孕期排除项、活性成分、叠加禁忌、建立耐受、防晒、就医边界。
 * 数据由服务端确定性生成，不展示原始过敏史/孕期字段。
 */
export function SafetyPanel({ notes, issues = [] }: SafetyPanelProps) {
    if (!notes) return null;
    const hasIssueBoundary = issues.some(
        (issue) => (issue.severity === "moderate" || issue.severity === "severe")
            && !!issue.medicalBoundary?.trim()
    );
    // 中度/重度的就医边界已经在问题卡内展示；只在没有具体边界时展示通用就医提示，避免重复
    const doctorItems = hasIssueBoundary ? [] : notes.whenToSeeDoctor;
    const hasAny = notes.excluded.length > 0
        || notes.actives.length > 0
        || notes.conflicts.length > 0
        || !!notes.patchTest
        || !!notes.sunProtection
        || doctorItems.length > 0;
    if (!hasAny) return null;

    return (
        <section aria-label="安全与成分">
            <h4 className="mb-3 border-b border-[var(--color-brand-charcoal)]/20 pb-2 text-base font-medium text-[var(--color-brand-charcoal)]">
                安全与成分 <span className="text-xs lg:text-base">（Safety & Ingredients）</span>
            </h4>
            <div className="grid gap-3 md:grid-cols-2">
                <Section
                    icon={<ShieldCheck className="h-3.5 w-3.5 text-brand-success" strokeWidth={1.8} />}
                    title="已为你避开"
                    items={notes.excluded}
                />
                <Section
                    icon={<FlaskConical className="h-3.5 w-3.5 text-brand-bronze" strokeWidth={1.8} />}
                    title="当前方案中的活性成分"
                    items={notes.actives}
                />
                <Section
                    icon={<AlertTriangle className="h-3.5 w-3.5 text-brand-warning" strokeWidth={1.8} />}
                    title="叠加与使用禁忌"
                    items={notes.conflicts}
                />
                <Section
                    icon={<TestTube className="h-3.5 w-3.5 text-brand-success" strokeWidth={1.8} />}
                    title="建立耐受 / 斑贴测试"
                    items={notes.patchTest ? [notes.patchTest] : []}
                />
                <Section
                    icon={<Sun className="h-3.5 w-3.5 text-brand-bronze" strokeWidth={1.8} />}
                    title="防晒要求"
                    items={notes.sunProtection ? [notes.sunProtection] : []}
                />
                <Section
                    icon={<Stethoscope className="h-3.5 w-3.5 text-brand-danger" strokeWidth={1.8} />}
                    title="什么时候需要看医生"
                    items={doctorItems}
                />
            </div>
        </section>
    );
}
