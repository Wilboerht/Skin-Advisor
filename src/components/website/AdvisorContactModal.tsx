"use client";

import { ArrowRight, Check, MessageCircleHeart, Smartphone, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { AdvisorQr } from "@/components/website/AdvisorQr";
import { Badge } from "@/components/ui/Badge";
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
    "打开微信，搜索小程序「肌智派」",
    "进入「我的」→「护肤顾问」",
    "或在测肤报告页点击「咨询护肤顾问」",
];

/** 移动端保持原版式（小程序引导步骤），PC 走设计稿 1.7 / 1.72 */
function AdvisorMobileBody({
    hasAccess,
    levelLabel,
}: {
    hasAccess: boolean;
    levelLabel: string;
}) {
    if (hasAccess) {
        return (
            <div className="flex flex-col items-center text-center">
                <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-muted">
                    <MessageCircleHeart className="size-6 text-muted-foreground" />
                </div>
                <p className="mb-2 text-sm leading-relaxed text-muted-foreground">
                    您的专属护肤顾问已迁移至微信小程序「肌智派」
                </p>
                <p className="mb-5 text-xs text-muted-foreground">
                    报告解读、护理方案、产品搭配与人工转接均在小程序内完成
                </p>

                <div className="w-full rounded-lg border bg-muted/40 px-5 py-4 text-left">
                    <div className="mb-3 flex items-center gap-2 text-sm font-medium text-foreground">
                        <Smartphone className="size-4" />
                        打开方式
                    </div>
                    <ol className="space-y-2 text-sm leading-relaxed text-muted-foreground">
                        {MOBILE_STEPS.map((step, index) => (
                            <li key={step} className="flex gap-2">
                                <span className="shrink-0 text-foreground/50">{index + 1}.</span>
                                <span>{step}</span>
                            </li>
                        ))}
                    </ol>
                </div>

                <p className="mt-5 text-xs text-muted-foreground">
                    专属服务 · 随时查看历史对话与护肤档案
                </p>
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-muted">
                <Sparkles className="size-6 text-muted-foreground" />
            </div>
            <p className="mb-5 text-sm leading-relaxed text-muted-foreground">
                银卡及以上会员可使用专属护肤顾问
                <br />
                获得报告解读、护理方案与产品搭配的一对一建议
            </p>

            <Badge variant="outline" className="mb-5">
                当前等级 · {levelLabel}
            </Badge>

            <div className="w-full rounded-lg border bg-muted/40 px-5 py-4">
                <p className="text-sm leading-relaxed text-foreground">
                    升级银卡及以上会员即可解锁
                </p>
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
            title="专属护肤顾问"
            size="sm"
        >
            <AdvisorMobileBody hasAccess={hasAccess} levelLabel={levelLabel} />
        </ResponsiveDialog>
    );
}
