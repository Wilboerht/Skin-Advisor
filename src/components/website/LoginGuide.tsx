"use client";

import {
    CircleUserRound,
    MessageCircleHeart,
    ScanFace,
    TrendingUp,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";

/**
 * 全站统一「未登录 → 登录引导」视图
 */
export function LoginGuide({
    onNavigateLogin,
    onLoginIntent,
}: {
    onNavigateLogin?: () => void;
    onLoginIntent?: () => void;
}) {
    const { login } = useAuth();
    const toast = useToast();

    const handleLogin = () => {
        toast.info("正在前往 NIHPLOD 账号中心…");
        onLoginIntent?.();
        onNavigateLogin?.();
        login();
    };

    const features = [
        {
            icon: ScanFace,
            label: "在线测肤",
            desc: "AI 面部分析，生成专属肌肤报告",
        },
        {
            icon: TrendingUp,
            label: "个性化护肤档案",
            desc: "记录每日打卡与肌肤变化趋势",
        },
        {
            icon: MessageCircleHeart,
            label: "专属顾问",
            desc: "会员专属护肤建议与服务",
        },
    ];

    return (
        <div className="flex w-full flex-col items-center py-2 text-center">
            <span className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-[#F1EDE6]">
                <CircleUserRound
                    className="h-7 w-7 text-brand-primary"
                    strokeWidth={1.4}
                />
            </span>
            <h3 className="text-[20px] font-medium leading-[1.5] tracking-[0.02em] text-foreground">
                登录肌智派
            </h3>
            <p className="mt-2 text-[14px] font-light leading-[1.8] text-muted-foreground">
                登录后同步测肤报告、护肤档案与会员权益
            </p>

            <ul className="mt-6 w-full space-y-3 rounded-[20px] border border-brand-charcoal/[0.06] bg-brand-surface-warm/70 p-4 text-left">
                {features.map((feature) => {
                    const Icon = feature.icon;
                    return (
                        <li key={feature.label} className="flex items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-card text-brand-charcoal-light shadow-[0_2px_8px_rgba(23,62,85,0.06)]">
                                <Icon className="h-4 w-4" strokeWidth={1.6} />
                            </span>
                            <div className="min-w-0">
                                <p className="text-[14px] font-medium leading-[1.6] text-foreground">
                                    {feature.label}
                                </p>
                                <p className="text-[12px] font-light leading-[1.7] text-muted-foreground">
                                    {feature.desc}
                                </p>
                            </div>
                        </li>
                    );
                })}
            </ul>

            <Button
                size="lg"
                onClick={handleLogin}
                className="mt-6 w-full max-w-[300px]"
            >
                登录 / 注册
            </Button>
            <p className="mt-3 text-[12px] font-light text-muted-foreground">
                首次登录将自动创建账号
            </p>
        </div>
    );
}
