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
    const outerSpacing = isRoutine || isEvidence ? "mt-6 md:mt-10" : "mt-6 md:mt-16";
    const contentPadding = isRoutine
        ? "pt-6 md:pt-8 lg:pt-10"
        : isEvidence
            ? "pt-6 md:pt-10 lg:pt-12"
            : "pt-6 md:pt-20 lg:pt-24";

    return (
        <div
            className={cn("relative mx-auto w-full max-w-[1200px] px-4 sm:px-6 md:px-10", outerSpacing, className)}
        >
            <div className={cn(
                // 与小程序的报告面板一致：统一使用大圆角浅色卡片，所有断点都带左上书签标题
                "relative rounded-[28px] border border-brand-border/45 bg-brand-dialog px-5 pb-7 md:rounded-[48px] md:px-12 md:pb-14 lg:px-12 lg:pb-16",
                REPORT_CARD_SHADOW_CLASS,
                contentPadding,
            )}>
                <div
                    aria-hidden="true"
                    className="absolute left-5 top-0 z-10 -translate-y-1/2 select-none md:left-10"
                >
                    <span className="relative inline-flex h-8 items-center rounded-t-[14px] bg-brand-dialog pl-4 pr-5 text-[15px] font-semibold leading-none tracking-[0.02em] text-brand-bronze-dark md:h-11 md:rounded-t-[20px] md:pl-8 md:pr-7 md:text-[21px]">
                        {title}
                        <span className="absolute left-full top-0 h-full w-3 bg-brand-dialog [clip-path:polygon(0_0,100%_100%,0_100%)] md:w-4" />
                    </span>
                </div>
                {children}
            </div>
        </div>
    );
}
