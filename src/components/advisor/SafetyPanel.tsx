"use client";

import { AlertTriangle, FlaskConical, ShieldCheck, Stethoscope, Sun, TestTube } from "lucide-react";
import type { SafetyNotes } from "@/lib/report-safety";

interface SafetyPanelProps {
    notes?: SafetyNotes;
}

function BulletList({ items }: { items: string[] }) {
    if (items.length === 0) return <p className="text-[12px] text-brand-ink-soft">暂无补充信息</p>;
    return (
        <ul className="space-y-2">
            {items.map((item, index) => (
                <li key={`${item}-${index}`} className="flex gap-2 text-[13px] leading-[1.85] text-brand-charcoal">
                    <span aria-hidden="true" className="mt-[0.7em] h-1 w-1 shrink-0 rounded-full bg-brand-ink-soft/70" />
                    <span>{item}</span>
                </li>
            ))}
        </ul>
    );
}

function SafetyCard({
    icon,
    title,
    children,
    tone,
}: {
    icon: React.ReactNode;
    title: string;
    children: React.ReactNode;
    tone: "blue" | "sand";
}) {
    return (
        <div className={`rounded-[24px] p-5 md:p-6 ${tone === "blue" ? "bg-[#E9EEF4]" : "bg-[#E9E2D8]"}`}>
            <p className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-primary">
                {icon}
                {title}
            </p>
            <div className="mt-4">{children}</div>
        </div>
    );
}

/**
 * 安全与成分（设计稿 10）：
 * 当前方案活性成分、建立耐受、防晒、就医边界、叠加禁忌。
 * 数据由服务端确定性生成，不展示原始过敏史/孕期字段。
 */
export function SafetyPanel({ notes }: SafetyPanelProps) {
    if (!notes) return null;
    const doctorItems = notes.whenToSeeDoctor;
    const hasAny = notes.excluded.length > 0
        || notes.actives.length > 0
        || notes.conflicts.length > 0
        || !!notes.patchTest
        || !!notes.sunProtection
        || doctorItems.length > 0;
    if (!hasAny) return null;

    const activeHalf = Math.ceil(notes.actives.length / 2);

    return (
        <section aria-label="安全与成分" className="space-y-4">
            {notes.excluded.length > 0 && (
                <div className="flex items-start gap-2 rounded-[18px] bg-[#F1ECE3] px-5 py-3 text-[12px] font-light leading-[1.7] text-brand-bronze-dark">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    <span>已为你避开 {notes.excluded.length} 项风险成分：{notes.excluded.join("、")}</span>
                </div>
            )}

            {notes.actives.length > 0 && (
                <div className="rounded-[24px] bg-[#F1EEE9] p-5 md:p-8">
                    <p className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-primary">
                        <FlaskConical className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                        当前方案中的活性成分
                    </p>
                    <div className="mt-5 grid gap-x-10 gap-y-2 sm:grid-cols-2">
                        <BulletList items={notes.actives.slice(0, activeHalf)} />
                        <BulletList items={notes.actives.slice(activeHalf)} />
                    </div>
                </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
                {notes.patchTest && (
                    <SafetyCard
                        tone="blue"
                        icon={<TestTube className="h-4 w-4 text-brand-bronze" strokeWidth={1.8} aria-hidden="true" />}
                        title="建立耐受 / 斑贴测试"
                    >
                        <p className="text-[13px] leading-[1.85] text-brand-charcoal">{notes.patchTest}</p>
                    </SafetyCard>
                )}
                {notes.sunProtection && (
                    <SafetyCard
                        tone="blue"
                        icon={<Sun className="h-4 w-4 text-brand-bronze" strokeWidth={1.8} aria-hidden="true" />}
                        title="防晒要求"
                    >
                        <p className="text-[13px] leading-[1.85] text-brand-charcoal">{notes.sunProtection}</p>
                    </SafetyCard>
                )}
                {doctorItems.length > 0 && (
                    <SafetyCard
                        tone="sand"
                        icon={<Stethoscope className="h-4 w-4 text-brand-danger-strong" strokeWidth={1.8} aria-hidden="true" />}
                        title="什么时候需要看医生"
                    >
                        <BulletList items={doctorItems} />
                    </SafetyCard>
                )}
                {notes.conflicts.length > 0 && (
                    <SafetyCard
                        tone="sand"
                        icon={<AlertTriangle className="h-4 w-4 text-brand-warning" strokeWidth={1.8} aria-hidden="true" />}
                        title="叠加与使用禁忌"
                    >
                        <BulletList items={notes.conflicts} />
                    </SafetyCard>
                )}
            </div>
        </section>
    );
}
