'use client';

import { useState, useEffect } from 'react';
import { m } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { getScoreBand } from '@/lib/score-bands';
import { cn } from '@/lib/utils';
import { REPORT_CARD_SHADOW_CLASS } from './report/ReportPanel';

interface ResultCardsProps {
    score?: number;
    skinAge?: number;
    skinAgeRange?: [number, number];
    skinAgeFactors?: string[];
    /** 问卷/面部分析得出的肤质标签 */
    skinTypeLabel?: string;
    /** 本次主要关注点（问卷 concerns 映射后的中文标签） */
    concernsLabel?: string;
    nickname: string;
    dataSource?: "comprehensive" | "questionnaire" | "hybrid";
    /** 兼容旧调用；报告 Tab 版式不再使用紧凑形态 */
    compact?: boolean;
}

const AnimatedNumber = ({ value, duration = 0.9 }: { value: number; duration?: number }) => {
    const prefersReducedMotion = usePrefersReducedMotion();
    // 始终从 0 初始化，避免 SSR/CSR 水合不一致；减弱动效在 effect 中直接落到最终值
    const [displayValue, setDisplayValue] = useState(0);

    useEffect(() => {
        if (prefersReducedMotion) {
            setDisplayValue(Math.round(value));
            return;
        }
        let frame = 0;
        const startedAt = performance.now();
        const tick = (now: number) => {
            const progress = Math.min(1, (now - startedAt) / (duration * 1000));
            const eased = 1 - Math.pow(1 - progress, 3);
            setDisplayValue(Math.round(value * eased));
            if (progress < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [value, duration, prefersReducedMotion]);

    return (
        <m.span
            className="inline-block tabular-nums"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.4, ease: [0.22, 1, 0.36, 1] }}
            aria-label={`${Math.round(value)}`}
        >
            {displayValue}
        </m.span>
    );
};

/**
 * 结论与评分：左侧说明 + 4 个 KPI 卡（设计稿 9）。
 */
export default function ResultCards({
    score,
    skinAge,
    skinAgeRange,
    skinAgeFactors,
    skinTypeLabel,
    concernsLabel,
    nickname,
    dataSource,
}: ResultCardsProps) {
    const scoreBand = getScoreBand(score);
    const isQuestionnaireOnly = dataSource === 'questionnaire';
    const concerns = (concernsLabel ?? '')
        .split(/[、,，]/)
        .map((item) => item.trim())
        .filter(Boolean);

    return (
        <section className="grid gap-3 md:gap-6 lg:grid-cols-[0.9fr_1.8fr] lg:items-center lg:gap-14" aria-label={`${nickname || '用户'}的肤质检测结果`}>
            <div className="max-w-none md:max-w-[280px]">
                <p className="flex items-start gap-1.5 text-[13px] leading-[1.75] text-brand-ink-soft md:block md:text-[14px] md:leading-[1.8] md:text-brand-charcoal">
                    <Sparkles className="mt-[3px] h-3.5 w-3.5 shrink-0 text-brand-bronze/75 md:hidden" strokeWidth={1.7} aria-hidden="true" />
                    <span>
                        {isQuestionnaireOnly
                            ? '基于问卷回答，梳理你的肤质类型与护理重点。'
                            : '基于面部影像与问卷数据，综合评估你的肌肤状态。'}
                    </span>
                </p>
            </div>

            {/* 三个独立信息块：两张评分卡 + 一张结论卡，彼此留出间距，不再拼接成同一张面板 */}
            <div className="space-y-2.5 md:space-y-3">
                <div className="grid grid-cols-2 gap-2.5 md:gap-3">
                    <div className={cn(
                        "flex min-w-0 flex-col rounded-[20px] border border-brand-bronze/25 bg-[linear-gradient(155deg,#FFFDF8_0%,#F7EEE0_100%)] p-4 md:rounded-[24px] md:border-brand-border/50 md:bg-brand-surface-warm/50 md:p-5",
                        REPORT_CARD_SHADOW_CLASS,
                    )}>
                        <p className="text-[12px] font-medium leading-[1.5] tracking-[0.01em] text-brand-ink-soft">综合评分</p>
                        <div className="mt-3.5 flex h-8 items-baseline gap-1">
                            <span className="text-[34px] font-semibold leading-none tabular-nums text-brand-primary">
                                {score === undefined ? '—' : <AnimatedNumber value={score} />}
                            </span>
                            {score !== undefined && <span className="text-[12px] leading-none text-brand-ink-soft">分</span>}
                        </div>
                        <div className="mt-2.5">
                            {scoreBand && (
                                <span
                                    className="inline-flex w-fit whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none"
                                    style={{ color: scoreBand.color, background: scoreBand.background, borderColor: scoreBand.border }}
                                >
                                    {scoreBand.label}
                                </span>
                            )}
                        </div>
                        {typeof score === 'number' && (
                            <div className="mt-auto pt-3" aria-hidden="true">
                                <div className="h-1.5 overflow-hidden rounded-full bg-brand-bronze/15">
                                    <div
                                        className="h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none"
                                        style={{
                                            width: `${Math.max(0, Math.min(100, score))}%`,
                                            backgroundColor: scoreBand?.color ?? '#8B7355',
                                        }}
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    <div className={cn(
                        "min-w-0 rounded-[20px] border border-brand-border/50 bg-card p-4 md:rounded-[24px] md:bg-brand-surface-warm/50 md:p-5",
                        REPORT_CARD_SHADOW_CLASS,
                    )}>
                        <p className="text-[12px] font-medium leading-[1.5] tracking-[0.01em] text-brand-ink-soft">肌肤年龄</p>
                        <div
                            className="mt-3.5 flex h-8 items-baseline gap-1"
                            title={skinAgeFactors && skinAgeFactors.length > 0 ? `依据：${skinAgeFactors.slice(0, 2).join('、')}` : undefined}
                        >
                            {skinAge !== undefined && (
                                <span className="text-[12px] leading-none text-brand-ink-soft">约</span>
                            )}
                            <span className="text-[30px] font-semibold leading-none tabular-nums text-brand-primary">
                                {skinAge === undefined ? '—' : <AnimatedNumber value={skinAge} />}
                            </span>
                            {skinAge !== undefined && <span className="text-[12px] leading-none text-brand-ink-soft">岁</span>}
                        </div>
                        {skinAgeRange && (
                            <span className="mt-2.5 block text-[12px] leading-[1.6] text-brand-ink-soft">
                                参考 {skinAgeRange[0]}–{skinAgeRange[1]} 岁
                            </span>
                        )}
                        {skinAgeFactors && skinAgeFactors.length > 0 && (
                            <span
                                className="mt-1 hidden line-clamp-2 text-[12px] leading-[1.6] text-brand-ink-soft md:block"
                                title={`依据：${skinAgeFactors.slice(0, 2).join('、')}`}
                            >
                                依据：{skinAgeFactors.slice(0, 2).join('、')}
                            </span>
                        )}
                    </div>
                </div>

                {/* 结论卡：手机端为紧凑键值行（避免两列里标签竖排/留白）；sm 以上恢复两列 */}
                <div className={cn(
                    "overflow-hidden rounded-[20px] border border-brand-border/50 bg-card md:rounded-[24px] md:bg-brand-surface-warm/50",
                    REPORT_CARD_SHADOW_CLASS,
                )}>
                    <div className="grid grid-cols-1 divide-y divide-brand-border/45 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                        <div className="flex min-w-0 items-center justify-between gap-4 p-4 sm:block md:p-5">
                            <p className="shrink-0 text-[12px] font-medium leading-[1.5] tracking-[0.01em] text-brand-ink-soft">肤质类型</p>
                            <p className="min-w-0 text-right text-[16px] font-semibold leading-[1.5] text-brand-primary sm:mt-3 sm:text-left sm:text-[16px] md:text-[17px]">
                                {skinTypeLabel || '-'}
                            </p>
                        </div>

                        <div className="flex min-w-0 items-center justify-between gap-4 p-4 sm:block md:p-5">
                            <p className="shrink-0 text-[12px] font-medium leading-[1.5] tracking-[0.01em] text-brand-ink-soft">问卷关注点</p>
                            {concerns.length > 0 ? (
                                <div className="flex min-w-0 flex-wrap justify-end gap-1.5 sm:mt-2.5 sm:justify-start">
                                    {concerns.map((concern, index) => (
                                        <span
                                            key={`${concern}-${index}`}
                                            className="inline-flex max-w-full items-center rounded-full border border-brand-bronze/20 bg-brand-surface-warm/75 px-2.5 py-1 text-[12.5px] font-medium leading-[1.45] text-brand-charcoal"
                                        >
                                            <span className="break-words">{concern}</span>
                                        </span>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-[14px] leading-[1.5] text-brand-ink-soft">暂无重点</p>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
