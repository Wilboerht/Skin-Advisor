"use client";

import { m } from "framer-motion";
import { ChevronRight, TrendingDown, TrendingUp } from "lucide-react";
import type { PreviousTestSummary } from "@/lib/analysis-result";
import { getSkinTypeByIpKey } from "@/lib/result-content";
import { SKIN_AGE_NOISE_THRESHOLD, SCORE_NOISE_THRESHOLD } from "@/lib/score-bands";
import { cn } from "@/lib/utils";

interface ComparisonCardProps {
    prev: PreviousTestSummary;
    score?: number;
    skinAge?: number;
    persona?: string;
    /** 本次分析完成时间（ISO），用于与 prev.at 计算间隔 */
    at?: string;
    /** 护肤档案入口：打开「我的」账户弹层的档案 tab（由 ResultClient 统一提供） */
    onOpenDiary?: () => void;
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

// 变化量主视觉：当前绝对值由下方「专业版报告」卡承载，此卡只表达"较上次的变化"，
// 避免同屏重复展示当前分数/肌龄
function DeltaFigure({ delta, unit, goodWhenNegative = false }: { delta?: number; unit: string; goodWhenNegative?: boolean }) {
    if (delta === undefined) {
        return <span className="text-xl lg:text-2xl font-bold text-[var(--color-brand-charcoal)] leading-none">—</span>;
    }
    if (delta === 0) {
        return <span className="text-xl lg:text-2xl font-bold text-[var(--color-brand-charcoal)]/60 leading-none">持平</span>;
    }
    const good = goodWhenNegative ? delta < 0 : delta > 0;
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 text-xl lg:text-2xl font-bold leading-none",
                good ? "text-brand-success" : "text-brand-danger"
            )}
        >
            {delta > 0 ? (
                <TrendingUp className="w-4 h-4" strokeWidth={2} />
            ) : (
                <TrendingDown className="w-4 h-4" strokeWidth={2} />
            )}
            {delta > 0 ? `+${delta}` : delta}
            <span className="text-[11px] font-normal text-brand-ink-soft">{unit}</span>
        </span>
    );
}

export default function ComparisonCard({ prev, score, skinAge, persona, at, onOpenDiary }: ComparisonCardProps) {
    const rawScoreDelta = score !== undefined && typeof prev.score === "number"
        ? Math.round(score - prev.score)
        : undefined;
    const rawSkinAgeDelta = skinAge !== undefined && typeof prev.skinAge === "number"
        ? Math.round(skinAge - prev.skinAge)
        : undefined;
    // 小于噪声阈值的变化视为“基本持平”，避免把模型波动/1 岁差异说成真实趋势。
    const scoreDelta = rawScoreDelta !== undefined && Math.abs(rawScoreDelta) >= SCORE_NOISE_THRESHOLD
        ? rawScoreDelta
        : rawScoreDelta === undefined ? undefined : 0;
    const skinAgeDelta = rawSkinAgeDelta !== undefined && Math.abs(rawSkinAgeDelta) >= SKIN_AGE_NOISE_THRESHOLD
        ? rawSkinAgeDelta
        : rawSkinAgeDelta === undefined ? undefined : 0;
    const personaChanged = !!prev.persona && !!persona && prev.persona !== persona;

    const prevLabel = prev.persona ? getSkinTypeByIpKey(prev.persona)?.typeName ?? "未知肤质" : "—";
    const curLabel = persona ? getSkinTypeByIpKey(persona)?.typeName ?? "未知肤质" : "—";
    const prevDate = formatDate(prev.at);
    const gapDays = daysBetween(at, prev.at);

    // 结论文案：派系变化 > 评分变化 > 肌肤年龄 > 稳定/数据不足
    const conclusions: string[] = [];
    if (personaChanged) {
        conclusions.push(`护肤派系从「${prevLabel}」变为「${curLabel}」（可能受预算/护肤频率变化影响）`);
    }
    if (scoreDelta !== undefined && scoreDelta > 0) conclusions.push(`综合评分提升 ${scoreDelta} 分`);
    if (scoreDelta !== undefined && scoreDelta < 0) conclusions.push(`综合评分回落 ${Math.abs(scoreDelta)} 分`);
    if (skinAgeDelta !== undefined && skinAgeDelta < 0) conclusions.push(`肌肤年龄减少 ${Math.abs(skinAgeDelta)} 岁`);
    if (skinAgeDelta !== undefined && skinAgeDelta > 0) conclusions.push(`肌肤年龄增加 ${skinAgeDelta} 岁，值得关注`);
    const hasComparableMetric = scoreDelta !== undefined || skinAgeDelta !== undefined;
    if (conclusions.length === 0) {
        conclusions.push(hasComparableMetric ? "整体肌肤状态基本持平" : "暂无可对比的评分/肌龄数据");
    }
    const conclusion = conclusions.join("；");

    return (
        <m.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05, duration: 0.45 }}
            className="relative rounded-[20px] lg:rounded-[24px] p-5 lg:p-7 border border-brand-charcoal/8"
            style={{ background: "var(--color-brand-surface-warm)" }}
            aria-label="与上次测肤对比"
        >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                    <span className="relative z-10 inline-flex h-[24px] px-2 items-center justify-center rounded-full border border-[var(--color-brand-charcoal)]/15 bg-transparent text-xs font-bold text-[var(--color-brand-charcoal)] lg:h-[26px] lg:px-2.5 lg:text-xs lg:tracking-wide lg:rounded-lg lg:border lg:border-[var(--color-brand-charcoal)]/30 whitespace-nowrap">
                        趋势对比
                    </span>
                    <span className="text-[13px] text-[var(--color-brand-charcoal-light)]">
                        {gapDays !== null && prevDate
                            ? `距上次测肤 ${gapDays} 天 · ${prevDate}`
                            : prevDate
                                ? `上次测肤 · ${prevDate}`
                                : "与上次测肤对比"}
                    </span>
                </div>
                {/* 护肤档案入口：历史测肤趋势的完整档案（打开「我的」账户弹层的档案 tab；未登录展示登录引导） */}
                <button
                    onClick={() => onOpenDiary?.()}
                    className="inline-flex items-center gap-0.5 text-[12px] font-light tracking-[0.06em] text-[var(--color-brand-charcoal-light)]/70 hover:text-[var(--color-brand-charcoal-light)] transition-colors"
                    aria-label="打开护肤档案"
                >
                    护肤档案
                    <ChevronRight className="w-3.5 h-3.5" strokeWidth={2} />
                </button>
            </div>

            {/* 3 列数据：主数字为"较上次变化量"，当前绝对值见下方专业版报告卡，不重复展示。
                三卡行结构统一：标题行 → 主值行（固定高度）→ 上次行（mt-auto 吸底：
                grid stretch 已保证三卡等高，无需 min-h 预留；文字换行时该行仍底部对齐） */}
            <div className="grid grid-cols-3 gap-2 lg:gap-4 mb-4">
                <div className="rounded-xl p-3 lg:p-4 bg-brand-surface-warm border border-brand-charcoal/5 flex flex-col">
                    <p className="text-[11px] text-brand-ink-soft font-medium mb-1.5 leading-4">综合评分</p>
                    <div className="flex items-center h-6 lg:h-7">
                        <DeltaFigure delta={scoreDelta} unit="分" />
                    </div>
                    <p className="mt-auto pt-1.5 text-[10px] leading-4 text-brand-ink-soft font-light">
                        上次 {typeof prev.score === "number" ? Math.round(prev.score) : "—"} → 本次 {score !== undefined ? Math.round(score) : "—"}
                    </p>
                </div>

                <div className="rounded-xl p-3 lg:p-4 bg-background border border-brand-charcoal/5 flex flex-col">
                    <p className="text-[11px] text-brand-ink-soft font-medium mb-1.5 leading-4">肌肤年龄</p>
                    <div className="flex items-center h-6 lg:h-7">
                        <DeltaFigure delta={skinAgeDelta} unit="岁" goodWhenNegative />
                    </div>
                    <p className="mt-auto pt-1.5 text-[10px] leading-4 text-brand-ink-soft font-light">
                        上次 {typeof prev.skinAge === "number" ? Math.round(prev.skinAge) : "—"} 岁 → 本次 {skinAge !== undefined ? Math.round(skinAge) : "—"} 岁
                    </p>
                </div>

                <div className="rounded-xl p-3 lg:p-4 bg-selected border border-brand-charcoal/5 flex flex-col">
                    <p className="text-[11px] text-brand-ink-soft font-medium mb-1.5 leading-4">派系</p>
                    <div className="flex items-center h-6 lg:h-7">
                        <p className="text-xl lg:text-2xl font-bold text-[var(--color-brand-charcoal)] leading-none truncate">
                            {curLabel}
                        </p>
                    </div>
                    <p className="mt-auto pt-1.5 text-[10px] leading-4 text-brand-ink-soft font-light">上次 {prevLabel}</p>
                </div>
            </div>

            {/* 一句话结论 */}
            <p className="text-[13px] leading-relaxed text-[var(--color-brand-charcoal-light)] border-t border-dashed border-[var(--color-brand-charcoal)]/10 pt-3">
                {conclusion}
            </p>
        </m.div>
    );
}
