"use client";

import { m } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { ChevronRight } from "lucide-react";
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

interface TrendMetric {
    label: string;
    previous?: number | null;
    current?: number | null;
    unit?: string;
    background: string;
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
    if (typeof previous !== "number" || typeof current !== "number") {
        return <span className="text-[26px] font-semibold leading-none text-brand-charcoal/50">—</span>;
    }
    const raw = Math.round(current - previous);
    const delta = Math.abs(raw) >= SCORE_NOISE_THRESHOLD ? raw : 0;
    if (delta === 0) {
        return <span className="text-[24px] font-semibold leading-none text-brand-charcoal/65">持平</span>;
    }
    const good = goodWhenNegative ? delta < 0 : delta > 0;
    return (
        <span className={cn("text-[26px] font-semibold leading-none tabular-nums", good ? "text-brand-success" : "text-brand-danger")}>
            {delta > 0 ? `+${delta}` : delta}
            <span className="ml-1 text-[12px] font-normal text-brand-ink-soft">{unit}</span>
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
                previous: prev.dimensions?.waterOil,
                current: dimensions?.waterOil?.score,
                unit: "分",
                background: "bg-[#F4EFE7]",
            },
            {
                label: "肌肤屏障",
                previous: prev.dimensions?.sensitivity,
                current: dimensions?.sensitivity?.score,
                unit: "分",
                background: "bg-[#E6DBCB]",
            },
            {
                label: "肤色表现",
                previous: prev.dimensions?.skinTone,
                current: dimensions?.skinTone?.score,
                unit: "分",
                background: "bg-[#EAE0D4]",
            },
        ]
        : [
            {
                label: "综合评分",
                previous: prev.score,
                current: score,
                unit: "分",
                background: "bg-[#F4EFE7]",
            },
            {
                label: "肌肤年龄",
                previous: prev.skinAge,
                current: skinAge,
                unit: "岁",
                background: "bg-[#E6DBCB]",
                goodWhenNegative: true,
            },
            {
                label: "肤质类型",
                previous: null,
                current: null,
                textValue: curLabel,
                background: "bg-[#EAE0D4]",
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
            <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                    <h3 className="text-[18px] font-medium text-brand-primary md:text-[20px]">趋势对比</h3>
                    <p className="mt-1 text-[12px] font-light leading-[1.7] text-brand-ink-soft">
                        {gapDays !== null && prevDate
                            ? `距上次测肤 ${gapDays} 天 ${prevDate}`
                            : prevDate
                                ? `上次测肤 ${prevDate}`
                                : "与上次测肤对比"}
                    </p>
                </div>
                {onOpenDiary && (
                    <button
                        type="button"
                        onClick={onOpenDiary}
                        className="inline-flex h-8 items-center gap-0.5 rounded-full px-2 text-[12px] font-normal text-brand-ink-soft transition-colors hover:bg-brand-surface-warm hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        护肤档案
                        <ChevronRight className="h-3 w-3" strokeWidth={2} />
                    </button>
                )}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3 md:gap-4">
                {metrics.map((metric) => (
                    <div key={metric.label} className={cn("flex min-h-[156px] flex-col rounded-[24px] p-5 md:min-h-[170px] md:p-6", metric.background)}>
                        <p className="text-[14px] font-medium text-brand-ink-soft">{metric.label}</p>
                        <div className="mt-5 flex items-center md:mt-6">
                            {metric.textValue != null ? (
                                <span className="text-[26px] font-semibold leading-none text-brand-charcoal">{metric.textValue}</span>
                            ) : (
                                <DeltaFigure
                                    previous={metric.previous}
                                    current={metric.current}
                                    unit={metric.unit}
                                    goodWhenNegative={metric.goodWhenNegative}
                                />
                            )}
                        </div>
                        <p className="mt-auto pt-4 text-[12px] leading-[1.7] text-brand-ink-soft">
                            {metric.textValue != null
                                ? `上次 ${prevLabel}`
                                : typeof metric.previous === "number" && typeof metric.current === "number"
                                    ? `上次 ${Math.round(metric.previous)}${metric.unit ?? ""} → 本次 ${Math.round(metric.current)}${metric.unit ?? ""}`
                                    : "暂无历史数据"}
                        </p>
                    </div>
                ))}
            </div>
        </m.section>
    );
}
