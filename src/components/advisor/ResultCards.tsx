'use client';

import { useState, useEffect } from 'react';
import { m } from 'framer-motion';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { getScoreBand } from '@/lib/score-bands';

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
        <section className="grid gap-4 md:gap-6 lg:grid-cols-[0.9fr_1.8fr] lg:items-center lg:gap-14" aria-label={`${nickname || '用户'}的肤质检测结果`}>
            <div className="max-w-none md:max-w-[280px]">
                <p className="text-[13.5px] leading-[1.8] text-brand-charcoal md:text-[14px]">
                    {isQuestionnaireOnly
                        ? '基于问卷回答，梳理你的肤质类型与护理重点。'
                        : '基于面部影像与问卷数据，综合评估你的肌肤状态。'}
                </p>
            </div>

            {/* 一体化摘要卡：内部用细线分区，避免多个白盒子堆叠 */}
            <div className="overflow-hidden rounded-[22px] border border-brand-border/55 bg-brand-surface-warm/45 md:rounded-[24px]">
                {/* 上排：综合评分 / 肌肤年龄 */}
                <div className="grid grid-cols-2 divide-x divide-brand-border/45">
                    <div className="min-w-0 p-4 md:p-5">
                        <p className="text-[12px] font-medium leading-[1.5] tracking-[0.01em] text-brand-ink-soft">综合评分</p>
                        <div className="mt-3.5 flex h-8 items-baseline gap-1">
                            <span className="text-[30px] font-semibold leading-none tabular-nums text-brand-charcoal">
                                {score === undefined ? '—' : <AnimatedNumber value={score} />}
                            </span>
                            {score !== undefined && <span className="text-[12px] leading-none text-brand-ink-soft">分</span>}
                        </div>
                        {scoreBand && (
                            <span
                                className="mt-2.5 inline-flex w-fit whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none"
                                style={{ color: scoreBand.color, background: scoreBand.background, borderColor: scoreBand.border }}
                            >
                                {scoreBand.label}
                            </span>
                        )}
                    </div>

                    <div className="min-w-0 p-4 md:p-5">
                        <p className="text-[12px] font-medium leading-[1.5] tracking-[0.01em] text-brand-ink-soft">肌肤年龄</p>
                        <div
                            className="mt-3.5 flex h-8 items-baseline gap-1"
                            title={skinAgeFactors && skinAgeFactors.length > 0 ? `依据：${skinAgeFactors.slice(0, 2).join('、')}` : undefined}
                        >
                            {skinAge !== undefined && (
                                <span className="text-[12px] leading-none text-brand-ink-soft">约</span>
                            )}
                            <span className="text-[30px] font-semibold leading-none tabular-nums text-brand-charcoal">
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

                {/* 下排：肤质类型 / 主要关注，关注项拆成短标签避免断字 */}
                <div className="grid grid-cols-2 divide-x divide-brand-border/45 border-t border-brand-border/45">
                    <div className="min-w-0 p-4 md:p-5">
                        <p className="text-[12px] font-medium leading-[1.5] tracking-[0.01em] text-brand-ink-soft">肤质类型</p>
                        <p className="mt-3 text-[16px] font-semibold leading-[1.5] text-brand-charcoal md:text-[17px]">
                            {skinTypeLabel ? (
                                skinTypeLabel.includes(" · ") ? (
                                    skinTypeLabel.split(" · ").map((part, index, parts) => (
                                        <span key={`${part}-${index}`} className="block">
                                            {part}{index < parts.length - 1 ? " ·" : ""}
                                        </span>
                                    ))
                                ) : (
                                    skinTypeLabel
                                )
                            ) : (
                                '-'
                            )}
                        </p>
                    </div>

                    <div className="min-w-0 p-4 md:p-5">
                        <p className="text-[12px] font-medium leading-[1.5] tracking-[0.01em] text-brand-ink-soft">主要关注</p>
                        {concerns.length > 0 ? (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {concerns.map((concern, index) => (
                                    <span
                                        key={`${concern}-${index}`}
                                        className="inline-flex max-w-full items-center rounded-full border border-brand-border/55 bg-white/60 px-2.5 py-1 text-[13px] font-medium leading-[1.45] text-brand-charcoal"
                                    >
                                        <span className="break-words">{concern}</span>
                                    </span>
                                ))}
                            </div>
                        ) : (
                            <p className="mt-3 text-[15px] leading-[1.5] text-brand-ink-soft">暂无重点</p>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
}
