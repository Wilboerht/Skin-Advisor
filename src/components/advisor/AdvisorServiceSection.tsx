"use client";

import { useState } from "react";
import Image from "next/image";
import { m } from "framer-motion";
import { ArrowRight, QrCode, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import {
    ADVISOR_MEMBER_LEVELS,
    getAdvisorQrSrc,
    LEVEL_LABELS,
} from "@/components/website/AdvisorContactModal";

interface AdvisorServiceSectionProps {
    /** 未登录时点击登录按钮：由父级打开登录弹窗 */
    onLogin?: () => void;
    /** 普通会员：打开会员中心升级 */
    onOpenMembership?: () => void;
    className?: string;
    /** 报告 Tab 内嵌：去掉外部居中标题，由 Tab 面板承载标题 */
    embedded?: boolean;
}

/** 各会员等级的顾问服务描述（银卡及以上可扫码添加顾问，服务深度随等级递进） */
const LEVEL_SERVICE: Record<string, { title: string; desc: string }> = {
    SILVER: { title: "专属 AI 护肤顾问", desc: "报告深度解读 · 日常护理答疑" },
    GOLD: { title: "专属顾问 · 优先响应", desc: "报告深度解读 · 一对一护理建议" },
    ADVANCED: { title: "专属顾问 · 优先响应", desc: "报告深度解读 · 一对一护理建议" },
    DIAMOND: { title: "专属人工顾问 · 一对一深度服务", desc: "真人顾问报告解读 · 方案定制 · 长期陪伴" },
};

/**
 * AdvisorServiceSection — 结果页「专属护肤顾问服务」板块（位于产品推荐之下）。
 * 会员等级分治与 Dock「专属顾问」弹层一致：
 * 未登录 → 登录引导；普通会员 → 升级引导；银卡及以上 → 对应等级服务 + 顾问二维码。
 */
export function AdvisorServiceSection({ onLogin, onOpenMembership, className, embedded = false }: AdvisorServiceSectionProps) {
    const { user, isInitialized } = useAuth();
    // 二维码素材缺失时降级为占位框（与 AdvisorContactModal 同一素材、同一兜底策略）
    const [qrFailed, setQrFailed] = useState(false);

    const level = user?.membershipLevel ?? "";
    const hasAccess = !!user && ADVISOR_MEMBER_LEVELS.has(level);
    const service = LEVEL_SERVICE[level] ?? LEVEL_SERVICE.SILVER;

    if (!isInitialized) {
        return (
            <section id="advisor-service" className={cn("relative w-full scroll-mt-32", className)}>
                <div className="mx-auto w-full max-w-xl rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 md:p-8">
                    <div className="h-5 w-40 animate-pulse rounded bg-brand-charcoal/[0.06]" />
                    <div className="mt-4 h-12 w-full animate-pulse rounded-xl bg-brand-charcoal/[0.04]" />
                    <div className="mt-3 h-12 w-3/4 animate-pulse rounded-xl bg-brand-charcoal/[0.04]" />
                </div>
            </section>
        );
    }

    return (
        <section id="advisor-service" className={cn("relative w-full scroll-mt-32", className)}>
            {!embedded && (
                <m.div
                    initial={{ opacity: 0, y: 20 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    className="mb-6 pt-6 text-center lg:pt-10"
                >
                    <h2 className="text-lg font-bold tracking-wide text-brand-charcoal lg:text-2xl">
                        专属护肤顾问服务
                    </h2>
                    <p className="mt-2 text-xs text-brand-ink-soft lg:text-sm">
                        让本次诊断不止于一份报告
                    </p>
                </m.div>
            )}

            <div className={embedded ? "w-full" : "mx-auto w-full max-w-xl"}>
                {!user ? (
                    /* 未登录：登录引导 */
                    <div className="rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 md:p-8 flex flex-col items-center text-center">
                        <div className="w-12 h-12 rounded-full bg-brand-charcoal/[0.04] flex items-center justify-center mb-4">
                            <Sparkles className="w-5 h-5 text-muted-foreground" strokeWidth={1.4} />
                        </div>
                        <h3 className="text-base md:text-lg font-sans font-light text-foreground tracking-[0.02em] mb-2">
                            登录后查看您的专属顾问服务
                        </h3>
                        <p className="text-[13px] text-muted-foreground font-light leading-[1.8] tracking-[0.06em] mb-6">
                            报告解读、护理方案与产品搭配的一对一建议
                        </p>
                        {onLogin && (
                            <button
                                type="button"
                                onClick={onLogin}
                                className="group inline-flex items-center justify-center gap-2 h-11 px-8 rounded-full border border-brand-primary/25 bg-brand-primary/[0.08] backdrop-blur-md text-brand-primary text-[13px] font-normal tracking-[0.08em] transition-colors duration-300 hover:bg-brand-primary/[0.12] hover:border-brand-primary/40 cursor-pointer"
                            >
                                <span>立即登录</span>
                                <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-0.5 motion-reduce:transition-none" />
                            </button>
                        )}
                    </div>
                ) : hasAccess ? (
                    /* 银卡及以上：左右分栏服务卡（移动端堆叠）——左栏等级徽章 + 服务名 + 描述，右栏二维码 */
                    <div className={embedded
                        ? "mx-auto flex min-h-[340px] w-full max-w-[960px] flex-col items-center gap-8 px-2 py-8 md:flex-row md:gap-16 md:px-10 md:py-12"
                        : "rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 md:p-8"}
                    >
                        <div className="min-w-0 flex-1 text-center md:text-left">
                            <span className="mb-4 inline-flex h-[30px] items-center rounded-full border border-[var(--color-brand-charcoal-light)]/[0.3] bg-[var(--color-brand-charcoal-light)]/[0.04] px-4 text-[12px] font-light tracking-[0.04em] text-[var(--color-brand-charcoal-light)]">
                                {LEVEL_LABELS[level] || "会员"} · 已解锁
                            </span>
                            <h3 className={cn(
                                "mb-3 font-sans font-light tracking-[0.02em] text-foreground",
                                embedded ? "text-[23px] md:text-[26px]" : "text-lg md:text-xl",
                            )}>
                                {service.title}
                            </h3>
                            <p className={cn(
                                "font-light leading-[1.9] tracking-[0.04em] text-muted-foreground",
                                embedded ? "text-[14px] md:text-[15px]" : "text-[13px]",
                            )}>
                                {service.desc}
                                <br />
                                扫码添加顾问，带上本次报告直接聊
                            </p>
                        </div>
                        <div className={cn(
                            "shrink-0 rounded-[28px]",
                            embedded
                                ? "w-full max-w-[270px] bg-[#E6EDF5] p-4 md:w-[270px] md:p-5"
                                : "w-full max-w-[200px] border border-brand-charcoal/[0.08] bg-card p-3 md:w-[160px]",
                        )}>
                            <div className={embedded ? "rounded-[20px] bg-card p-3" : ""}>
                                {qrFailed ? (
                                    <div className="flex aspect-square w-full flex-col items-center justify-center rounded-xl border border-dashed border-border bg-brand-charcoal/[0.02] text-muted-foreground">
                                        <QrCode className="mb-2 h-10 w-10" strokeWidth={1.25} />
                                        <p className="text-[12px] font-light tracking-[0.04em]">二维码占位</p>
                                    </div>
                                ) : (
                                    <Image
                                        src={getAdvisorQrSrc(level)}
                                        alt={level === "DIAMOND" ? "专属人工顾问二维码" : "专属 AI 护肤顾问二维码"}
                                        width={200}
                                        height={200}
                                        unoptimized
                                        className="h-auto w-full rounded-xl"
                                        onError={() => setQrFailed(true)}
                                    />
                                )}
                            </div>
                            <p className="mb-1 mt-3 text-center text-[12px] font-light tracking-[0.05em] text-muted-foreground">
                                微信扫码添加
                            </p>
                        </div>
                    </div>
                ) : (
                    /* 普通会员：升级引导 */
                    <div className="rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 md:p-8 flex flex-col items-center text-center">
                        <div className="w-12 h-12 rounded-full bg-brand-charcoal/[0.04] flex items-center justify-center mb-4">
                            <Sparkles className="w-5 h-5 text-muted-foreground" strokeWidth={1.4} />
                        </div>
                        <h3 className="text-base md:text-lg font-sans font-light text-foreground tracking-[0.02em] mb-2">
                            专属 AI 护肤顾问
                        </h3>
                        <p className="text-[13px] text-muted-foreground font-light leading-[1.8] tracking-[0.06em] mb-5">
                            银卡及以上会员可添加专属 AI 护肤顾问
                            <br />
                            获得报告解读、护理方案与产品搭配的一对一建议
                        </p>
                        <span className="inline-flex h-[26px] px-3 items-center rounded-full border border-brand-charcoal/[0.12] text-[11px] font-light text-muted-foreground tracking-[0.04em] mb-5">
                            当前等级 · {LEVEL_LABELS[level] || "普通会员"}
                        </span>
                        <div className="w-full rounded-2xl border border-[var(--color-brand-charcoal-light)]/20 bg-[var(--color-brand-charcoal-light)]/[0.04] px-5 py-4">
                            <p className="text-[13px] text-[var(--color-brand-charcoal-light)] font-light tracking-[0.06em] leading-relaxed">
                                升级银卡及以上会员即可解锁
                            </p>
                        </div>
                        {onOpenMembership && (
                            <button
                                type="button"
                                onClick={onOpenMembership}
                                className="mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-[var(--color-brand-charcoal-light)]/30 bg-card px-5 text-[13px] font-medium text-[var(--color-brand-charcoal-light)] transition-colors hover:border-[var(--color-brand-charcoal-light)]/55 hover:bg-[var(--color-brand-charcoal-light)]/[0.06]"
                            >
                                去会员中心
                                <ArrowRight className="h-4 w-4" strokeWidth={1.8} />
                            </button>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}
