"use client";

import { useRef } from "react";
import { ChevronLeft, Sparkles } from "lucide-react";
import { SKIN_STATE_LABELS } from "@/lib/skin-state";
import { cn } from "@/lib/utils";

export type ReportTabId =
    | "conclusion"
    | "evidence"
    | "diagnosis"
    | "routine"
    | "products"
    | "advisor";

export interface ReportTabItem {
    id: ReportTabId;
    label: string;
}

interface ReportHeaderProps {
    nickname: string;
    skinStateValue?: string | null;
    dataSource: "comprehensive" | "questionnaire" | "hybrid";
    scoredDimensions?: number;
    totalDimensions?: number;
    analyzedAt?: string | null;
    tabs: ReportTabItem[];
    activeTab: ReportTabId;
    onTabChange: (tab: ReportTabId) => void;
    onBackToCertificate: () => void;
}

function formatDate(value?: string | null): string | null {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

export function ReportHeader({
    nickname,
    skinStateValue,
    dataSource,
    scoredDimensions,
    totalDimensions,
    analyzedAt,
    tabs,
    activeTab,
    onTabChange,
    onBackToCertificate,
}: ReportHeaderProps) {
    const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const skinStateLabel = skinStateValue ? SKIN_STATE_LABELS[skinStateValue] : null;
    const date = formatDate(analyzedAt);
    const sourceLabel = dataSource === "questionnaire" ? "仅问卷" : "面部影像 + 问卷";
    const coverage = scoredDimensions !== undefined && totalDimensions !== undefined
        ? `基于 ${scoredDimensions}/${totalDimensions} 个有效维度`
        : null;

    const moveTab = (direction: 1 | -1) => {
        const index = tabs.findIndex((tab) => tab.id === activeTab);
        const next = tabs[(index + direction + tabs.length) % tabs.length];
        if (!next) return;
        onTabChange(next.id);
        window.requestAnimationFrame(() => tabRefs.current[next.id]?.focus());
    };

    return (
        <>
            <div className="relative mx-auto flex w-full max-w-[1200px] flex-col items-center px-4 pt-6 sm:px-6 md:px-10 md:pt-14">
                <button
                    type="button"
                    onClick={onBackToCertificate}
                    className="mb-4 inline-flex cursor-pointer items-center gap-1.5 self-start text-[13px] font-light text-brand-ink-soft transition-colors hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/40 md:absolute md:left-10 md:top-[54px] md:mb-0"
                >
                    <ChevronLeft className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                    返回测肤证书
                </button>

                <h1 className="flex flex-wrap items-center justify-center gap-2 text-center text-[18px] font-medium leading-[1.5] tracking-[0.02em] text-brand-charcoal-light text-balance md:text-[20px]">
                    <Sparkles className="h-4 w-4 shrink-0 md:h-5 md:w-5" strokeWidth={1.5} aria-hidden="true" />
                    {nickname}的专属肌智派在线测肤报告
                    {skinStateLabel && (
                        <span className="inline-flex h-[22px] items-center rounded-full bg-brand-selected px-2.5 text-[11px] font-medium text-brand-charcoal">
                            {skinStateLabel}
                        </span>
                    )}
                </h1>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-[12px] font-light leading-[1.7] text-brand-ink-soft md:mt-6 md:gap-x-2.5">
                    <span>{sourceLabel}</span>
                    {coverage && (
                        <>
                            <span aria-hidden="true" className="text-brand-border">·</span>
                            <span>{coverage}</span>
                        </>
                    )}
                    {date && (
                        <>
                            <span aria-hidden="true" className="text-brand-border">·</span>
                            <span>测肤日期 {date}</span>
                        </>
                    )}
                </div>
            </div>

            <div className="sticky top-0 z-30 mt-5 w-full bg-brand-canvas px-4 py-2 md:mt-12 md:px-0">
                <div
                    role="tablist"
                    aria-label="报告分区"
                    className="mx-auto flex w-full max-w-[1200px] gap-1 overflow-x-auto rounded-full border border-brand-border/50 bg-card p-1.5 shadow-[0_1px_2px_rgba(23,62,85,0.04)] scrollbar-hide md:gap-0 md:px-2"
                >
                    {tabs.map((tab) => {
                        const selected = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                ref={(el) => { tabRefs.current[tab.id] = el; }}
                                id={`report-tab-${tab.id}`}
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                aria-controls={`report-panel-${tab.id}`}
                                tabIndex={selected ? 0 : -1}
                                onClick={() => onTabChange(tab.id)}
                                onKeyDown={(event) => {
                                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                                    event.preventDefault();
                                    moveTab(event.key === "ArrowRight" ? 1 : -1);
                                }}
                                className={cn(
                                    "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-full px-4 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/40 md:h-10 md:flex-1 md:px-4 md:text-[14px]",
                                    selected
                                        ? "bg-brand-selected text-brand-charcoal"
                                        : "text-brand-ink-soft hover:bg-brand-surface-warm/70 hover:text-brand-charcoal",
                                )}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                </div>
            </div>
        </>
    );
}
