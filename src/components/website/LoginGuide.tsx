"use client";

import { ArrowRight, CircleUserRound } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/Toast";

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
                className="mt-7 inline-flex h-12 min-w-[220px] cursor-pointer items-center justify-center gap-2.5 rounded-full border border-brand-charcoal/10 bg-card px-8 text-[16px] font-semibold tracking-[0.06em] text-brand-charcoal shadow-[0_4px_10px_rgba(23,62,85,0.16)] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_6px_14px_rgba(23,62,85,0.20)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 focus-visible:ring-offset-2 active:translate-y-0 motion-reduce:transition-none"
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
