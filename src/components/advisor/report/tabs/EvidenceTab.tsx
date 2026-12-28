"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
    PolarAngleAxis,
    PolarGrid,
    PolarRadiusAxis,
    Radar,
    RadarChart,
    ResponsiveContainer,
    Tooltip,
} from "recharts";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ChevronDown, Info } from "lucide-react";
import { useMounted } from "@/hooks/use-mounted";
import { useIsMobile, useIsTouch } from "@/hooks/useMediaQuery";
import type { FaceAnalysisResult, SkinCondition, ZoneData } from "@/lib/advisor-utils";
import {
    DIMENSION_DESCRIPTIONS,
    DIMENSION_LABELS,
    DIMENSION_ORDER,
    SCORE_DIRECTION_HINT,
} from "@/lib/advisor-labels";
import { getScoreBand, isAttentionScore } from "@/lib/score-bands";
import { SEVERITY_BADGE_STYLES } from "@/lib/severity-badge";
import { cn } from "@/lib/utils";

interface EvidenceTabProps {
    faceAnalysis: FaceAnalysisResult | null;
}

const ZONE_LABELS = {
    forehead: "额头",
    tZone: "T区",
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
    mild: { label: "轻度", className: SEVERITY_BADGE_STYLES.mild },
    moderate: { label: "中度", className: SEVERITY_BADGE_STYLES.moderate },
    severe: { label: "重度", className: SEVERITY_BADGE_STYLES.severe },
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

function mergeZoneData(left: ZoneData, right: ZoneData): ZoneData {
    const merged: ZoneData = { ...left };
    for (const key of ZONE_SCORE_KEYS) {
        const a = left[key];
        const b = right[key];
        if (typeof a === "number" && typeof b === "number") {
            merged[key] = Math.round((a + b) / 2);
        }
    }
    return merged;
}

function countZoneAttention(zone: ZoneData): number {
    return ZONE_SCORE_KEYS.reduce((count, key) => {
        const value = zone[key];
        return typeof value === "number" && isAttentionScore(value) ? count + 1 : count;
    }, 0);
}

interface ZoneScoreTile {
    key: (typeof ZONE_SCORE_KEYS)[number];
    label: string;
    value: number;
    attention: boolean;
    band: ReturnType<typeof getScoreBand>;
}

function zoneScoreTiles(zone: ZoneData): ZoneScoreTile[] {
    const tiles: ZoneScoreTile[] = [];
    for (const key of ZONE_SCORE_KEYS) {
        const value = zone[key];
        if (typeof value !== "number") continue;
        tiles.push({
            key,
            label: ZONE_SCORE_LABELS[key],
            value,
            attention: isAttentionScore(value),
            band: getScoreBand(value),
        });
    }
    // 需关注项排前面，其余按分数从高到低，先看到问题再看优势
    return tiles.sort((a, b) => Number(b.attention) - Number(a.attention) || b.value - a.value);
}

type DimensionKey = (typeof DIMENSION_ORDER)[number];

interface DimensionRow {
    key: DimensionKey;
    label: string;
    score?: number;
    /** 维度详细解读（AI 生成；缺失时回退为维度定义说明） */
    details: string;
    blackheads?: number;
    pimples?: number;
    notVisible: boolean;
}

function DimensionDetail({ row }: { row: DimensionRow }) {
    const hasSubScores = row.key === "acne"
        && (typeof row.blackheads === "number" || typeof row.pimples === "number");
    return (
        <div className="text-left">
            <p className="text-[13.5px] leading-[1.8] text-brand-charcoal-light">
                {row.details}
            </p>
            {hasSubScores && (
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-brand-ink-soft">
                    {typeof row.blackheads === "number" && (
                        <span>
                            黑头/闭口控制{" "}
                            <span className="font-medium tabular-nums text-brand-charcoal">{row.blackheads}</span>
                        </span>
                    )}
                    {typeof row.pimples === "number" && (
                        <span>
                            炎性痘痘控制{" "}
                            <span className="font-medium tabular-nums text-brand-charcoal">{row.pimples}</span>
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}

function ScorePill({
    label,
    score,
    expanded,
    onToggle,
    controlsId,
}: {
    label: string;
    score?: number;
    expanded: boolean;
    onToggle: () => void;
    controlsId: string;
}) {
    const band = getScoreBand(score);
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={expanded ? controlsId : undefined}
            className={cn(
                "flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-3 rounded-full bg-[#F4EFE7] px-5 py-2.5 text-left transition-colors hover:bg-[#EFE8DD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/40",
                expanded && "bg-[#EFE8DD] ring-1 ring-brand-bronze/25",
            )}
        >
            <span className="truncate text-[13px] text-brand-charcoal">{label}</span>
            <span className="flex shrink-0 items-center gap-2">
                <span className="text-[14px] font-semibold tabular-nums text-brand-charcoal">
                    {typeof score === "number" ? `${score}` : "—"}
                </span>
                {band && (
                    <span
                        className="rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none"
                        style={{ color: band.color, background: band.background, borderColor: band.border }}
                    >
                        {band.label}
                    </span>
                )}
                <ChevronDown
                    className={cn(
                        "h-4 w-4 shrink-0 text-brand-ink-soft/60 transition-[transform,color] duration-200 motion-reduce:transition-none",
                        expanded && "rotate-180 text-brand-charcoal",
                    )}
                    strokeWidth={1.8}
                    aria-hidden="true"
                />
            </span>
        </button>
    );
}

function RadarPointTooltip({
    active,
    payload,
}: {
    active?: boolean;
    payload?: ReadonlyArray<{ payload?: { label?: string; score?: number; details?: string } }>;
}) {
    if (!active || !payload?.length) return null;
    const item = payload[0]?.payload;
    if (!item || typeof item.score !== "number") return null;
    const band = getScoreBand(item.score);
    return (
        <div className="max-w-[230px] rounded-[16px] border border-brand-border/60 bg-card px-3 py-2.5 shadow-[0_8px_24px_-16px_rgba(23,62,85,0.35)]">
            <p className="text-[13px] font-medium leading-[1.45] text-brand-charcoal">{item.label}</p>
            <div className="mt-1.5 flex items-center gap-1.5">
                <span className="text-[18px] font-semibold leading-none tabular-nums text-brand-charcoal">{item.score}</span>
                <span className="text-[12px] text-brand-ink-soft">分</span>
                {band && (
                    <span
                        className="rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none"
                        style={{ color: band.color, background: band.background, borderColor: band.border }}
                    >
                        {band.label}
                    </span>
                )}
            </div>
            {item.details && (
                <p className="mt-2 text-[12px] font-light leading-[1.7] text-brand-ink-soft">{item.details}</p>
            )}
        </div>
    );
}

export function EvidenceTab({ faceAnalysis }: EvidenceTabProps) {
    const mounted = useMounted();
    const reduceMotion = useReducedMotion();
    const isTouch = useIsTouch();
    const isMobile = useIsMobile();
    const [expandedKey, setExpandedKey] = useState<DimensionKey | null>(null);
    const [showRadar, setShowRadar] = useState(false);
    const autoExpandedRef = useRef(false);
    const toggleDimension = (key: DimensionKey) => {
        setExpandedKey((prev) => (prev === key ? null : key));
    };

    // 点选雷达图圆点：桌面端展开下方解读，移动端展开并定位到对应维度行
    const handleRadarSelect = (key: DimensionKey) => {
        toggleDimension(key);
        if (typeof window !== "undefined" && window.matchMedia?.("(max-width: 767.98px)").matches) {
            window.requestAnimationFrame(() => {
                document.getElementById(`dimension-mobile-row-${key}`)?.scrollIntoView({
                    block: "center",
                    behavior: reduceMotion ? "auto" : "smooth",
                });
            });
        }
    };

    const renderRadarDot = (props: { cx?: number; cy?: number; payload?: DimensionRow }) => {
        const { cx, cy, payload } = props;
        if (typeof cx !== "number" || typeof cy !== "number" || !payload) return <g />;
        const selected = expandedKey === payload.key;
        return (
            <g
                className="cursor-pointer"
                onClick={(event) => {
                    event.stopPropagation();
                    handleRadarSelect(payload.key);
                }}
            >
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
                <circle
                    cx={cx}
                    cy={cy}
                    r={selected ? 5 : 3}
                    fill={selected ? "#00263E" : "#8B7355"}
                    stroke="#FBF8F1"
                    strokeWidth={1.5}
                />
                {selected && (
                    <circle cx={cx} cy={cy} r={9} fill="none" stroke="#8B7355" strokeOpacity={0.55} strokeWidth={1.2} />
                )}
            </g>
        );
    };

    const dimensionRows = useMemo<DimensionRow[]>(
        () => DIMENSION_ORDER.map((key) => {
            const dimension = faceAnalysis?.dimensions?.[key];
            return {
                key,
                label: DIMENSION_LABELS[key] ?? key,
                score: typeof dimension?.score === "number" ? dimension.score : undefined,
                details: dimension?.details?.trim() || DIMENSION_DESCRIPTIONS[key] || "",
                blackheads: typeof dimension?.blackheads === "number" ? dimension.blackheads : undefined,
                pimples: typeof dimension?.pimples === "number" ? dimension.pimples : undefined,
                notVisible: dimension?.notVisible === true,
            };
        }).filter((row) => !row.notVisible),
        [faceAnalysis]
    );

    const expandedRow = useMemo(
        () => (expandedKey ? dimensionRows.find((row) => row.key === expandedKey) ?? null : null),
        [dimensionRows, expandedKey]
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
        const cheeksMerged = zonesAreSimilar(zones.leftCheek, zones.rightCheek);
        return (Object.keys(ZONE_LABELS) as Array<keyof typeof ZONE_LABELS>)
            .filter((key) => key !== "rightCheek" || !cheeksMerged)
            .map((key) => {
                const mergedCheeks = key === "leftCheek" && cheeksMerged && zones.rightCheek;
                const data = mergedCheeks && zones.leftCheek ? mergeZoneData(zones.leftCheek, zones.rightCheek) : zones[key];
                return {
                    key,
                    label: mergedCheeks ? "两颊" : ZONE_LABELS[key],
                    data,
                };
            })
            .filter((entry): entry is { key: keyof typeof ZONE_LABELS; label: string; data: ZoneData } => !!entry.data && zoneNeedsAttention(entry.data))
            .map((entry) => ({ ...entry, attentionCount: countZoneAttention(entry.data) }));
    }, [faceAnalysis?.zoneAnalysis]);

    // 手机端默认展开最低分维度：用户一进来就能看到最需要关注的解读，不必逐个点开 10 项
    useEffect(() => {
        if (!isMobile || autoExpandedRef.current) return;
        const scored = dimensionRows.filter(
            (row): row is DimensionRow & { score: number } => typeof row.score === "number"
        );
        if (scored.length === 0) return;
        autoExpandedRef.current = true;
        const lowest = [...scored].sort((a, b) => a.score - b.score)[0];
        if (lowest) setExpandedKey(lowest.key);
    }, [isMobile, dimensionRows]);

    const conditions = faceAnalysis?.skinConditions ?? [];

    return (
        <div className="mx-auto w-full max-w-[1060px] space-y-6 md:space-y-12">
            <section aria-labelledby="dimension-overview-title">
                <h3 id="dimension-overview-title" className="text-center text-[18px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]">
                    十维数据总览
                </h3>
                {faceAnalysis?.dimensions ? (
                    <>
                        {/* 手机端：先看可点击的维度列表，雷达图折叠为次级图表；桌面端始终展示图表 + 两侧评分 */}
                        <button
                            type="button"
                            onClick={() => setShowRadar((value) => !value)}
                            aria-expanded={showRadar}
                            className="mt-4 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-brand-border/70 bg-card/60 text-[12.5px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 md:hidden"
                        >
                            {showRadar ? "收起雷达图" : "查看雷达图"}
                            <ChevronDown
                                aria-hidden="true"
                                className={cn(
                                    "h-3.5 w-3.5 transition-transform duration-200 motion-reduce:transition-none",
                                    showRadar && "rotate-180"
                                )}
                                strokeWidth={1.7}
                            />
                        </button>
                        <div className={cn("mt-4 md:mt-6 md:block", showRadar ? "block" : "hidden")}>
                        <div className="grid items-center gap-4 md:grid-cols-[minmax(170px,1fr)_minmax(260px,1.45fr)_minmax(170px,1fr)] md:gap-6">
                            <div className="hidden flex-col gap-2 md:flex">
                                {leftRows.map((row) => (
                                    <ScorePill
                                        key={row.key}
                                        label={row.label}
                                        score={row.score}
                                        expanded={expandedKey === row.key}
                                        onToggle={() => toggleDimension(row.key)}
                                        controlsId="dimension-detail-desktop"
                                    />
                                ))}
                            </div>

                            <div>
                            <div className="relative mx-auto h-[260px] w-full max-w-[420px] md:h-[350px]" role="img" aria-label="十维肌肤评分雷达图">
                                {mounted ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <RadarChart
                                            data={chartData}
                                            outerRadius="67%"
                                            margin={{ top: 22, right: 18, bottom: 20, left: 18 }}
                                            accessibilityLayer
                                        >
                                            <PolarGrid stroke="#335569" strokeOpacity={0.12} />
                                            <PolarAngleAxis dataKey="label" tick={{ fill: "#335569", fontSize: 11 }} />
                                            <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                                            <Radar
                                                dataKey="score"
                                                stroke="#8B7355"
                                                strokeWidth={1.8}
                                                fill="#D9CBB9"
                                                fillOpacity={0.42}
                                                dot={renderRadarDot}
                                                isAnimationActive={!reduceMotion}
                                                animationDuration={800}
                                                animationEasing="ease-out"
                                            />
                                            {!isTouch && (
                                                <Tooltip
                                                    cursor={false}
                                                    content={<RadarPointTooltip />}
                                                    wrapperStyle={{ outline: "none", zIndex: 20 }}
                                                />
                                            )}
                                        </RadarChart>
                                    </ResponsiveContainer>
                                ) : null}
                            </div>
                            <p className="mt-1 text-center text-[12px] leading-[1.6] text-brand-ink-soft md:hidden">
                                点击图中圆点查看维度解读
                            </p>
                            </div>

                            <div className="hidden flex-col gap-2 md:flex">
                                {rightRows.map((row) => (
                                    <ScorePill
                                        key={row.key}
                                        label={row.label}
                                        score={row.score}
                                        expanded={expandedKey === row.key}
                                        onToggle={() => toggleDimension(row.key)}
                                        controlsId="dimension-detail-desktop"
                                    />
                                ))}
                            </div>
                        </div>
                        </div>

                        {/* 桌面端：点击评分条后在雷达图下方展开解读，避免挤占两侧窄列 */}
                        <AnimatePresence initial={false}>
                            {expandedRow && (
                                <m.div
                                    key={expandedRow.key}
                                    id="dimension-detail-desktop"
                                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                    animate={{ height: "auto", opacity: 1 }}
                                    exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                                    transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
                                    className="hidden overflow-hidden md:block"
                                >
                                    <div className="mt-4 rounded-[20px] border border-brand-border/50 bg-[#F4EFE7] px-5 py-4">
                                        <p className="mb-2 flex items-center gap-2 text-[13px] font-medium leading-[1.5] text-brand-charcoal">
                                            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-brand-bronze/70" />
                                            {expandedRow.label}
                                        </p>
                                        <div className="border-l-2 border-brand-bronze/35 pl-3">
                                            <DimensionDetail row={expandedRow} />
                                        </div>
                                    </div>
                                </m.div>
                            )}
                        </AnimatePresence>

                        <div className="mt-4 overflow-hidden rounded-[24px] bg-[#F4EFE7] md:hidden">
                            {dimensionRows.map((row) => {
                                const band = getScoreBand(row.score);
                                const isOpen = expandedKey === row.key;
                                const detailId = `dimension-detail-mobile-${row.key}`;
                                return (
                                    <div
                                        key={row.key}
                                        id={`dimension-mobile-row-${row.key}`}
                                        className={cn(
                                            "scroll-mt-28 border-b border-brand-border/45 transition-colors duration-200 last:border-b-0 motion-reduce:transition-none",
                                            isOpen && "bg-[#EFE8DD]",
                                        )}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => toggleDimension(row.key)}
                                            aria-expanded={isOpen}
                                            aria-controls={isOpen ? detailId : undefined}
                                            className="flex min-h-[48px] w-full cursor-pointer select-none items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-brand-surface-warm/60 active:bg-brand-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-bronze/35"
                                        >
                                            <span className="min-w-0 truncate text-[13.5px] text-brand-charcoal">{row.label}</span>
                                            <span className="flex shrink-0 items-center gap-2">
                                                <span className="text-[15px] font-semibold tabular-nums text-brand-charcoal">
                                                    {typeof row.score === "number" ? row.score : "—"}
                                                </span>
                                                {band && (
                                                    <span
                                                        className="rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none"
                                                        style={{ color: band.color, background: band.background, borderColor: band.border }}
                                                    >
                                                        {band.label}
                                                    </span>
                                                )}
                                                <ChevronDown
                                                    className={cn(
                                                        "h-4 w-4 shrink-0 text-brand-ink-soft/60 transition-[transform,color] duration-200 motion-reduce:transition-none",
                                                        isOpen && "rotate-180 text-brand-charcoal",
                                                    )}
                                                    strokeWidth={1.8}
                                                    aria-hidden="true"
                                                />
                                            </span>
                                        </button>
                                        <AnimatePresence initial={false}>
                                            {isOpen && (
                                                <m.div
                                                    id={detailId}
                                                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                                    animate={{ height: "auto", opacity: 1 }}
                                                    exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                                                    transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
                                                    className="overflow-hidden"
                                                >
                                                    <div className="border-t border-brand-border/35 px-4 pb-4 pt-3">
                                                        <div className="border-l-2 border-brand-bronze/35 pl-3">
                                                            <DimensionDetail row={row} />
                                                        </div>
                                                    </div>
                                                </m.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-[12px] font-light leading-[1.7] text-brand-ink-soft">
                            <span className="whitespace-nowrap">{SCORE_DIRECTION_HINT}</span>
                            <span aria-hidden="true" className="hidden text-brand-border md:inline">·</span>
                            <span className="whitespace-nowrap">低于 70 分标注为需关注</span>
                            <span aria-hidden="true" className="hidden text-brand-border md:inline">·</span>
                            <span className="whitespace-nowrap">点击雷达图圆点或维度可展开解读</span>
                        </div>
                    </>
                ) : (
                    <p className="mt-4 text-center text-[13px] leading-[1.85] text-brand-ink-soft">本次未获得可用的面部影像维度数据。</p>
                )}
            </section>

            {regionScores.length > 0 && (
                <section aria-labelledby="region-score-title">
                    <h3 id="region-score-title" className="text-[16px] font-medium leading-[1.5] text-brand-primary">区域评分</h3>
                    <div className="mt-3 rounded-[24px] bg-[#EFEAE2] px-4 py-2 md:px-6 md:py-4">
                        <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2 sm:gap-y-2 lg:grid-cols-3">
                            {regionScores.map((item) => {
                                const band = getScoreBand(item.score ?? undefined);
                                return (
                                    <div key={item.key} className="flex items-center justify-between gap-3 py-2">
                                        <span className="inline-flex items-center gap-2 text-[13px] text-brand-charcoal">
                                            <span className="h-1.5 w-1.5 rounded-full bg-brand-bronze/60" aria-hidden="true" />
                                            {item.label}
                                        </span>
                                        <span className="flex items-center gap-2">
                                            {band && (
                                                <span
                                                    className="rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none"
                                                    style={{ color: band.color, background: band.background, borderColor: band.border }}
                                                >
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
                    <h3 id="visible-conditions-title" className="text-[16px] font-medium leading-[1.5] text-brand-primary">可见皮肤表现</h3>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                        {conditions.map((condition, index) => {
                            const severity = CONDITION_SEVERITY[condition.severity] ?? CONDITION_SEVERITY.mild;
                            return (
                                <div key={`${condition.condition}-${index}`} className="rounded-[22px] bg-[#F1EEE9] px-4 py-4 md:rounded-[24px] md:px-6 md:py-5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-[15px] font-medium leading-[1.6] text-brand-charcoal">{condition.condition}</p>
                                        <span className={cn("ml-auto rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none", severity.className)}>
                                            {severity.label}
                                        </span>
                                    </div>
                                    {condition.description && (
                                        <p className="mt-2 text-[13.5px] leading-[1.8] text-brand-charcoal-light">{condition.description}</p>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}

            {zoneEntries.length > 0 && (
                <section aria-labelledby="zone-map-title">
                    <h3 id="zone-map-title" className="text-[16px] font-medium leading-[1.5] text-brand-primary">区域皮肤地图</h3>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                        {zoneEntries.map(({ key, label, data, attentionCount }) => (
                            <article key={key} className="rounded-[24px] bg-[#F4EFE7] p-4 md:p-5">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <h4 className="text-[15px] font-medium leading-[1.5] text-brand-primary">{label}</h4>
                                        {data.condition?.trim() && (
                                            <p className="mt-1.5 text-[13.5px] leading-[1.8] text-brand-charcoal-light">
                                                {data.condition}
                                            </p>
                                        )}
                                    </div>
                                    {attentionCount > 0 && (
                                        <span className="shrink-0 rounded-full bg-brand-warning/10 px-2.5 py-1 text-[11px] font-medium leading-none text-brand-bronze-dark">
                                            {attentionCount} 项需关注
                                        </span>
                                    )}
                                </div>
                                {/* 轻量化分值网格：去掉进度条与多层边框，仅保留数值，低于 70 的项用暖色底轻提示 */}
                                <div className="mt-3.5 grid grid-cols-2 gap-2">
                                    {zoneScoreTiles(data).map((tile) => (
                                        <div
                                            key={tile.key}
                                            className={cn(
                                                "flex items-baseline justify-between gap-2 rounded-[14px] px-3 py-2.5",
                                                tile.attention
                                                    ? "bg-brand-warning/10 ring-1 ring-inset ring-brand-warning/25"
                                                    : "bg-brand-header/80",
                                            )}
                                        >
                                            <span className={cn(
                                                "text-[12px] leading-[1.4]",
                                                tile.attention ? "font-medium text-brand-bronze-dark" : "text-brand-ink-soft",
                                            )}>
                                                {tile.label}
                                            </span>
                                            <span className={cn(
                                                "text-[15px] font-semibold leading-none tabular-nums",
                                                tile.attention ? "text-brand-bronze-dark" : "text-brand-charcoal",
                                            )}>
                                                {tile.value}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                                {data.advice?.trim() && (
                                    <div className="mt-4 border-t border-brand-charcoal/[0.07] pt-3">
                                        <p className="text-[12px] font-medium leading-[1.5] text-brand-bronze-dark">护理建议</p>
                                        <p className="mt-1 text-[13.5px] leading-[1.8] text-brand-charcoal">{data.advice}</p>
                                    </div>
                                )}
                            </article>
                        ))}
                    </div>
                    <p className="mt-3 flex items-start gap-1.5 text-[12px] font-light leading-[1.7] text-brand-ink-soft">
                        <Info className="mt-[2px] h-3.5 w-3.5 shrink-0 text-brand-bronze-dark/75" strokeWidth={1.7} aria-hidden="true" />
                        <span>仅展示需要关注的区域，其余区域本次未标记问题。</span>
                    </p>
                </section>
            )}
        </div>
    );
}
