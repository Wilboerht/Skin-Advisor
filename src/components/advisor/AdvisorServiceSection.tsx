"use client";

import { m } from "framer-motion";
import { ArrowRight, MessageCircleHeart, Smartphone, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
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
    ADVANCED: { title: "专属顾问 · 优先响应", desc: "报告深度解读 · 一对一护理建议" },
    DIAMOND: { title: "专属顾问 · 深度服务", desc: "报告深度解读 · 方案定制 · 长期陪伴" },
};

const STEPS = [
    "打开微信，搜索小程序「肌智派」",
    "进入「我的」→「护肤顾问」",
    "或在报告页点击「咨询护肤顾问」",
];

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
                        顾问对话已迁移至微信小程序「肌智派」
                    </p>
                </m.div>
            )}

            <div className={embedded ? "w-full" : "mx-auto w-full max-w-xl"}>
                {!user ? (
                    <div className="flex flex-col items-center rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 text-center md:p-8">
                        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-brand-charcoal/[0.04]">
                            <Sparkles className="h-5 w-5 text-muted-foreground" strokeWidth={1.4} />
                        </div>
                        <h3 className="mb-2 font-sans text-base font-light tracking-[0.02em] text-foreground md:text-lg">
                            登录后查看您的专属顾问服务
                        </h3>
                        <p className="mb-6 text-[13px] font-light leading-[1.8] tracking-[0.06em] text-muted-foreground">
                            报告解读、护理方案与产品搭配的一对一建议
                        </p>
                        {onLogin && (
                            <button
                                type="button"
                                onClick={onLogin}
                                className="group inline-flex h-11 items-center justify-center gap-2 rounded-full border border-brand-primary/25 bg-brand-primary/[0.08] px-8 text-[13px] font-normal tracking-[0.08em] text-brand-primary backdrop-blur-md transition-colors duration-300 hover:border-brand-primary/40 hover:bg-brand-primary/[0.12]"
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
                                ? "mx-auto flex min-h-[340px] w-full max-w-[960px] flex-col items-center gap-8 px-2 py-8 md:flex-row md:gap-16 md:px-10 md:py-12"
                                : "rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 md:p-8"
                        }
                    >
                        <div className="min-w-0 flex-1 text-center md:text-left">
                            <span className="mb-4 inline-flex h-[30px] items-center rounded-full border border-[var(--color-brand-charcoal-light)]/[0.3] bg-[var(--color-brand-charcoal-light)]/[0.04] px-4 text-[12px] font-light tracking-[0.04em] text-[var(--color-brand-charcoal-light)]">
                                {LEVEL_LABELS[level] || "会员"} · 已解锁
                            </span>
                            <h3
                                className={cn(
                                    "mb-3 font-sans font-light tracking-[0.02em] text-foreground",
                                    embedded ? "text-[23px] md:text-[26px]" : "text-lg md:text-xl"
                                )}
                            >
                                {service.title}
                            </h3>
                            <p
                                className={cn(
                                    "font-light leading-[1.9] tracking-[0.04em] text-muted-foreground",
                                    embedded ? "text-[14px] md:text-[15px]" : "text-[13px]"
                                )}
                            >
                                {service.desc}
                                <br />
                                顾问对话、报告同步和人工转接均在小程序内完成
                            </p>
                            <div className="mt-5 flex items-center justify-center gap-2 text-[12px] font-light tracking-[0.04em] text-muted-foreground md:justify-start">
                                <Smartphone className="h-4 w-4" />
                                微信搜索小程序「肌智派」
                            </div>
                        </div>
                        <div
                            className={cn(
                                "shrink-0 rounded-[28px]",
                                embedded
                                    ? "w-full max-w-[300px] bg-[#E6EDF5] p-4 md:w-[300px] md:p-5"
                                    : "w-full max-w-[260px] rounded-2xl border border-brand-charcoal/[0.08] bg-card p-4"
                            )}
                        >
                            <div className="rounded-[20px] bg-card p-3">
                                <div className="mb-3 flex items-center gap-2 text-sm font-medium text-foreground">
                                    <MessageCircleHeart className="h-4 w-4" />
                                    打开方式
                                </div>
                                <ol className="space-y-2 text-left text-[12px] leading-relaxed text-muted-foreground">
                                    {STEPS.map((step, index) => (
                                        <li key={step} className="flex gap-2">
                                            <span className="shrink-0 text-foreground/50">{index + 1}.</span>
                                            <span>{step}</span>
                                        </li>
                                    ))}
                                </ol>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col items-center rounded-3xl border border-brand-charcoal/[0.08] bg-card p-6 text-center md:p-8">
                        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-brand-charcoal/[0.04]">
                            <Sparkles className="h-5 w-5 text-muted-foreground" strokeWidth={1.4} />
                        </div>
                        <h3 className="mb-2 font-sans text-base font-light tracking-[0.02em] text-foreground md:text-lg">
                            专属 AI 护肤顾问
                        </h3>
                        <p className="mb-5 text-[13px] font-light leading-[1.8] tracking-[0.06em] text-muted-foreground">
                            银卡及以上会员可使用专属 AI 护肤顾问
                            <br />
                            获得报告解读、护理方案与产品搭配的一对一建议
                        </p>
                        <span className="mb-5 inline-flex h-[26px] items-center rounded-full border border-brand-charcoal/[0.12] px-3 text-[11px] font-light tracking-[0.04em] text-muted-foreground">
                            当前等级 · {LEVEL_LABELS[level] || "普通会员"}
                        </span>
                        <div className="w-full rounded-2xl border border-[var(--color-brand-charcoal-light)]/20 bg-[var(--color-brand-charcoal-light)]/[0.04] px-5 py-4">
                            <p className="text-[13px] font-light leading-relaxed tracking-[0.06em] text-[var(--color-brand-charcoal-light)]">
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
