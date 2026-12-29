"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { ReportTabId } from "./ReportHeader";

interface ReportPanelProps {
    id: ReportTabId;
    title: string;
    children: ReactNode;
    className?: string;
}

export const REPORT_CARD_SHADOW_CLASS =
    "shadow-[0_1px_2px_rgba(23,62,85,0.04),0_12px_28px_-24px_rgba(23,62,85,0.28)]";

/**
 * 报告内容面板：设计稿的“文件夹页签 + 大圆角浅色卡片”。
 */
export function ReportPanel({ id, title, children, className }: ReportPanelProps) {
    const isEvidence = id === "evidence";
    const isRoutine = id === "routine";

    if (isEvidence) {
        return (
            <div className={cn("relative mx-auto mt-4 w-full max-w-[1200px] px-4 sm:px-6 md:mt-6 md:px-10", className)}>
                <div className="max-md:rounded-[28px] max-md:border max-md:border-brand-border/45 max-md:bg-brand-dialog max-md:px-5 max-md:pb-7 max-md:pt-6 max-md:shadow-[0_1px_2px_rgba(23,62,85,0.04),0_12px_28px_-24px_rgba(23,62,85,0.28)]">
                    {children}
                </div>
            </div>
        );
    }

    const outerSpacing = isRoutine ? "mt-4 md:mt-10" : "mt-4 md:mt-16";
    const contentPadding = isRoutine
        ? "pt-6 md:pt-8 lg:pt-10"
        : "pt-6 md:pt-20 lg:pt-24";

    return (
        <div
            className={cn("relative mx-auto w-full max-w-[1200px] px-4 sm:px-6 md:px-10", outerSpacing, className)}
        >
            <div className={cn(
                // 与小程序的报告面板一致：手机端统一用大圆角浅色卡片包裹内容，桌面端沿用文件夹面板
                "relative rounded-[28px] border border-brand-border/45 bg-brand-dialog px-5 pb-7 md:rounded-[48px] md:px-12 md:pb-14 lg:px-12 lg:pb-16",
                REPORT_CARD_SHADOW_CLASS,
                contentPadding,
            )}>
                <div className="absolute left-10 top-0 hidden -translate-y-1/2 rounded-t-[20px] bg-brand-dialog px-9 py-3.5 text-[22px] font-semibold tracking-[0.02em] text-brand-primary md:block">
                    {title}
                </div>
                {children}
            </div>
        </div>
    );
}
