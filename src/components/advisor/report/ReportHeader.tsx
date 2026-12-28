"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, Sparkles } from "lucide-react";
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
    /** 手机端短标签：全部分区尽量一行等分展示，避免横向截断 */
    shortLabel?: string;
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
    const listRef = useRef<HTMLDivElement | null>(null);
    const stickyRef = useRef<HTMLDivElement | null>(null);
    const hasCenteredRef = useRef(false);
    // 吸顶后切换为更紧凑的悬浮状态：减少占屏并加轻微层次，避免滚动内容与页签混在一起
    const [isStuck, setIsStuck] = useState(false);
    // 横向溢出时的左右渐变遮罩：让用户知道两侧还有可滑动内容
    const [scrollFade, setScrollFade] = useState({ left: false, right: false });
    const skinStateLabel = skinStateValue ? SKIN_STATE_LABELS[skinStateValue] : null;
    const date = formatDate(analyzedAt);
    const sourceLabel = dataSource === "questionnaire" ? "仅问卷" : "面部影像 + 问卷";
    const coverage = scoredDimensions !== undefined && totalDimensions !== undefined
        ? `${scoredDimensions}/${totalDimensions} 个有效维度`
        : null;

    const updateScrollFade = useCallback(() => {
        const list = listRef.current;
        if (!list) return;
        const maxScroll = list.scrollWidth - list.clientWidth;
        const left = list.scrollLeft > 1;
        const right = maxScroll > 1 && list.scrollLeft < maxScroll - 1;
        setScrollFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    }, []);

    // 动态渐变遮罩：仅对仍有可滚动内容的一侧淡出，且不影响外层胶囊边框
    const fadeStops = [
        scrollFade.left ? "transparent 0px" : "black 0px",
        scrollFade.left ? "black 32px" : null,
        scrollFade.right ? "black calc(100% - 32px)" : null,
        scrollFade.right ? "transparent 100%" : "black 100%",
    ].filter(Boolean).join(", ");
    const fadeMask = scrollFade.left || scrollFade.right
        ? `linear-gradient(to right, ${fadeStops})`
        : undefined;
    // 手机端 3～6 个页签用短标签等分铺满，避免最后一个页签被横向滚动遮罩截断；更多页签再启用横向滚动
    const fitTabs = tabs.length <= 6;

    // 监听尺寸/字体变化，及时更新遮罩显隐（窗口旋转、标签增减、字体加载完成）
    useEffect(() => {
        const list = listRef.current;
        if (!list) return;
        updateScrollFade();
        const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateScrollFade) : null;
        observer?.observe(list);
        window.addEventListener("resize", updateScrollFade);
        document.fonts?.ready.then(updateScrollFade).catch(() => {});
        return () => {
            observer?.disconnect();
            window.removeEventListener("resize", updateScrollFade);
        };
    }, [tabs, updateScrollFade]);

    // 检测页签栏是否已吸附在滚动容器顶部（含滚动容器的顶栏 padding 偏移）
    useEffect(() => {
        const stickyEl = stickyRef.current;
        if (!stickyEl) return;
        let scrollParent: HTMLElement | null = stickyEl.parentElement;
        while (scrollParent) {
            const overflowY = window.getComputedStyle(scrollParent).overflowY;
            if (/(auto|scroll)/.test(overflowY)) break;
            scrollParent = scrollParent.parentElement;
        }
        let frame = 0;
        const measure = () => {
            frame = 0;
            const stickTop = scrollParent
                ? scrollParent.getBoundingClientRect().top + (parseFloat(window.getComputedStyle(scrollParent).paddingTop) || 0)
                : 0;
            setIsStuck(stickyEl.getBoundingClientRect().top <= stickTop + 0.5);
        };
        const schedule = () => {
            if (frame) return;
            frame = window.requestAnimationFrame(measure);
        };
        measure();
        if (scrollParent) {
            scrollParent.addEventListener("scroll", schedule, { passive: true });
        } else {
            window.addEventListener("scroll", schedule, { passive: true });
        }
        window.addEventListener("resize", schedule);
        return () => {
            if (frame) window.cancelAnimationFrame(frame);
            if (scrollParent) {
                scrollParent.removeEventListener("scroll", schedule);
            } else {
                window.removeEventListener("scroll", schedule);
            }
            window.removeEventListener("resize", schedule);
        };
    }, []);

    // 切换标签时把当前项滚动到可见区域中间：首次即时定位，之后平滑滚动（尊重减少动态效果）
    useEffect(() => {
        const el = tabRefs.current[activeTab];
        const list = listRef.current;
        if (!el || !list) return;
        const listRect = list.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const elLeft = elRect.left - listRect.left + list.scrollLeft;
        const targetLeft = Math.max(0, elLeft - (list.clientWidth - elRect.width) / 2);
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        const isFirstCenter = !hasCenteredRef.current;
        list.scrollTo({
            left: targetLeft,
            behavior: isFirstCenter || reduceMotion ? "auto" : "smooth",
        });
        hasCenteredRef.current = true;
        window.requestAnimationFrame(updateScrollFade);
    }, [activeTab, tabs, updateScrollFade]);

    const moveTab = (direction: 1 | -1) => {
        const index = tabs.findIndex((tab) => tab.id === activeTab);
        const next = tabs[(index + direction + tabs.length) % tabs.length];
        if (!next) return;
        onTabChange(next.id);
        window.requestAnimationFrame(() => tabRefs.current[next.id]?.focus());
    };

    return (
        <>
            <div className="relative mx-auto flex w-full max-w-[1200px] flex-col items-center px-4 pt-4 sm:px-6 md:px-10 md:pt-14">
                <div className="flex w-full items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={onBackToCertificate}
                        className="-ml-1 inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-1 text-sm font-normal text-brand-ink-soft transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:absolute md:left-10 md:top-[54px]"
                    >
                        <ChevronLeft className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                        返回测肤证书
                    </button>
                    {date && (
                        <time
                            dateTime={analyzedAt ?? undefined}
                            aria-label={`测肤日期 ${date}`}
                            className="inline-flex shrink-0 items-center gap-1 text-[12px] font-light leading-none tabular-nums tracking-[0.02em] text-brand-ink-soft md:hidden"
                        >
                            <CalendarDays className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
                            {date}
                        </time>
                    )}
                </div>

                <div className="mt-0 hidden w-full flex-col items-center md:mt-0 md:flex">
                    <h1 className="flex flex-wrap items-center justify-center text-center text-[18px] font-medium leading-[1.5] tracking-[0.02em] text-brand-charcoal-light md:text-[20px]">
                        <span className="inline-flex items-center gap-1.5">
                            <Sparkles className="h-4 w-4 shrink-0 md:h-5 md:w-5" strokeWidth={1.5} aria-hidden="true" />
                            {nickname}的专属
                        </span>
                        <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
                            肌智派在线测肤报告
                            {skinStateLabel && (
                                <span className="inline-flex h-[22px] items-center rounded-full bg-brand-selected px-2.5 text-[11px] font-medium leading-none text-brand-charcoal">
                                    {skinStateLabel}
                                </span>
                            )}
                        </span>
                    </h1>

                    <div className="mt-2 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-[12px] font-light leading-[1.6] text-brand-ink-soft md:mt-6 md:gap-x-2.5 md:gap-y-1.5 md:leading-[1.7]">
                        <span className="whitespace-nowrap">{sourceLabel}</span>
                        {coverage && (
                            <>
                                <span aria-hidden="true" className="text-brand-border">·</span>
                                <span className="whitespace-nowrap">{coverage}</span>
                            </>
                        )}
                        {date && (
                            <>
                                <span aria-hidden="true" className="hidden text-brand-border md:inline">·</span>
                                <span className="hidden whitespace-nowrap md:inline">测肤日期 {date}</span>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* pageLayer 的 padding-top 已包含顶栏高度 + 安全区；滚动容器内的 sticky 偏移以 padding 内侧为基准，top-0 即正好贴在固定顶栏下缘（若再叠加顶栏高度会下移一整条顶栏） */}
            <div
                ref={stickyRef}
                className={cn(
                    "sticky top-0 z-30 mt-2 w-full py-2 transition-[padding,background-color,box-shadow] duration-200 motion-reduce:transition-none md:mt-12",
                    isStuck
                        ? "bg-brand-canvas/92 py-1.5 shadow-[0_10px_22px_-20px_rgba(23,62,85,0.5)] backdrop-blur-md"
                        : "bg-brand-canvas",
                )}
            >
                <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 md:px-10">
                    <div
                        className={cn(
                            "w-full rounded-full border border-brand-border/50 bg-card transition-[padding,box-shadow] duration-200 motion-reduce:transition-none md:px-2",
                            isStuck
                                ? "p-1 shadow-[0_2px_8px_-4px_rgba(23,62,85,0.16)]"
                                : "p-1.5 shadow-[0_1px_2px_rgba(23,62,85,0.04)]",
                        )}
                    >
                        <div
                            ref={listRef}
                            role="tablist"
                            aria-label="报告分区"
                            onScroll={updateScrollFade}
                            style={{
                                ...(fitTabs
                                    ? { gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }
                                    : {}),
                                ...(!fitTabs && fadeMask
                                    ? { maskImage: fadeMask, WebkitMaskImage: fadeMask }
                                    : {}),
                            }}
                            className={cn(
                                "w-full gap-1",
                                fitTabs
                                    ? "grid md:flex md:gap-0"
                                    : "flex overflow-x-auto overscroll-x-contain scrollbar-hide md:gap-0",
                            )}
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
                                        aria-label={tab.label}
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
                                            "inline-flex cursor-pointer items-center justify-center whitespace-nowrap rounded-full font-medium transition-[color,background-color,height] duration-200 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/40 md:flex-1 md:px-4 md:text-[14px]",
                                            isStuck ? "h-10 md:h-9" : "h-11 md:h-10",
                                            fitTabs
                                                ? "min-w-0 px-1.5 text-[12.5px] sm:text-[13px]"
                                                : "shrink-0 px-4 text-[13px]",
                                            selected
                                                ? "bg-brand-selected text-brand-charcoal shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_1px_2px_rgba(23,62,85,0.08)]"
                                                : "text-brand-ink-soft hover:bg-brand-surface-warm/70 hover:text-brand-charcoal",
                                        )}
                                    >
                                        <span className="md:hidden">{tab.shortLabel ?? tab.label}</span>
                                        <span className="hidden md:inline">{tab.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </>
    );
}
