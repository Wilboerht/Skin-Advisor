"use client";

import { m } from "framer-motion";
import { ArrowRight, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { AdvisorQr } from "@/components/website/AdvisorQr";
import {
    ADVISOR_MEMBER_LEVELS,
    LEVEL_LABELS,
} from "@/components/website/AdvisorContactModal";

interface AdvisorServiceSectionProps {
    onLogin?: () => void;
    onOpenMembership?: () => void;
    className?: string;
    embedded?: boolean;
}

const LEVEL_SERVICE: Record<string, { title: string; desc: string }> = {
    SILVER: { title: "专属 AI 护肤顾问", desc: "报告深度解读 · 日常护理答疑" },
    GOLD: { title: "专属顾问 · 优先响应", desc: "报告深度解读 · 一对一护理建议" },
    DIAMOND: { title: "专属人工顾问 · 一对一深度服务", desc: "真人顾问报告解读 · 方案定制 · 长期陪伴" },
};

export function AdvisorServiceSection({
    onLogin,
    onOpenMembership,
    className,
    embedded = false,
}: AdvisorServiceSectionProps) {
    const { user, isInitialized } = useAuth();
    const level = user?.membershipLevel ?? "";
    const hasAccess = !!user && ADVISOR_MEMBER_LEVELS.has(level);
    const service = LEVEL_SERVICE[level] ?? LEVEL_SERVICE.SILVER;

    if (!isInitialized) {
        return (
            <section id="advisor-service" className={cn("relative w-full scroll-mt-32", className)}>
                <div className={`mx-auto w-full max-w-xl p-6 md:p-8 ${embedded ? "rounded-[24px] bg-brand-surface-warm/45" : "rounded-3xl border border-brand-charcoal/[0.08] bg-card"}`}>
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
                        扫码添加专属顾问，获取报告深度解读与一对一护理建议
                    </p>
                </m.div>
            )}

            <div className={embedded ? "w-full" : "mx-auto w-full max-w-xl"}>
                {!user ? (
                    <div className={`flex flex-col items-center text-center ${embedded ? "rounded-[24px] bg-brand-surface-warm/55 p-5 md:p-8" : "rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 md:p-8"}`}>
                        <div className={`mb-4 flex h-12 w-12 items-center justify-center rounded-full text-brand-bronze-dark ${embedded ? "bg-brand-selected/80" : "bg-brand-charcoal/[0.04] text-muted-foreground"}`}>
                            <Sparkles className={`h-5 w-5 ${embedded ? "text-brand-bronze-dark" : "text-muted-foreground"}`} strokeWidth={1.4} />
                        </div>
                        <h3 className={embedded ? "mb-2 font-sans text-[18px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]" : "mb-2 font-sans text-base font-light tracking-[0.02em] text-foreground md:text-lg"}>
                            登录后查看您的专属顾问服务
                        </h3>
                        <p className={embedded ? "mb-5 text-[13px] leading-[1.85] text-brand-ink-soft" : "mb-6 text-[13px] font-light leading-[1.8] tracking-[0.06em] text-muted-foreground"}>
                            报告解读、护理方案与产品搭配的一对一建议
                        </p>
                        {onLogin && (
                            <button
                                type="button"
                                onClick={onLogin}
                                className={embedded
                                    ? "group inline-flex h-11 items-center justify-center gap-2 rounded-full bg-brand-selected px-7 text-[13px] font-medium tracking-[0.02em] text-brand-charcoal transition-colors hover:bg-brand-selected/85"
                                    : "group inline-flex h-11 items-center justify-center gap-2 rounded-full border border-brand-primary/25 bg-brand-primary/[0.08] px-8 text-[13px] font-normal tracking-[0.08em] text-brand-primary backdrop-blur-md transition-colors duration-300 hover:border-brand-primary/40 hover:bg-brand-primary/[0.12]"}
                            >
                                <span>立即登录</span>
                                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5 motion-reduce:transition-none" />
                            </button>
                        )}
                    </div>
                ) : hasAccess ? (
                    <div
                        className={
                            embedded
                                ? "mx-auto flex w-full max-w-[960px] flex-col items-center gap-6 px-0 py-2 md:min-h-[340px] md:flex-row md:gap-16 md:px-10 md:py-12"
                                : "rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 md:p-8"
                        }
                    >
                        <div className="min-w-0 flex-1 text-center md:text-left">
                            <span className={cn(
                                "inline-flex items-center rounded-full",
                                embedded
                                    ? "mb-3 h-6 bg-brand-selected px-2.5 text-[11px] font-medium leading-none tracking-[0.02em] text-brand-charcoal"
                                    : "mb-4 h-[30px] border border-[var(--color-brand-charcoal-light)]/[0.3] bg-[var(--color-brand-charcoal-light)]/[0.04] px-4 text-[12px] font-light tracking-[0.04em] text-[var(--color-brand-charcoal-light)]"
                            )}>
                                {LEVEL_LABELS[level] || "会员"} · 已解锁
                            </span>
                            <h3
                                className={cn(
                                    "font-sans tracking-[0.02em]",
                                    embedded
                                        ? "mb-2 text-[18px] font-medium leading-[1.45] text-brand-primary md:text-[20px]"
                                        : "mb-3 text-lg font-light text-foreground md:text-xl"
                                )}
                            >
                                {service.title}
                            </h3>
                            <p
                                className={cn(
                                    embedded
                                        ? "text-[13px] leading-[1.85] tracking-[0.01em] text-brand-ink-soft md:text-[14px]"
                                        : "text-[13px] font-light leading-[1.9] tracking-[0.04em] text-muted-foreground"
                                )}
                            >
                                {service.desc}
                                <br />
                                扫码添加顾问，带上本次报告直接聊
                            </p>
                        </div>
                        <div
                            className={cn(
                                "shrink-0",
                                embedded
                                    ? "w-full max-w-[300px] rounded-[24px] bg-brand-surface-warm/65 p-3.5 md:w-[300px]"
                                    : "w-full max-w-[260px] rounded-2xl border border-brand-charcoal/[0.08] bg-card p-4"
                            )}
                        >
                            <div className={cn("p-3", embedded ? "rounded-[18px] bg-card/75" : "rounded-[20px] bg-card/70")}>
                                <AdvisorQr
                                    variant="placeholder"
                                    caption="微信扫码添加"
                                    showCenterIcon={false}
                                />
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className={`flex flex-col items-center text-center ${embedded ? "rounded-[24px] bg-brand-surface-warm/55 p-5 md:p-8" : "rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 md:p-8"}`}>
                        <div className={`mb-4 flex h-12 w-12 items-center justify-center rounded-full ${embedded ? "bg-brand-selected/80" : "bg-brand-charcoal/[0.04]"}`}>
                            <Sparkles className={`h-5 w-5 ${embedded ? "text-brand-bronze-dark" : "text-muted-foreground"}`} strokeWidth={1.4} />
                        </div>
                        <h3 className={embedded ? "mb-2 font-sans text-[18px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]" : "mb-2 font-sans text-base font-light tracking-[0.02em] text-foreground md:text-lg"}>
                            专属 AI 护肤顾问
                        </h3>
                        <p className={embedded ? "mb-4 text-[13px] leading-[1.85] text-brand-ink-soft" : "mb-5 text-[13px] font-light leading-[1.8] tracking-[0.06em] text-muted-foreground"}>
                            银卡及以上会员可使用专属 AI 护肤顾问
                            <br />
                            获得报告解读、护理方案与产品搭配的一对一建议
                        </p>
                        <span className={embedded ? "mb-4 inline-flex h-6 items-center rounded-full bg-brand-selected px-2.5 text-[11px] font-medium leading-none tracking-[0.02em] text-brand-charcoal" : "mb-5 inline-flex h-[26px] items-center rounded-full border border-brand-charcoal/[0.12] px-3 text-[11px] font-light tracking-[0.04em] text-muted-foreground"}>
                            当前等级 · {LEVEL_LABELS[level] || "普通会员"}
                        </span>
                        <div className={embedded ? "w-full rounded-[18px] bg-card/70 px-4 py-3.5" : "w-full rounded-2xl border border-[var(--color-brand-charcoal-light)]/20 bg-[var(--color-brand-charcoal-light)]/[0.04] px-5 py-4"}>
                            <p className={embedded ? "text-[13px] leading-[1.85] text-brand-ink-soft" : "text-[13px] font-light leading-relaxed tracking-[0.06em] text-[var(--color-brand-charcoal-light)]"}>
                                升级银卡及以上会员即可解锁
                            </p>
                        </div>
                        {onOpenMembership && (
                            <button
                                type="button"
                                onClick={onOpenMembership}
                                className={embedded
                                    ? "mt-4 inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-brand-selected px-6 text-[13px] font-medium text-brand-charcoal transition-colors hover:bg-brand-selected/85"
                                    : "mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-[var(--color-brand-charcoal-light)]/30 bg-card px-5 text-[13px] font-medium text-[var(--color-brand-charcoal-light)] transition-colors hover:border-[var(--color-brand-charcoal-light)]/55 hover:bg-[var(--color-brand-charcoal-light)]/[0.06]"}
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
