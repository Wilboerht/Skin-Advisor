"use client";

import { useMemo } from "react";
import {
    PolarAngleAxis,
    PolarGrid,
    PolarRadiusAxis,
    Radar,
    RadarChart,
    ResponsiveContainer,
} from "recharts";
import { useReducedMotion } from "framer-motion";
import { useMounted } from "@/hooks/use-mounted";
import type { FaceAnalysisResult, SkinCondition, ZoneData } from "@/lib/advisor-utils";
import {
    DIMENSION_LABELS,
    DIMENSION_ORDER,
    SCORE_DIRECTION_HINT,
} from "@/lib/advisor-labels";
import { getScoreBand, isAttentionScore } from "@/lib/score-bands";
import { cn } from "@/lib/utils";

interface EvidenceTabProps {
    faceAnalysis: FaceAnalysisResult | null;
}

const ZONE_LABELS = {
    forehead: "额头",
    tZone: "T字区域",
    leftCheek: "左脸颊",
    rightCheek: "右脸颊",
    eyeArea: "眼周",
    jawline: "下颌",
} as const;

const ZONE_SCORE_KEYS = ["oil", "texture", "wrinkles", "spots", "redness", "darkCircles", "firmness", "contour"] as const;

const ZONE_SCORE_LABELS: Record<(typeof ZONE_SCORE_KEYS)[number], string> = {
    oil: "水油",
    texture: "细腻",
    wrinkles: "无纹",
    spots: "无斑",
    redness: "无泛红",
    darkCircles: "眼周",
    firmness: "紧致",
    contour: "轮廓",
};

const CONDITION_SEVERITY: Record<SkinCondition["severity"], { label: string; className: string }> = {
    mild: { label: "轻度", className: "bg-[#EAE3D9] text-brand-bronze-dark" },
    moderate: { label: "中度", className: "bg-brand-warning/10 text-brand-bronze-dark" },
    severe: { label: "重度", className: "bg-brand-danger/10 text-brand-danger-strong" },
};

function zoneAverage(zone: ZoneData | undefined): number | null {
    if (!zone) return null;
    const values = ZONE_SCORE_KEYS
        .map((key) => zone[key])
        .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    if (values.length === 0) return null;
    return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function zoneNeedsAttention(zone: ZoneData): boolean {
    const scores = ZONE_SCORE_KEYS.map((key) => zone[key]).filter((value): value is number => typeof value === "number");
    if (scores.length === 0) return !!zone.condition?.trim();
    return scores.some((score) => isAttentionScore(score));
}

function zonesAreSimilar(left: ZoneData | undefined, right: ZoneData | undefined): boolean {
    if (!left || !right) return false;
    const keys = ZONE_SCORE_KEYS.filter((key) => typeof left[key] === "number" && typeof right[key] === "number");
    if (keys.length < 3) return false;
    return keys.every((key) => Math.abs((left[key] as number) - (right[key] as number)) <= 5);
}

function ScorePill({ label, score }: { label: string; score?: number }) {
    const band = getScoreBand(score);
    return (
        <div className="flex min-h-[44px] items-center justify-between gap-4 rounded-full bg-[#F1EDE6] px-5 py-2.5">
            <span className="truncate text-[13px] text-brand-charcoal">{label}</span>
            <span className="flex shrink-0 items-center gap-2">
                <span className="text-[14px] font-semibold tabular-nums text-brand-charcoal">
                    {typeof score === "number" ? `${score}` : "—"}
                </span>
                {band && (
                    <span
                        className="rounded-full px-2.5 py-1 text-[11px] font-medium leading-none"
                        style={{ color: band.color, background: band.background }}
                    >
                        {band.label}
                    </span>
                )}
            </span>
        </div>
    );
}

export function EvidenceTab({ faceAnalysis }: EvidenceTabProps) {
    const mounted = useMounted();
    const reduceMotion = useReducedMotion();

    const dimensionRows = useMemo(
        () => DIMENSION_ORDER.map((key) => ({
            key,
            label: DIMENSION_LABELS[key] ?? key,
            score: typeof faceAnalysis?.dimensions?.[key]?.score === "number"
                ? faceAnalysis.dimensions[key]!.score
                : undefined,
            notVisible: faceAnalysis?.dimensions?.[key]?.notVisible === true,
        })).filter((row) => !row.notVisible),
        [faceAnalysis]
    );

    const chartData = useMemo(
        () => dimensionRows.filter((row) => typeof row.score === "number"),
        [dimensionRows]
    );
    const leftRows = useMemo(
        () => dimensionRows.slice(0, Math.ceil(dimensionRows.length / 2)),
        [dimensionRows]
    );
    const rightRows = useMemo(
        () => dimensionRows.slice(Math.ceil(dimensionRows.length / 2)),
        [dimensionRows]
    );

    const regionScores = useMemo(() => {
        const zones = faceAnalysis?.zoneAnalysis;
        if (!zones) return [];
        const cheek = zonesAreSimilar(zones.leftCheek, zones.rightCheek)
            ? zoneAverage(zones.leftCheek)
            : null;
        return [
            { key: "forehead", label: "额头", score: zoneAverage(zones.forehead) },
            {
                key: "cheeks",
                label: "两颊",
                score: cheek ?? (Math.round(
                    [zoneAverage(zones.leftCheek), zoneAverage(zones.rightCheek)]
                        .filter((value): value is number => value !== null)
                        .reduce((sum, value, _i, arr) => sum + value / arr.length, 0)
                ) || null),
            },
            { key: "eyeArea", label: "眼周", score: zoneAverage(zones.eyeArea) },
            { key: "jawline", label: "下颌", score: zoneAverage(zones.jawline) },
            { key: "tZone", label: "T区", score: zoneAverage(zones.tZone) },
        ].filter((item) => item.score !== null);
    }, [faceAnalysis?.zoneAnalysis]);

    const zoneEntries = useMemo(() => {
        const zones = faceAnalysis?.zoneAnalysis;
        if (!zones) return [];
        return (Object.keys(ZONE_LABELS) as Array<keyof typeof ZONE_LABELS>)
            .filter((key) => key !== "rightCheek" || !zonesAreSimilar(zones.leftCheek, zones.rightCheek))
            .map((key) => ({
                key,
                label: key === "leftCheek" && zonesAreSimilar(zones.leftCheek, zones.rightCheek) ? "两颊区域" : `${ZONE_LABELS[key]}区域`,
                data: zones[key],
            }))
            .filter((entry): entry is { key: keyof typeof ZONE_LABELS; label: string; data: ZoneData } => !!entry.data && zoneNeedsAttention(entry.data));
    }, [faceAnalysis?.zoneAnalysis]);

    const conditions = faceAnalysis?.skinConditions ?? [];

    return (
        <div className="mx-auto w-full max-w-[1060px] space-y-8 md:space-y-12">
            <section aria-labelledby="dimension-overview-title">
                <h3 id="dimension-overview-title" className="text-center text-[18px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]">
                    十维数据总览
                </h3>
                {faceAnalysis?.dimensions ? (
                    <>
                        <div className="mt-6 grid items-center gap-4 md:grid-cols-[minmax(170px,1fr)_minmax(260px,1.45fr)_minmax(170px,1fr)] md:gap-6">
                            <div className="hidden flex-col gap-2 md:flex">
                                {leftRows.map((row) => <ScorePill key={row.key} label={row.label} score={row.score} />)}
                            </div>

                            <div className="relative mx-auto h-[300px] w-full max-w-[420px] md:h-[350px]" role="img" aria-label="十维肌肤评分雷达图">
                                {mounted ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <RadarChart data={chartData} outerRadius="67%" margin={{ top: 22, right: 18, bottom: 20, left: 18 }}>
                                            <PolarGrid stroke="#335569" strokeOpacity={0.12} />
                                            <PolarAngleAxis dataKey="label" tick={{ fill: "#335569", fontSize: 11 }} />
                                            <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                                            <Radar
                                                dataKey="score"
                                                stroke="#8B7355"
                                                strokeWidth={1.8}
                                                fill="#D9CBB9"
                                                fillOpacity={0.42}
                                                isAnimationActive={!reduceMotion}
                                                animationDuration={800}
                                                animationEasing="ease-out"
                                            />
                                        </RadarChart>
                                    </ResponsiveContainer>
                                ) : null}
                            </div>

                            <div className="hidden flex-col gap-2 md:flex">
                                {rightRows.map((row) => <ScorePill key={row.key} label={row.label} score={row.score} />)}
                            </div>
                        </div>

                        <div className="mt-3 grid gap-2 sm:grid-cols-2 md:hidden">
                            {dimensionRows.map((row) => <ScorePill key={row.key} label={row.label} score={row.score} />)}
                        </div>

                        <p className="mx-auto mt-3 max-w-[290px] text-balance text-center text-[12px] font-light leading-[1.7] text-brand-ink-soft">
                            {SCORE_DIRECTION_HINT}；低于 70 分标注为需关注
                        </p>
                    </>
                ) : (
                    <p className="mt-4 text-center text-[13px] leading-[1.85] text-brand-ink-soft">本次未获得可用的面部影像维度数据。</p>
                )}
            </section>

            {regionScores.length > 0 && (
                <section aria-labelledby="region-score-title">
                    <h3 id="region-score-title" className="text-[15px] font-medium leading-[1.5] text-brand-primary">区域评分</h3>
                    <div className="mt-3 rounded-[24px] bg-[#EFEAE2] px-5 py-4 md:px-6">
                        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                            {regionScores.map((item) => {
                                const band = getScoreBand(item.score ?? undefined);
                                return (
                                    <div key={item.key} className="flex items-center justify-between gap-3 py-1.5">
                                        <span className="inline-flex items-center gap-2 text-[13px] text-brand-charcoal">
                                            <span className="h-1.5 w-1.5 rounded-full bg-brand-bronze/60" aria-hidden="true" />
                                            {item.label}
                                        </span>
                                        <span className="flex items-center gap-2">
                                            {band && (
                                                <span className="rounded-full bg-card/80 px-2.5 py-1 text-[11px] font-medium leading-none" style={{ color: band.color }}>
                                                    {band.label}
                                                </span>
                                            )}
                                            <span className="text-[16px] font-semibold tabular-nums text-brand-charcoal">{item.score}</span>
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </section>
            )}

            {conditions.length > 0 && (
                <section aria-labelledby="visible-conditions-title">
                    <h3 id="visible-conditions-title" className="text-[15px] font-medium leading-[1.5] text-brand-primary">可见皮肤表现</h3>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                        {conditions.map((condition, index) => {
                            const severity = CONDITION_SEVERITY[condition.severity] ?? CONDITION_SEVERITY.mild;
                            return (
                                <div key={`${condition.condition}-${index}`} className="rounded-[24px] bg-[#F1EEE9] px-5 py-4 md:px-6 md:py-5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-[14px] font-medium leading-[1.6] text-brand-charcoal">{condition.condition}</p>
                                        <span className={cn("ml-auto rounded-full px-2.5 py-1 text-[11px] font-medium leading-none", severity.className)}>
                                            {severity.label}
                                        </span>
                                    </div>
                                    {condition.description && (
                                        <p className="mt-2 text-[13px] leading-[1.85] text-brand-charcoal-light">{condition.description}</p>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}

            {zoneEntries.length > 0 && (
                <section aria-labelledby="zone-map-title">
                    <h3 id="zone-map-title" className="text-[15px] font-medium leading-[1.5] text-brand-primary">区域皮肤地图</h3>
                    <div className="mt-3 space-y-3">
                        {zoneEntries.map(({ key, label, data }) => (
                            <div key={key} className="rounded-[24px] bg-[#EDE8E0] p-5 md:p-7">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <h4 className="text-[14px] font-medium leading-[1.6] text-brand-primary">{label}</h4>
                                        <p className="mt-2 max-w-[600px] text-[13px] leading-[1.85] text-brand-charcoal-light">
                                            {data.condition}
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {ZONE_SCORE_KEYS.map((scoreKey) => {
                                            const value = data[scoreKey];
                                            if (typeof value !== "number") return null;
                                            return (
                                                <span key={scoreKey} className="rounded-full bg-card/80 px-2.5 py-1 text-[11px] leading-none text-brand-charcoal">
                                                    {ZONE_SCORE_LABELS[scoreKey]} {value}
                                                </span>
                                            );
                                        })}
                                    </div>
                                </div>
                                {data.advice && (
                                    <p className="mt-4 border-t border-brand-charcoal/10 pt-3 text-[13px] leading-[1.85] text-brand-charcoal">
                                        <span className="font-medium">建议：</span>
                                        {data.advice}
                                    </p>
                                )}
                            </div>
                        ))}
                    </div>
                    <p className="mt-3 text-[12px] font-light leading-[1.7] text-brand-ink-soft">仅展示需要关注的区域，其余区域本次未标记问题。</p>
                </section>
            )}
        </div>
    );
}
