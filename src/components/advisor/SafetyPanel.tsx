"use client";

import { AlertTriangle, FlaskConical, ShieldCheck, Stethoscope, Sun, TestTube } from "lucide-react";
import type { SafetyNotes } from "@/lib/report-safety";

interface SafetyPanelProps {
    notes?: SafetyNotes;
}

function BulletList({ items }: { items: string[] }) {
    if (items.length === 0) return <p className="text-[12.5px] text-brand-ink-soft">暂无补充信息</p>;
    return (
        <ul className="space-y-1.5">
            {items.map((item, index) => (
                <li key={`${item}-${index}`} className="flex gap-2 text-[13.5px] leading-[1.8] text-brand-charcoal">
                    <span aria-hidden="true" className="mt-[0.7em] h-1 w-1 shrink-0 rounded-full bg-brand-bronze/60" />
                    <span>{item}</span>
                </li>
            ))}
        </ul>
    );
}

function SafetyRow({
    icon,
    title,
    children,
    tone = "default",
}: {
    icon: React.ReactNode;
    title: string;
    children: React.ReactNode;
    tone?: "default" | "danger" | "warning";
}) {
    const iconTone =
        tone === "danger"
            ? "bg-brand-danger/[0.07] text-brand-danger-strong"
            : tone === "warning"
                ? "bg-brand-warning/[0.09] text-brand-warning"
                : "bg-brand-surface-warm/75 text-brand-bronze-dark";
    return (
        <div className="flex items-start gap-3 py-4 first:pt-0 last:pb-0">
            <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] ${iconTone}`}>
                {icon}
            </span>
            <div className="min-w-0 flex-1">
                <h4 className="text-[13.5px] font-medium leading-[1.5] text-brand-charcoal">{title}</h4>
                <div className="mt-1.5">{children}</div>
            </div>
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

    const noteRows = [
        notes.patchTest
            ? {
                  key: "patchTest" as const,
                  icon: <TestTube className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />,
                  title: "斑贴测试",
                  content: <p className="text-[13.5px] leading-[1.8] text-brand-charcoal">{notes.patchTest}</p>,
              }
            : null,
        notes.sunProtection
            ? {
                  key: "sunProtection" as const,
                  icon: <Sun className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />,
                  title: "防晒建议",
                  content: <p className="text-[13.5px] leading-[1.8] text-brand-charcoal">{notes.sunProtection}</p>,
              }
            : null,
        doctorItems.length > 0
            ? {
                  key: "doctor" as const,
                  icon: <Stethoscope className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />,
                  title: "什么时候需要看医生",
                  tone: "danger" as const,
                  content: <BulletList items={doctorItems} />,
              }
            : null,
        notes.conflicts.length > 0
            ? {
                  key: "conflicts" as const,
                  icon: <AlertTriangle className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />,
                  title: "叠加与使用禁忌",
                  tone: "warning" as const,
                  content: <BulletList items={notes.conflicts} />,
              }
            : null,
    ].filter((row): row is NonNullable<typeof row> => row !== null);

    return (
        <section aria-label="安全与成分" className="space-y-4">
            {notes.excluded.length > 0 && (
                <div className="flex items-start gap-2.5 rounded-[16px] border border-brand-success/15 bg-brand-success/[0.06] px-3.5 py-3 text-[12.5px] leading-[1.7] text-brand-charcoal">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-success" strokeWidth={1.8} aria-hidden="true" />
                    <span>
                        <span className="font-medium text-brand-success">已为你避开 {notes.excluded.length} 项风险成分：</span>
                        {notes.excluded.join("、")}
                    </span>
                </div>
            )}

            <div className="divide-y divide-brand-border/45">
                {notes.actives.length > 0 && (
                    <SafetyRow
                        icon={<FlaskConical className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />}
                        title="当前方案中的活性成分"
                    >
                        <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                            {notes.actives.map((active, index) => (
                                <li key={`${active}-${index}`} className="flex gap-2 text-[13.5px] leading-[1.8] text-brand-charcoal">
                                    <span aria-hidden="true" className="mt-[0.7em] h-1 w-1 shrink-0 rounded-full bg-brand-bronze/60" />
                                    <span>{active}</span>
                                </li>
                            ))}
                        </ul>
                    </SafetyRow>
                )}

                {noteRows.map((row) => (
                    <SafetyRow
                        key={row.key}
                        icon={row.icon}
                        title={row.title}
                        tone={"tone" in row ? row.tone : "default"}
                    >
                        {row.content}
                    </SafetyRow>
                ))}
            </div>
        </section>
    );
}
