"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, ImageOff, ListChecks, Sparkles, Target } from "lucide-react";
import { LoadingImage } from "@/components/ui/LoadingImage";
import type { ComprehensiveResult } from "@/lib/analysis-result";
import type { ConsultantIssue } from "@/lib/advisor-utils";
import { SEVERITY_BADGE_STYLES } from "@/lib/severity-badge";
import { cn } from "@/lib/utils";
import type { ProductCardData } from "./ProductCard";
import { ProductDrawer } from "@/components/website/ProductDrawer";
import { toDrawerProduct } from "./product-drawer-adapter";
import { REPORT_CARD_SHADOW_CLASS } from "./report/ReportPanel";

interface ReportSummaryProps {
    result: ComprehensiveResult;
    sessionId?: string;
    onProductClick?: (productId: string) => void;
    /** 切换到「产品推荐」标签页查看全部产品 */
    onViewAllProducts?: () => void;
}

function SummaryProductThumb({ product, onOpen }: { product: ProductCardData; onOpen: () => void }) {
    const [imageError, setImageError] = useState(false);
    return (
        <button
            type="button"
            onClick={onOpen}
            title={product.name}
            aria-label={`查看${product.name}详情`}
            className="group relative aspect-square w-full cursor-pointer overflow-hidden rounded-[12px] bg-brand-surface-warm/60 ring-1 ring-brand-border/50 transition-[transform,opacity] duration-200 hover:opacity-90 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/30"
        >
            {imageError ? (
                <span className="flex h-full w-full items-center justify-center text-brand-ink-soft/50">
                    <ImageOff className="h-5 w-5" aria-hidden="true" />
                </span>
            ) : (
                <LoadingImage
                    src={product.image}
                    alt=""
                    fill
                    sizes="(max-width: 768px) 30vw, 160px"
                    unoptimized={product.image.startsWith("/") || product.image.startsWith("https://")}
                    className="object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                    spinnerSize="sm"
                    onError={() => setImageError(true)}
                />
            )}
        </button>
    );
}

const SEVERITY_LABELS: Record<ConsultantIssue["severity"], string> = {
    mild: "轻微",
    moderate: "中度",
    severe: "重点",
};

function ExpandableText({
    text,
    className,
    collapsedClassName,
}: {
    text: string;
    className: string;
    collapsedClassName: string;
}) {
    const [expanded, setExpanded] = useState(false);
    const [overflowing, setOverflowing] = useState(false);
    const textRef = useRef<HTMLParagraphElement>(null);

    // 按实际是否溢出决定是否显示「展开全文」，避免短文也出现无效按钮
    useEffect(() => {
        const el = textRef.current;
        if (!el) return;
        const measure = () => {
            if (!el.dataset.expanded) {
                setOverflowing(el.scrollHeight > el.clientHeight + 1);
            }
        };
        const frame = window.requestAnimationFrame(measure);
        const observer =
            typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
                window.requestAnimationFrame(measure);
            }) : null;
        observer?.observe(el);
        return () => {
            window.cancelAnimationFrame(frame);
            observer?.disconnect();
        };
    }, [text, expanded, collapsedClassName]);

    return (
        <div>
            <p
                ref={textRef}
                data-expanded={expanded ? "true" : undefined}
                className={`${className} ${!expanded ? collapsedClassName : ""}`}
            >
                {text}
            </p>
            {overflowing && (
                <button
                    type="button"
                    onClick={() => setExpanded((value) => !value)}
                    aria-expanded={expanded}
                    className="mt-1 inline-flex min-h-11 cursor-pointer items-center gap-0.5 text-[12.5px] font-medium text-brand-bronze-dark transition-colors hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                    {expanded ? "收起" : "展开全文"}
                    <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-200 motion-reduce:transition-none ${
                            expanded ? "rotate-180" : ""
                        }`}
                        strokeWidth={1.8}
                        aria-hidden="true"
                    />
                </button>
            )}
        </div>
    );
}

function firstSentence(text?: string): string {
    if (!text) return "";
    const trimmed = text.trim();
    const match = trimmed.match(/^[^。！？!?]{4,120}[。！？!?]?/);
    return (match?.[0] ?? trimmed).slice(0, 150);
}

/** 报告结论三卡：整体底子 / 最需关注 / 接下来先做（设计稿 9） */
export function ReportSummary({ result, sessionId, onProductClick, onViewAllProducts }: ReportSummaryProps) {
    const report = result.consultantReport;
    const severityRank: Record<ConsultantIssue["severity"], number> = {
        severe: 3,
        moderate: 2,
        mild: 1,
    };
    const topIssue = [...(report?.issues ?? [])].sort(
        (a, b) => severityRank[b.severity] - severityRank[a.severity]
    )[0];
    const overview = report?.overview || result.analysis.summary || "本次报告已生成，请查看下方详细分析。";
    const nextStep = (topIssue?.skincarePlan ? firstSentence(topIssue.skincarePlan) : "")
        || "先按下方每日方案完成基础清洁、保湿与防晒，4 周后复测对比。";

    const [selectedProduct, setSelectedProduct] = useState<ProductCardData | null>(null);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const drawerProduct = useMemo(
        () => (selectedProduct ? toDrawerProduct(selectedProduct) : null),
        [selectedProduct],
    );

    // 从建议文案里匹配成分/品类/功效相关的产品，只展示命中相关的产品（最多 3 个，不拿无关产品凑数）
    const nextStepProducts = useMemo<ProductCardData[]>(() => {
        const candidates = (result.products ?? []).filter(
            (product) => typeof product.image === "string" && product.image.trim().length > 0,
        ) as ProductCardData[];
        if (candidates.length === 0) return [];
        const planText = `${nextStep} ${topIssue?.skincarePlan ?? ""}`;
        const compactText = planText.replace(/\s+/g, "");
        const scoreOf = (product: ProductCardData): number => {
            let score = 0;
            for (const raw of product.keyIngredients ?? []) {
                const compact = raw.replace(/\s+/g, "");
                if (compact.length >= 2 && compactText.includes(compact)) {
                    score += 3;
                    continue;
                }
                const tokens = raw
                    .split(/[\s/、,，;；()（）]+/)
                    .map((token) => token.replace(/\s+/g, ""))
                    .filter((token) => token.length >= 2);
                if (tokens.some((token) => compactText.includes(token))) score += 2;
            }
            if (product.category && planText.includes(product.category)) score += 1;
            for (const benefit of product.benefits ?? []) {
                const compact = benefit.replace(/\s+/g, "");
                if (compact.length >= 2 && compactText.includes(compact)) score += 1;
            }
            return score;
        };
        return candidates
            .map((product, index) => ({ product, index, score: scoreOf(product) }))
            .filter(({ score }) => score > 0)
            .sort((a, b) => b.score - a.score || a.index - b.index)
            .slice(0, 3)
            .map(({ product }) => product);
    }, [result.products, nextStep, topIssue?.skincarePlan]);

    const totalProducts = result.products?.length ?? 0;
    const hasMoreProducts = totalProducts > nextStepProducts.length;

    const trackEvent = (event: "product_detail_open" | "purchase_click", data: Record<string, unknown>) => {
        if (!sessionId) return;
        fetch("/api/advisor/analytics/track", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId, event, data }),
        }).catch(() => { /* analytics must not block UI */ });
    };

    const openProduct = (product: ProductCardData) => {
        onProductClick?.(product.id);
        trackEvent("product_detail_open", { productId: product.id, productName: product.name });
        setSelectedProduct(product);
        setIsDrawerOpen(true);
    };

    return (
        <section aria-label="报告结论摘要">
            {/* 手机阅读顺序：最需关注 → 接下来先做 → 整体底子；桌面三列仍保持「整体底子 / 最需关注 / 接下来先做」 */}
            <div className="flex flex-col gap-2.5 md:grid md:grid-cols-[1.08fr_1fr_0.92fr] md:gap-3">
                <div className={cn("order-3 flex flex-col rounded-[20px] border border-brand-border/50 bg-card p-4 md:order-1 md:min-h-[260px] md:rounded-[24px] md:bg-card/45 md:p-8", REPORT_CARD_SHADOW_CLASS)}>
                    <p className="flex items-center gap-1.5 text-[15px] font-semibold leading-[1.45] tracking-[0.01em] text-brand-primary md:gap-2.5 md:text-[18px]">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-brand-azure md:h-8 md:w-8 md:rounded-[10px] md:bg-brand-surface-warm/75">
                            <Sparkles className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        整体底子
                    </p>
                    <div className="mt-3 md:mt-4">
                        <ExpandableText
                            text={overview}
                            className="text-[13.5px] leading-[1.8] text-brand-charcoal md:text-[14px]"
                            collapsedClassName="line-clamp-7"
                        />
                    </div>
                </div>

                <div className={cn("order-1 flex flex-col rounded-[20px] border border-brand-warning/30 bg-[linear-gradient(155deg,#FFFDF8_0%,#FBF1E2_100%)] p-4 md:order-2 md:min-h-[260px] md:rounded-[24px] md:border-brand-warning/25 md:bg-brand-surface-warm/65 md:p-8", REPORT_CARD_SHADOW_CLASS)}>
                    <p className="flex items-center gap-1.5 text-[15px] font-semibold leading-[1.45] tracking-[0.01em] text-brand-primary md:gap-2.5 md:text-[18px]">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-brand-warning md:h-8 md:w-8 md:rounded-[10px] md:bg-brand-surface-warm/75">
                            <Target className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        最需关注
                    </p>
                    {topIssue ? (
                        <>
                            <p className="mt-3 flex flex-wrap items-center gap-2 text-[14px] font-medium leading-[1.6] text-brand-charcoal md:mt-4 md:text-[14px]">
                                {topIssue.title}
                                <span
                                    className={cn(
                                        "rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none",
                                        SEVERITY_BADGE_STYLES[topIssue.severity] ?? SEVERITY_BADGE_STYLES.mild,
                                    )}
                                >
                                    {SEVERITY_LABELS[topIssue.severity]}
                                </span>
                            </p>
                            <div className="mt-2 md:mt-2.5">
                                <ExpandableText
                                    text={firstSentence(topIssue.observation)}
                                    className="text-[13.5px] leading-[1.8] text-brand-charcoal-light"
                                    collapsedClassName="line-clamp-5"
                                />
                            </div>
                        </>
                    ) : (
                        <p className="mt-3 text-[13.5px] leading-[1.8] text-brand-ink-soft md:mt-4">
                            本次未发现需要重点关注的问题，保持基础护理即可。
                        </p>
                    )}
                </div>

                <div className={cn("order-2 flex flex-col rounded-[20px] border border-brand-border/50 bg-card p-4 md:order-3 md:min-h-[260px] md:rounded-[24px] md:bg-brand-surface-warm/50 md:p-8", REPORT_CARD_SHADOW_CLASS)}>
                    <p className="flex items-center gap-1.5 text-[15px] font-semibold leading-[1.45] tracking-[0.01em] text-brand-primary md:gap-2.5 md:text-[18px]">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-brand-bronze-dark md:h-8 md:w-8 md:rounded-[10px] md:bg-brand-surface-warm/75">
                            <ListChecks className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        接下来先做
                    </p>
                    <div className="mt-3 md:mt-4">
                        <ExpandableText
                            text={nextStep}
                            className="text-[13.5px] leading-[1.8] text-brand-charcoal md:text-[14px]"
                            collapsedClassName="line-clamp-7"
                        />
                    </div>
                    {nextStepProducts.length > 0 && (
                        <div className="mt-3.5 grid grid-cols-3 gap-2 md:mt-5 md:gap-2.5">
                            {nextStepProducts.map((product) => (
                                <SummaryProductThumb
                                    key={product.id}
                                    product={product}
                                    onOpen={() => openProduct(product)}
                                />
                            ))}
                        </div>
                    )}
                    {onViewAllProducts && (nextStepProducts.length > 0 ? hasMoreProducts : totalProducts > 0) && (
                        <button
                            type="button"
                            onClick={onViewAllProducts}
                            className="mt-2 inline-flex min-h-11 w-fit cursor-pointer items-center gap-0.5 self-end rounded-sm px-1 text-[12.5px] font-medium text-brand-bronze-dark transition-colors hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                        >
                            {nextStepProducts.length > 0
                                ? `查看全部 ${totalProducts} 款产品`
                                : `查看为你推荐的 ${totalProducts} 款产品`}
                            <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                        </button>
                    )}
                </div>
            </div>
            <ProductDrawer
                isOpen={isDrawerOpen}
                onClose={() => setIsDrawerOpen(false)}
                product={drawerProduct}
                onPurchaseClick={(link) => trackEvent("purchase_click", {
                    productId: selectedProduct?.id,
                    productName: selectedProduct?.name,
                    platform: link.platform,
                    platformKey: link.id,
                    url: link.url,
                })}
            />
        </section>
    );
}
