"use client";

import { MessageCircleHeart, Smartphone, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { Badge } from "@/components/ui/Badge";

interface AdvisorContactModalProps {
    isOpen: boolean;
    onClose: () => void;
}

/** 银卡及以上可使用小程序内的专属护肤顾问 */
export const ADVISOR_MEMBER_LEVELS = new Set([
    "SILVER",
    "GOLD",
    "DIAMOND",
    "ADVANCED",
]);

export const LEVEL_LABELS: Record<string, string> = {
    REGULAR: "普通会员",
    SILVER: "银卡会员",
    GOLD: "金卡会员",
    DIAMOND: "钻石会员",
    ADVANCED: "金卡会员",
};

const STEPS = [
    "打开微信，搜索小程序「肌智派」",
    "进入「我的」→「护肤顾问」",
    "或在测肤报告页点击「咨询护肤顾问」",
];

export function AdvisorContactModal({
    isOpen,
    onClose,
}: AdvisorContactModalProps) {
    const { user, isInitialized } = useAuth();
    const open = isOpen && isInitialized && !!user;
    const hasAccess = !!user && ADVISOR_MEMBER_LEVELS.has(user.membershipLevel ?? "");

    return (
        <ResponsiveDialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            title="专属护肤顾问"
            size="sm"
        >
            {!user ? null : hasAccess ? (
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
                            {STEPS.map((step, index) => (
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
            ) : (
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
                        当前等级 · {LEVEL_LABELS[user.membershipLevel ?? ""] || "普通会员"}
                    </Badge>

                    <div className="w-full rounded-lg border bg-muted/40 px-5 py-4">
                        <p className="text-sm leading-relaxed text-foreground">
                            升级银卡及以上会员即可解锁
                        </p>
                    </div>
                </div>
            )}
        </ResponsiveDialog>
    );
}
