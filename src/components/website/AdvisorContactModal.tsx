"use client";

import { ArrowRight, Check, Crown, MessageCircleHeart, QrCode } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { AdvisorQr } from "@/components/website/AdvisorQr";
import { useIsDesktop } from "@/hooks/useMediaQuery";
import { MODAL_BODY_TEXT_CLASS } from "@/components/ui/modal-styles";

interface AdvisorContactModalProps {
    isOpen: boolean;
    onClose: () => void;
    /** 普通会员「去会员中心」：关闭顾问弹层并跳转会员中心 */
    onOpenMembership?: () => void;
}

/** 银卡及以上可使用专属护肤顾问 */
export const ADVISOR_MEMBER_LEVELS = new Set([
    "SILVER",
    "GOLD",
    "DIAMOND",
]);

export const LEVEL_LABELS: Record<string, string> = {
    REGULAR: "普通会员",
    SILVER: "银卡会员",
    GOLD: "金卡会员",
    DIAMOND: "钻石会员",
};

function MemberPill({ label }: { label: string }) {
    return (
        <span className="inline-flex h-8 items-center rounded-full bg-brand-surface-warm/65 px-3.5 text-[12px] font-light tracking-[0.03em] text-brand-charcoal-light">
            当前等级 · {label}
        </span>
    );
}

const ADVISOR_SERVICES = [
    "报告深度解读",
    "个性化护理方案",
    "产品搭配建议",
];

function AdvisorContactBody({
    hasAccess,
    levelLabel,
    onOpenMembership,
}: {
    hasAccess: boolean;
    levelLabel: string;
    onOpenMembership?: () => void;
}) {
    return (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-8">
            <div className="flex min-w-0 flex-col items-start text-left">
                <div className="flex items-center gap-3">
                    <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-brand-surface-warm/70 text-brand-primary">
                        <MessageCircleHeart className="h-6 w-6" strokeWidth={1.4} aria-hidden="true" />
                    </span>
                    <div>
                        <p className="text-[17px] font-medium leading-[1.4] text-brand-charcoal">
                            {hasAccess ? "专属护肤顾问" : "专属 AI 护肤顾问"}
                        </p>
                        <p className="mt-1 text-[12px] font-light tracking-[0.02em] text-muted-foreground">
                            {hasAccess ? "NIHPLOD 肌智派 · 1 对 1 服务" : "银卡及以上会员专享"}
                        </p>
                    </div>
                </div>

                <p className={`mt-5 ${MODAL_BODY_TEXT_CLASS}`}>
                    {hasAccess
                        ? "添加专属顾问，获取报告深度解读、方案定制与长期陪伴。"
                        : "银卡及以上会员可使用专属 AI 护肤顾问，获得一对一指导。"}
                </p>

                <ul className="mt-4 space-y-2.5">
                    {ADVISOR_SERVICES.map((service) => (
                        <li
                            key={service}
                            className="flex items-center gap-2.5 text-[13px] leading-[1.6] text-brand-ink-soft"
                        >
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-selected/75 text-brand-charcoal">
                                <Check className="h-3 w-3" strokeWidth={1.9} aria-hidden="true" />
                            </span>
                            {service}
                        </li>
                    ))}
                </ul>

                <div className="mt-5">
                    <MemberPill label={levelLabel} />
                </div>

                {!hasAccess && onOpenMembership && (
                    <button
                        type="button"
                        onClick={onOpenMembership}
                        className="mt-6 inline-flex h-[52px] min-w-[220px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-selected px-8 text-[15px] font-medium tracking-[0.03em] text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2"
                    >
                        去会员中心
                        <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    </button>
                )}
            </div>

            <div className="flex justify-center">
                <div className="rounded-[32px] border border-brand-border/70 bg-card p-3.5 shadow-[0_1px_2px_rgba(23,62,85,0.04)]">
                    <AdvisorQr
                        variant={hasAccess ? "placeholder" : "locked"}
                        caption={hasAccess ? "微信扫码添加" : undefined}
                    />
                </div>
            </div>
        </div>
    );
}

const MOBILE_STEPS = [
    "微信扫一扫",
    "添加专属顾问",
    "开始一对一咨询",
];

function WeChatIcon({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
            <path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z" />
        </svg>
    );
}

function AdvisorMobileBody({ hasAccess }: { hasAccess: boolean }) {
    if (hasAccess) {
        return (
            <div className="flex flex-col gap-5">
                <section>
                    <div className="mb-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand-surface-warm/70 text-brand-bronze-dark">
                                <QrCode className="h-4 w-4" strokeWidth={1.7} />
                            </span>
                            <h3 className="text-[14.5px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
                                扫码添加顾问
                            </h3>
                        </div>
                        <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-brand-surface-warm/70 px-2.5 text-[11px] font-medium leading-none tracking-[0.04em] text-brand-bronze-dark">
                            <WeChatIcon className="h-3.5 w-3.5" />
                            微信扫码
                        </span>
                    </div>

                    <div className="flex items-center gap-4 max-[359px]:flex-col max-[359px]:gap-3">
                        <div className="shrink-0 rounded-[26px] border border-brand-border/70 bg-card p-3 shadow-[0_1px_2px_rgba(23,62,85,0.04)]">
                            <AdvisorQr
                                variant="placeholder"
                                size={112}
                                caption=""
                                showPlaceholderLabel={false}
                            />
                        </div>
                        <ol className="min-w-0 flex-1 space-y-3 max-[359px]:w-full">
                            {MOBILE_STEPS.map((step, index) => (
                                <li key={step} className="flex items-center gap-2.5">
                                    <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-brand-selected/80 text-[11px] font-medium tabular-nums text-brand-charcoal">
                                        {index + 1}
                                    </span>
                                    <span className="text-[13px] font-light leading-[1.55] text-brand-ink-soft">
                                        {step}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    </div>
                </section>

                <p className="border-t border-brand-charcoal/10 pt-3.5 text-left text-[12px] font-light leading-relaxed text-brand-ink-soft">
                    添加专属顾问，获取报告解读与一对一护肤建议。
                </p>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-5">
            <section>
                <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand-surface-warm/70 text-brand-bronze-dark">
                            <Crown className="h-4 w-4" strokeWidth={1.7} />
                        </span>
                        <h3 className="text-[14.5px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
                            专属权益
                        </h3>
                    </div>
                    <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-brand-surface-warm/70 px-2.5 text-[11px] font-medium leading-none tracking-[0.04em] text-brand-bronze-dark">
                        银卡及以上
                    </span>
                </div>
                <ul className="divide-y divide-brand-charcoal/10 rounded-[24px] bg-brand-surface-warm/65 px-4 py-1">
                    {ADVISOR_SERVICES.map((service) => (
                        <li key={service} className="flex items-center gap-3 py-3.5">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-card/80 text-brand-bronze-dark">
                                <Check className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                            </span>
                            <span className="text-[13.5px] font-light leading-[1.6] text-brand-ink-soft/90">
                                {service}
                            </span>
                        </li>
                    ))}
                </ul>
            </section>

            <p className="border-t border-brand-charcoal/10 pt-3.5 text-left text-[12px] font-light leading-relaxed text-brand-ink-soft">
                升级银卡及以上会员，即可解锁专属顾问一对一服务。
            </p>
        </div>
    );
}

/**
 * AdvisorContactModal — 联系专属顾问（设计稿 1.7 / 1.72）
 * - PC：沉浸式大卡（外部标题 + 图标 + 会员胶囊 + 扫码区）
 * - 移动/平板：统一 ResponsiveDialog（原版式）
 */
export function AdvisorContactModal({
    isOpen,
    onClose,
    onOpenMembership,
}: AdvisorContactModalProps) {
    const { user, isInitialized } = useAuth();
    const isDesktop = useIsDesktop();
    const open = isOpen && isInitialized && !!user;
    const hasAccess = !!user && ADVISOR_MEMBER_LEVELS.has(user.membershipLevel ?? "");
    const levelLabel = LEVEL_LABELS[user?.membershipLevel ?? ""] || "普通会员";

    const handleOpenMembership = () => {
        onClose();
        onOpenMembership?.();
    };

    const body = (
        <AdvisorContactBody
            hasAccess={hasAccess}
            levelLabel={levelLabel}
            onOpenMembership={handleOpenMembership}
        />
    );

    if (isDesktop) {
        return (
            <ShowcaseDialog
                open={open}
                onOpenChange={(next) => {
                    if (!next) onClose();
                }}
                title="联系专属顾问"
                cardWidth={660}
                bodyClassName="px-12 py-10"
            >
                {body}
            </ShowcaseDialog>
        );
    }

    return (
        <ResponsiveDialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            title={
                <span className="inline-flex items-center gap-2.5 text-[18px] font-medium tracking-[0.02em]">
                    <MessageCircleHeart
                        className="size-5 shrink-0 text-brand-bronze-dark"
                        strokeWidth={1.6}
                        aria-hidden="true"
                    />
                    专属护肤顾问
                </span>
            }
            description={hasAccess ? "NIHPLOD 肌智派 · 1 对 1 服务" : `当前等级 · ${levelLabel}`}
            size="sm"
            bodyClassName="px-6 pb-6 pt-3.5"
            footer={
                hasAccess ? undefined : (
                    <button
                        type="button"
                        onClick={handleOpenMembership}
                        className="inline-flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-selected px-6 text-[15px] font-medium tracking-[0.03em] text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2"
                    >
                        去会员中心
                        <ArrowRight className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
                    </button>
                )
            }
            footerClassName="border-t border-border/60 px-6 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] pt-3.5"
        >
            <AdvisorMobileBody hasAccess={hasAccess} />
        </ResponsiveDialog>
    );
}
