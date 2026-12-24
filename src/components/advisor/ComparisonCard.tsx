"use client";

import { m } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { ChevronRight, Droplets, Gauge, Hourglass, Layers, Palette, Shield, type LucideIcon } from "lucide-react";
import type { PreviousTestSummary } from "@/lib/analysis-result";
import type { FaceAnalysisResult } from "@/lib/advisor-utils";
import { getSkinTypeByIpKey } from "@/lib/result-content";
import { SCORE_NOISE_THRESHOLD } from "@/lib/score-bands";
import { cn } from "@/lib/utils";

interface ComparisonCardProps {
    prev: PreviousTestSummary;
    score?: number;
    skinAge?: number;
    persona?: string;
    dimensions?: FaceAnalysisResult["dimensions"];
    /** 本次分析完成时间（ISO），用于与 prev.at 计算间隔 */
    at?: string;
    /** 护肤档案入口：在报告页脚提供弱化入口 */
    onOpenDiary?: () => void;
}

type TrendTone = "azure" | "success" | "gold";

const TREND_TONES: Record<TrendTone, { card: string; icon: string }> = {
    azure: { card: "bg-brand-azure/[0.09]", icon: "text-brand-azure" },
    success: { card: "bg-brand-success/[0.08]", icon: "text-brand-success" },
    gold: { card: "bg-brand-gold/[0.15]", icon: "text-brand-bronze-dark" },
};

interface TrendMetric {
    label: string;
    icon: LucideIcon;
    tone: TrendTone;
    previous?: number | null;
    current?: number | null;
    unit?: string;
    goodWhenNegative?: boolean;
    textValue?: string | null;
}

function formatDate(iso?: string | null): string | null {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

function daysBetween(end?: string | null, start?: string | null): number | null {
    if (!end || !start) return null;
    const s = new Date(start).getTime();
    const e = new Date(end).getTime();
    if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
    const days = Math.floor((e - s) / 86400000);
    return days > 0 ? days : null;
}

function DeltaFigure({ previous, current, unit, goodWhenNegative = false }: {
    previous?: number | null;
    current?: number | null;
    unit?: string;
    goodWhenNegative?: boolean;
}) {
    const chipClass =
        "inline-flex h-7 min-w-[56px] shrink-0 items-center justify-center gap-0.5 rounded-full bg-card/80 px-2.5 text-[12px] font-medium leading-none tabular-nums";
    if (typeof previous !== "number" || typeof current !== "number") {
        return <span className={cn(chipClass, "text-brand-ink-soft/70")}>—</span>;
    }
    const raw = Math.round(current - previous);
    if (Math.abs(raw) < SCORE_NOISE_THRESHOLD) {
        return (
            <span className={cn(chipClass, "text-brand-ink-soft")}>
                {raw === 0 ? "持平" : "基本持平"}
            </span>
        );
    }
    const good = goodWhenNegative ? raw < 0 : raw > 0;
    return (
        <span
            className={cn(
                chipClass,
                good ? "text-brand-success" : "text-brand-danger-strong",
            )}
        >
            {raw > 0 ? `+${raw}` : raw}
            <span className="text-[11px] font-normal">{unit}</span>
        </span>
    );
}

export default function ComparisonCard({
    prev,
    score,
    skinAge,
    persona,
    dimensions,
    at,
    onOpenDiary,
}: ComparisonCardProps) {
    const reduceMotion = usePrefersReducedMotion();
    const prevDate = formatDate(prev.at);
    const gapDays = daysBetween(at, prev.at);
    const prevLabel = prev.persona ? getSkinTypeByIpKey(prev.persona)?.typeName ?? "未知肤质" : "—";
    const curLabel = persona ? getSkinTypeByIpKey(persona)?.typeName ?? "未知肤质" : "—";

    // 优先使用真实维度数据；旧快照没有维度时回退到评分/肌龄/派系。
    const hasDimensionHistory = prev.dimensions && (
        typeof prev.dimensions.waterOil === "number"
        || typeof prev.dimensions.sensitivity === "number"
        || typeof prev.dimensions.skinTone === "number"
    );

    const metrics: TrendMetric[] = hasDimensionHistory
        ? [
            {
                label: "水油状态",
                icon: Droplets,
                tone: "azure",
                previous: prev.dimensions?.waterOil,
                current: dimensions?.waterOil?.score,
                unit: "分",
            },
            {
                label: "肌肤屏障",
                icon: Shield,
                tone: "success",
                previous: prev.dimensions?.sensitivity,
                current: dimensions?.sensitivity?.score,
                unit: "分",
            },
            {
                label: "肤色表现",
                icon: Palette,
                tone: "gold",
                previous: prev.dimensions?.skinTone,
                current: dimensions?.skinTone?.score,
                unit: "分",
            },
        ]
        : [
            {
                label: "综合评分",
                icon: Gauge,
                tone: "azure",
                previous: prev.score,
                current: score,
                unit: "分",
            },
            {
                label: "肌肤年龄",
                icon: Hourglass,
                tone: "success",
                previous: prev.skinAge,
                current: skinAge,
                unit: "岁",
                goodWhenNegative: true,
            },
            {
                label: "肤质类型",
                icon: Layers,
                tone: "gold",
                previous: null,
                current: null,
                textValue: curLabel,
            },
        ];

    return (
        <m.section
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }}
            aria-label="与上次测肤对比"
            className="mt-8 md:mt-12"
        >
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-[18px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]">趋势对比</h3>
                {onOpenDiary && (
                    <button
                        type="button"
                        onClick={onOpenDiary}
                        className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-full px-2 text-[12px] font-normal text-brand-ink-soft transition-colors hover:bg-brand-surface-warm hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        护肤档案
                        <ChevronRight className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                    </button>
                )}
            </div>
            <p className="mt-1 text-[12px] font-light leading-[1.7] text-brand-ink-soft">
                {gapDays !== null && prevDate
                    ? `距上次测肤 ${gapDays} 天 · ${prevDate}`
                    : prevDate
                        ? `上次测肤 · ${prevDate}`
                        : "与上次测肤对比"}
            </p>

            <div className="mt-3.5 grid gap-2.5 sm:grid-cols-3 md:gap-4">
                {metrics.map((metric) => {
                    const Icon = metric.icon;
                    const tone = TREND_TONES[metric.tone];
                    return (
                        <div key={metric.label} className={cn("flex flex-col rounded-[24px] p-4 md:p-5", tone.card)}>
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-2">
                                    <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-card/75", tone.icon)}>
                                        <Icon className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                                    </span>
                                    <p className="truncate text-[14px] font-medium leading-[1.5] text-brand-charcoal">{metric.label}</p>
                                </div>
                                {metric.textValue != null ? (
                                    <span className="inline-flex h-7 max-w-[52%] shrink-0 items-center truncate rounded-full bg-card/80 px-3 text-[12px] font-medium leading-none text-brand-charcoal">
                                        {metric.textValue}
                                    </span>
                                ) : (
                                    <DeltaFigure
                                        previous={metric.previous}
                                        current={metric.current}
                                        unit={metric.unit}
                                        goodWhenNegative={metric.goodWhenNegative}
                                    />
                                )}
                            </div>
                            <p className="mt-3 text-[12px] leading-[1.7] text-brand-ink-soft">
                                {metric.textValue != null ? (
                                    `上次 ${prevLabel}`
                                ) : typeof metric.previous === "number" && typeof metric.current === "number" ? (
                                    <>
                                        上次 {Math.round(metric.previous)}{metric.unit ?? ""}
                                        <span aria-hidden="true" className="mx-1.5 text-brand-ink-soft/40">→</span>
                                        本次 <span className="font-medium text-brand-charcoal">{Math.round(metric.current)}{metric.unit ?? ""}</span>
                                    </>
                                ) : (
                                    "暂无历史数据"
                                )}
                            </p>
                        </div>
                    );
                })}
            </div>
        </m.section>
    );
}
