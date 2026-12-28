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
    "shadow-[0_1px_2px_rgba(23,62,85,0.05),0_10px_24px_-22px_rgba(23,62,85,0.18)]";

/**
 * 报告内容面板：设计稿的“文件夹页签 + 大圆角浅色卡片”。
 */
export function ReportPanel({ id, title, children, className }: ReportPanelProps) {
    const isConclusion = id === "conclusion";
    const isDense = id === "evidence" || id === "routine";
    const outerSpacing = isConclusion
        ? "mt-4 md:mt-16"
        : isDense
            ? "mt-5 md:mt-10"
            : "mt-5 md:mt-16";
    const contentPadding = isConclusion
        ? "pt-0 md:pt-20 lg:pt-24"
        : id === "routine"
            ? "pt-5 md:pt-8 lg:pt-10"
            : id === "evidence"
                ? "pt-5 md:pt-10 lg:pt-12"
                : "pt-5 md:pt-20 lg:pt-24";

    return (
        <div
            className={cn("relative mx-auto w-full max-w-[1200px] px-4 sm:px-6 md:px-10", outerSpacing, className)}
        >
            <div className={cn(
                "relative rounded-[24px] border border-brand-border/45 bg-brand-dialog px-4 pb-6 md:rounded-[48px] md:px-12 md:pb-14 lg:px-12 lg:pb-16",
                // 结论页手机端去掉外层“文件夹面板”，让评分卡/结论卡直接落在画布上，避免卡片套卡片并释放左右宽度
                isConclusion && "max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none",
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
