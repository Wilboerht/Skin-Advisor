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
    // 检测数据页所有断点都直接铺在画布上，内容宽度与上方页签栏完全对齐
    if (id === "evidence") {
        return (
            <div className={cn("relative mx-auto mt-4 w-full max-w-[1200px] px-4 sm:px-6 md:mt-6 md:px-10", className)}>
                {children}
            </div>
        );
    }

    const isDense = id === "routine";
    const outerSpacing = isDense ? "mt-4 md:mt-10" : "mt-4 md:mt-16";
    const contentPadding = id === "routine"
        ? "pt-0 md:pt-8 lg:pt-10"
        : "pt-0 md:pt-20 lg:pt-24";

    return (
        <div
            className={cn("relative mx-auto w-full max-w-[1200px] px-4 sm:px-6 md:px-10", outerSpacing, className)}
        >
            <div className={cn(
                // 手机端不使用外层文件夹面板，也不添加任何基础内边距，内容宽度与页签栏完全一致
                "relative md:rounded-[48px] md:border md:border-brand-border/45 md:bg-brand-dialog md:px-12 md:pb-14 md:shadow-[0_1px_2px_rgba(23,62,85,0.04),0_12px_28px_-24px_rgba(23,62,85,0.28)] lg:px-12 lg:pb-16",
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
