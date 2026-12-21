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

/**
 * 报告内容面板：设计稿的“文件夹页签 + 大圆角浅色卡片”。
 */
export function ReportPanel({ id, title, children, className }: ReportPanelProps) {
    const isDense = id === "evidence" || id === "routine";
    const outerSpacing = isDense ? "mt-8 md:mt-10" : "mt-10 md:mt-16";
    const contentPadding = id === "routine"
        ? "pt-6 md:pt-8 lg:pt-10"
        : id === "evidence"
            ? "pt-8 md:pt-10 lg:pt-12"
            : "pt-10 md:pt-20 lg:pt-24";

    return (
        <div
            id={`report-panel-${id}`}
            role="tabpanel"
            aria-labelledby={`report-tab-${id}`}
            className={cn("relative mx-auto w-full max-w-[1200px] px-4 sm:px-6 md:px-10", outerSpacing, className)}
        >
            <div className={cn(
                "relative rounded-[34px] bg-brand-dialog px-5 pb-8 shadow-[0_18px_60px_-42px_rgba(0,38,62,0.28)] md:rounded-[48px] md:px-12 md:pb-14 lg:px-12 lg:pb-16",
                contentPadding,
            )}>
                <div className="absolute left-4 top-0 -translate-y-1/2 rounded-t-[20px] bg-brand-dialog px-6 py-3 text-[18px] font-semibold tracking-[0.02em] text-brand-primary md:left-10 md:px-9 md:py-3.5 md:text-[22px]">
                    {title}
                </div>
                {children}
            </div>
        </div>
    );
}
