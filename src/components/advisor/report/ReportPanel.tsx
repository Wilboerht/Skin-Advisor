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
    const outerSpacing = "mt-14 md:mt-20";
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
                "relative rounded-tr-[28px] rounded-br-[28px] rounded-bl-[28px] rounded-tl-none border border-brand-border/45 bg-brand-dialog px-5 pb-7 md:rounded-tr-[48px] md:rounded-br-[48px] md:rounded-bl-[48px] md:rounded-tl-none md:px-12 md:pb-14 lg:px-12 lg:pb-16",
                REPORT_CARD_SHADOW_CLASS,
                contentPadding,
            )}>
                <div
                    aria-hidden="true"
                    className="absolute bottom-full -left-px z-10 translate-y-px select-none"
                >
                    <span className="inline-flex h-12 items-center justify-center rounded-t-[16px] rounded-b-none border border-b-0 border-brand-border/45 bg-brand-dialog px-5 text-[15px] font-semibold leading-none tracking-[0.02em] text-brand-bronze-dark shadow-[0_-1px_2px_rgba(23,62,85,0.04),0_-10px_24px_-22px_rgba(23,62,85,0.2)] md:h-16 md:rounded-t-[22px] md:rounded-b-none md:px-8 md:text-[22px]">
                        {title}
                    </span>
                </div>
                {children}
            </div>
        </div>
    );
}
