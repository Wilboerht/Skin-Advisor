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
        <div className="w-full">
            <div className="relative mx-auto flex w-full max-w-[1280px] flex-col items-center px-6 pt-8 md:px-10 md:pt-14">
                <button
                    type="button"
                    onClick={onBackToCertificate}
                    className="mb-5 inline-flex cursor-pointer items-center gap-1.5 self-start text-[13px] font-light text-brand-ink-soft transition-colors hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/40 md:absolute md:left-10 md:top-[54px] md:mb-0"
                >
                    <ChevronLeft className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                    返回测肤证书
                </button>

                <h1 className="flex flex-wrap items-center justify-center gap-2 text-center text-[18px] font-medium tracking-[0.02em] text-brand-charcoal-light md:text-[20px]">
                    <Sparkles className="h-4 w-4 md:h-5 md:w-5" strokeWidth={1.5} aria-hidden="true" />
                    {nickname} 的专属肌智派在线测肤报告
                    {skinStateLabel && (
                        <span className="inline-flex h-[22px] items-center rounded-full border border-brand-charcoal/15 px-2 text-[11px] font-bold text-brand-charcoal-light">
                            {skinStateLabel}
                        </span>
                    )}
                </h1>

                <div className="mt-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12px] font-light text-brand-ink-soft md:mt-6 md:gap-x-8">
                    {skinStateLabel && <span>拍摄状态：{skinStateLabel}</span>}
                    <span>{sourceLabel}</span>
                    <span className="inline-flex h-7 items-center rounded-full bg-card px-4 text-[12px] font-medium text-brand-primary shadow-[0_2px_8px_rgba(23,62,85,0.04)]">
                        完整报告
                    </span>
                    {coverage && <span>{coverage}</span>}
                    {date && <span>测肤日期 {date}</span>}
                </div>
            </div>

            <div className="sticky top-[calc(var(--result-topbar-h,76px)+env(safe-area-inset-top,0px))] z-30 mt-6 w-full bg-brand-canvas/92 px-4 py-2 backdrop-blur-sm md:mt-12 md:px-0">
                <div
                    role="tablist"
                    aria-label="报告分区"
                    className="mx-auto flex w-full max-w-[1200px] gap-1 overflow-x-auto rounded-full bg-card p-1.5 shadow-[0_10px_30px_-28px_rgba(0,38,62,0.4)] scrollbar-hide md:gap-0 md:px-2"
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
                                    "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-full px-5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/40 md:h-10 md:flex-1 md:px-4 md:text-[14px]",
                                    selected
                                        ? "bg-brand-bronze-dark text-white shadow-[0_2px_8px_rgba(23,62,85,0.08)]"
                                        : "text-brand-primary/85 hover:bg-brand-charcoal/[0.04] hover:text-brand-primary",
                                )}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
