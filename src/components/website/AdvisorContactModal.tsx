"use client";

import { ArrowRight, Check, MessageCircleHeart, QrCode } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { AdvisorQr } from "@/components/website/AdvisorQr";
import BorderGlow from "@/components/website/BorderGlow";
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
        <span className="inline-flex h-8 items-center rounded-full border border-brand-charcoal/20 bg-card px-3.5 text-[12px] font-light tracking-[0.04em] text-brand-charcoal-light">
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
                    <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-[#F1EDE6]">
                        <MessageCircleHeart className="h-6 w-6 text-brand-primary" strokeWidth={1.4} aria-hidden="true" />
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

                <ul className="mt-4 space-y-2">
                    {ADVISOR_SERVICES.map((service) => (
                        <li
                            key={service}
                            className="flex items-center gap-2 text-[13px] leading-[1.6] text-brand-charcoal-light"
                        >
                            <Check className="h-3.5 w-3.5 shrink-0 text-brand-charcoal-light" strokeWidth={1.8} aria-hidden="true" />
                            {service}
                        </li>
                    ))}
                </ul>

                <div className="mt-5">
                    <MemberPill label={levelLabel} />
                </div>

                {!hasAccess && (
                    <button
                        type="button"
                        onClick={onOpenMembership}
                        className="mt-6 inline-flex h-[52px] min-w-[220px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-bronze px-8 text-[15px] font-medium tracking-[0.06em] text-white transition-colors hover:bg-brand-bronze-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/50 focus-visible:ring-offset-2"
                    >
                        去会员中心
                        <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    </button>
                )}
            </div>

            <div className="flex justify-center">
                <div className="rounded-[24px] border border-brand-charcoal/[0.08] bg-card p-4">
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

function MobileSectionTitle({ children }: { children: string }) {
    return (
        <div className="mb-3 flex items-center gap-2.5">
            <span aria-hidden="true" className="h-3.5 w-1 shrink-0 rounded-full bg-[#C9A46A]" />
            <h3 className="text-[15px] font-medium leading-[1.5] tracking-[0.01em] text-[#F7F1E6]">
                {children}
            </h3>
        </div>
    );
}

function AdvisorMobileBody({
    hasAccess,
    levelLabel,
}: {
    hasAccess: boolean;
    levelLabel: string;
}) {
    if (hasAccess) {
        return (
            <div className="flex flex-col gap-4">
                <p className="text-[13px] font-light leading-[1.8] text-white/80">
                    添加专属顾问，获取报告解读与一对一建议。
                </p>

                <BorderGlow
                    className="p-4"
                    backgroundColor="#FFFDF7"
                    borderRadius={24}
                    edgeSensitivity={24}
                    glowColor="215 60 72"
                    glowRadius={12}
                    glowIntensity={0.5}
                    coneSpread={20}
                    colors={["#2E4D9E", "#C9A46A", "#173E59"]}
                    fillOpacity={0.035}
                    idleGlow={0.14}
                    animated={false}
                    interactive={false}
                >
                    <div className="mb-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F4EEE3] text-brand-bronze-dark ring-1 ring-brand-bronze/15">
                                <QrCode className="h-3.5 w-3.5" strokeWidth={1.7} />
                            </span>
                            <h3 className="text-[14.5px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
                                扫码添加顾问
                            </h3>
                        </div>
                        <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border border-brand-bronze/25 bg-[#F6F0E5] px-2.5 text-[11px] font-medium leading-none tracking-[0.05em] text-brand-bronze-dark shadow-[0_1px_2px_rgba(111,90,65,0.08)]">
                            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-brand-bronze" />
                            微信扫码
                        </span>
                    </div>

                    <div className="flex items-center gap-4 max-[359px]:flex-col max-[359px]:gap-3">
                        <div className="shrink-0 rounded-[20px] border border-[#E9DFCD] bg-white p-2.5 shadow-[inset_0_1px_2px_rgba(23,62,85,0.04)]">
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
                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F4EEE3] text-[10px] font-medium tabular-nums text-brand-ink-soft">
                                        {index + 1}
                                    </span>
                                    <span className="text-[13px] font-light leading-[1.5] text-brand-charcoal-light">
                                        {step}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    </div>
                </BorderGlow>

                <p className="text-center text-[11.5px] font-light leading-relaxed text-white/65">
                    添加后可随时查看历史对话与护肤档案
                </p>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-5">
            <p className="text-[13.5px] font-light leading-[1.85] text-white/85">
                银卡及以上会员可使用专属护肤顾问，获得报告解读、护理方案与产品搭配的一对一建议。
            </p>

            <section>
                <MobileSectionTitle>专属权益</MobileSectionTitle>
                <ul className="divide-y divide-white/12">
                    {ADVISOR_SERVICES.map((service) => (
                        <li key={service} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/12 text-[#F7F1E6]">
                                <Check className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                            </span>
                            <span className="text-[13.5px] font-light leading-[1.6] text-white/85">
                                {service}
                            </span>
                        </li>
                    ))}
                </ul>
            </section>

            <div className="flex items-center justify-between rounded-[16px] border border-white/12 bg-white/[0.07] px-4 py-3">
                <span className="text-[12.5px] font-light text-white/65">当前会员等级</span>
                <span className="text-[13px] font-medium text-[#F7F1E6]">{levelLabel}</span>
            </div>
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
            className="border-[#173E55] bg-[#173E55] text-[#F7F1E6]"
            mobileSurfaceFill="#173E55"
            closeButtonClassName="text-white/75 hover:bg-white/10 hover:text-white focus-visible:ring-white/40"
            headerClassName="border-b border-white/12"
            title={
                <span className="inline-flex items-center gap-2.5 text-[19px] font-medium tracking-[0.02em] text-[#F7F1E6]">
                    <MessageCircleHeart
                        className="size-5 shrink-0 text-[#E4C79D]"
                        strokeWidth={1.6}
                        aria-hidden="true"
                    />
                    专属护肤顾问
                </span>
            }
            description={
                <span className="text-white/70">
                    {hasAccess ? "NIHPLOD 肌智派 · 1 对 1 服务" : "银卡及以上会员专享"}
                </span>
            }
            size="sm"
            bodyClassName="px-6 pb-6 pt-5"
            footer={
                hasAccess ? undefined : (
                    <button
                        type="button"
                        onClick={handleOpenMembership}
                        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-bronze px-6 text-[15px] font-semibold tracking-[0.04em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_2px_rgba(139,115,85,0.18)] transition-[background-color,transform] hover:bg-brand-bronze-dark active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#173E55]"
                    >
                        去会员中心
                        <ArrowRight className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
                    </button>
                )
            }
            footerClassName="border-t border-white/12 px-6 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] pt-3.5"
        >
            <AdvisorMobileBody hasAccess={hasAccess} levelLabel={levelLabel} />
        </ResponsiveDialog>
    );
}
