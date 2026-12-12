"use client";

import { ArrowRight, MessageCircleHeart, Smartphone, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { AdvisorQr } from "@/components/website/AdvisorQr";
import { Badge } from "@/components/ui/Badge";
import { useIsDesktop } from "@/hooks/useMediaQuery";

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
        <span className="inline-flex h-[34px] items-center rounded-full border border-brand-charcoal/20 bg-card px-4 text-[13px] font-light tracking-[0.04em] text-brand-charcoal-light">
            当前等级 · {label}
        </span>
    );
}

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
        <div className="flex flex-col items-center text-center">
            <span className="mb-10 flex h-[68px] w-[68px] items-center justify-center rounded-full bg-[#F1EDE6]">
                <MessageCircleHeart className="h-7 w-7 text-brand-primary" strokeWidth={1.4} aria-hidden="true" />
            </span>

            <p className="text-[17px] leading-[1.9] tracking-[0.02em] text-brand-charcoal-light">
                {hasAccess ? (
                    <>
                        微信扫码添加您的专属顾问
                        <br />
                        获取报告深度解读 · 方案定制 · 长期陪伴
                    </>
                ) : (
                    <>
                        银卡及以上会员可使用专属 AI 护肤顾问
                        <br />
                        获得报告解读、护理方案与产品搭配的一对一建议
                    </>
                )}
            </p>

            <div className="mt-8">
                <MemberPill label={levelLabel} />
            </div>

            <div className="mt-9">
                <AdvisorQr
                    variant={hasAccess ? "placeholder" : "locked"}
                    caption={hasAccess ? "微信扫码添加" : undefined}
                />
            </div>

            {!hasAccess && (
                <button
                    type="button"
                    onClick={onOpenMembership}
                    className="mt-6 inline-flex h-[58px] min-w-[260px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-bronze px-8 text-[16px] font-medium tracking-[0.06em] text-white transition-colors hover:bg-brand-bronze-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/50 focus-visible:ring-offset-2"
                >
                    去会员中心
                    <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                </button>
            )}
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
                cardWidth={578}
                cardHeight={690}
                bodyClassName="flex flex-col justify-start px-12 pb-10 pt-12"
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
