"use client";

import { ArrowRight, CircleUserRound } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/Toast";

/**
 * 全站统一「未登录 → 登录引导」视图
 * - variant="default"：紧凑版（右侧登录 Sheet 内使用）
 * - variant="panel"：沉浸式大卡版（用户中心未登录态使用，标题由父级在卡外展示时卡内自动隐藏）
 */
export function LoginGuide({
    onNavigateLogin,
    onLoginIntent,
    variant = "default",
}: {
    onNavigateLogin?: () => void;
    onLoginIntent?: () => void;
    variant?: "default" | "panel";
}) {
    const { login } = useAuth();
    const toast = useToast();

    const handleLogin = () => {
        toast.info("正在前往 NIHPLOD 账号中心…");
        onLoginIntent?.();
        onNavigateLogin?.();
        login();
    };

    if (variant === "panel") {
        return (
            <div className="flex w-full flex-col items-center py-2 text-center">
                <span className="mb-5 flex h-[64px] w-[64px] items-center justify-center rounded-full bg-[#F1EDE6] sm:mb-8 sm:h-[68px] sm:w-[68px]">
                    <CircleUserRound
                        className="h-7 w-7 text-brand-primary"
                        strokeWidth={1.4}
                    />
                </span>
                <h3 className="text-[20px] font-medium leading-[1.5] tracking-[0.02em] text-foreground sm:hidden">
                    登录肌智派
                </h3>
                <p className="mt-2 max-w-[320px] text-[14px] font-light leading-[1.8] text-muted-foreground sm:mt-0 sm:max-w-[380px] sm:text-[17px] sm:leading-[1.9] sm:tracking-[0.02em] sm:text-brand-charcoal-light">
                    登录后同步测肤报告、护肤档案与会员权益
                </p>

                <button
                    type="button"
                    onClick={handleLogin}
                    className="mt-7 inline-flex h-[54px] min-w-[260px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-bronze px-8 text-[16px] font-medium tracking-[0.06em] text-white transition-colors hover:bg-brand-bronze-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/50 focus-visible:ring-offset-2 sm:mt-9"
                >
                    登录 / 注册
                    <ArrowRight className="h-4 w-4" strokeWidth={1.8} />
                </button>
                <p className="mt-4 text-[12px] font-light text-muted-foreground">
                    首次登录将自动创建账号
                </p>
            </div>
        );
    }

    return (
        <div className="flex w-full flex-col items-center py-2 text-center">
            <span className="mb-5 flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[#F1EDE6]">
                <CircleUserRound
                    className="h-6 w-6 text-brand-primary"
                    strokeWidth={1.4}
                />
            </span>
            <h3 className="text-[20px] font-medium leading-[1.5] tracking-[0.02em] text-foreground">
                登录肌智派
            </h3>
            <p className="mt-2 text-[14px] font-light leading-[1.8] text-muted-foreground">
                登录后同步测肤报告、护肤档案与会员权益
            </p>

            <button
                type="button"
                onClick={handleLogin}
                className="mt-7 inline-flex h-12 min-w-[220px] cursor-pointer items-center justify-center gap-2.5 rounded-full border border-brand-charcoal/10 bg-card px-8 text-[16px] font-semibold tracking-[0.06em] text-brand-charcoal transition-colors duration-200 hover:bg-brand-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 focus-visible:ring-offset-2"
            >
                登录 / 注册
                <ArrowRight className="h-4 w-4" strokeWidth={1.8} />
            </button>
            <p className="mt-3 text-[12px] font-light text-muted-foreground">
                首次登录将自动创建账号
            </p>
        </div>
    );
}
