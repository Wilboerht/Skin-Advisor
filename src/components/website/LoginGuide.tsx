"use client";

import { ArrowRight, CircleUserRound, Crown, NotebookPen, ScanFace } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/Toast";

/** 登录引导（panel 版）权益列表 */
const PANEL_BENEFITS = [
    { icon: ScanFace, title: "测肤报告", desc: "同步历次检测结果与趋势对比" },
    { icon: NotebookPen, title: "护肤档案", desc: "每日打卡记录肌肤变化" },
    { icon: Crown, title: "会员权益", desc: "等级权益与积分商城" },
] as const;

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
                <span className="mb-5 flex h-[64px] w-[64px] items-center justify-center rounded-full bg-[#F1EDE6] sm:mb-7 sm:h-[68px] sm:w-[68px]">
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

                {/* 权益列表：让登录卡片有内容分量与说服力 */}
                <div className="mx-auto mt-5 w-full max-w-[360px] sm:mt-7">
                    {PANEL_BENEFITS.map(({ icon: Icon, title, desc }) => (
                        <div key={title} className="flex items-center gap-4 py-2.5 text-left sm:py-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1EDE6]/80 text-brand-primary">
                                <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} aria-hidden="true" />
                            </span>
                            <span className="min-w-0">
                                <span className="block text-[15px] font-medium leading-[1.5] text-brand-charcoal">
                                    {title}
                                </span>
                                <span className="mt-0.5 block text-[12px] font-light leading-[1.6] text-muted-foreground">
                                    {desc}
                                </span>
                            </span>
                        </div>
                    ))}
                </div>

                <button
                    type="button"
                    onClick={handleLogin}
                    className="mt-7 inline-flex h-[54px] min-w-[260px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-bronze px-8 text-[16px] font-medium tracking-[0.06em] text-white shadow-[0_18px_40px_-20px_rgba(166,124,82,0.6)] transition-[background-color,transform] hover:bg-brand-bronze-dark active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/50 focus-visible:ring-offset-2 sm:mt-8"
                >
                    登录 / 注册
                    <ArrowRight className="h-4 w-4" strokeWidth={1.8} />
                </button>
                <p className="mt-4 text-[12px] font-light text-muted-foreground">
                    首次登录将自动创建账号 · 注册即享 10 次免费测肤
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
                className="mt-7 inline-flex h-12 min-w-[220px] cursor-pointer items-center justify-center gap-2.5 rounded-full border border-brand-charcoal/10 bg-card px-8 text-[16px] font-semibold tracking-[0.06em] text-brand-charcoal transition-[background-color,transform] duration-200 hover:bg-brand-canvas-soft active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 focus-visible:ring-offset-2"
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
