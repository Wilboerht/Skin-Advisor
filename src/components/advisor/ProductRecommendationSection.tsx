"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { m } from "framer-motion";
import { ProductCard, ProductCardData } from "./ProductCard";
import { ProductDrawer, type ProductData } from "@/components/website/ProductDrawer";
import { normalizeProductPurchaseLinks } from "@/lib/product-links";
import { cn } from "@/lib/utils";
import { DIMENSION_LABELS } from "@/lib/advisor-labels";

/** 产品介绍兜底：后台未维护介绍时，用类目/功效/核心成分拼出客观的产品简介 */
function buildProductIntro(product: ProductCardData): string {
    const provided = product.description?.trim();
    if (provided) return provided;
    const category = product.category?.trim() || "护肤";
    const parts = [`${product.name}是一款${category}类护肤产品`];
    if (product.benefits?.length) parts.push(`主打${product.benefits.join("、")}`);
    if (product.keyIngredients?.length) parts.push(`核心成分包含${product.keyIngredients.join("、")}`);
    return `${parts.join("，")}。`;
}

/** 报告推荐产品 → 礼品详情抽屉数据结构（复用主站产品详情抽屉） */
function toDrawerProduct(product: ProductCardData): ProductData {
    const imageUrls = [product.image, ...(product.images ?? [])].filter(
        (url, index, arr): url is string =>
            typeof url === "string" && url.trim().length > 0 && arr.indexOf(url) === index,
    );
    const purchaseLinks = normalizeProductPurchaseLinks(product.purchaseLinks, product.affiliateLinks).flatMap(
        (link) => (link.url ? [{ id: link.platformKey, platform: link.platform, url: link.url }] : []),
    );
    return {
        id: product.id,
        name: product.name,
        nameEn: "",
        slug: product.id,
        description: buildProductIntro(product),
        price: product.price,
        capacity: product.capacity ?? undefined,
        origin: product.origin ?? "",
        purchaseLinks,
        images: imageUrls.map((url) => ({ url, alt: product.name })),
        category: { name: product.category || "护肤" },
        ingredients: product.ingredients ?? (product.keyIngredients?.length ? product.keyIngredients.join("、") : undefined),
        usage: product.howToUse ?? undefined,
        benefits: product.benefits ?? [],
        reason: product.reason,
        dimensionLink: product.dimensionLink ?? null,
    };
}

interface ProductRecommendationSectionProps {
    products: ProductCardData[];
    isLoading?: boolean;
    faceAnalysis?: {
        dimensions?: Record<string, { score: number }>;
    } | null;
    onProductClick?: (productId: string) => void;
    className?: string;
    centered?: boolean;
    /** scroll: 横向滑动（旧版）；grid: 报告 Tab 的三列网格 */
    layout?: "scroll" | "grid";
    /** 报告会话 ID：用于 product_detail_open / purchase_click 漏斗埋点 */
    sessionId?: string;
}

export function ProductRecommendationSection({
    products,
    isLoading = false,
    faceAnalysis,
    onProductClick,
    className,
    centered = false,
    layout = "scroll",
    sessionId,
}: ProductRecommendationSectionProps) {
    const [selectedProduct, setSelectedProduct] = useState<ProductCardData | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const scrollRef = useRef<HTMLDivElement>(null);
    const hasCentered = useRef(false);
    const prevProductsRef = useRef<ProductCardData[]>([]);

    const trackEvent = (event: "product_detail_open" | "purchase_click", data: Record<string, unknown>) => {
        if (!sessionId) return;
        fetch("/api/advisor/analytics/track", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId, event, data }),
        }).catch(() => { /* analytics must not block UI */ });
    };

    // 当产品列表变化时重置居中状态
    useEffect(() => {
        const prevIds = prevProductsRef.current.map(p => p.id).join(',');
        const currIds = products.map(p => p.id).join(',');
        if (prevIds !== currIds) {
            hasCentered.current = false;
            prevProductsRef.current = products;
        }
    }, [products]);

    // 同步派生，避免首帧先渲染空态再挂载卡片导致闪动与重复入场动画
    const drawerProduct = useMemo(
        () => (selectedProduct ? toDrawerProduct(selectedProduct) : null),
        [selectedProduct],
    );

    const processedProducts = useMemo<ProductCardData[]>(() => {
        if (!products || products.length === 0) return [];
        return products.map(product => {
            let dimensionLink: ProductCardData['dimensionLink'] = null;
            if (faceAnalysis?.dimensions) {
                const categoryToDimension: Record<string, string> = {
                    // 与后台 admin CATEGORY_OPTIONS 对齐，并兼容历史数据中的「精华」类目
                    '精华露': 'radiance',
                    '精华': 'radiance',
                    '面霜': 'waterOil',
                    '洁面': 'waterOil',
                    '护理油': 'waterOil',
                    '面膜': 'sensitivity',
                    '防晒': 'uvDamage',
                    '磨砂膏': 'waterOil',
                    // 身体乳、护手霜 非面部护理品，无需关联面部分析维度
                };
                const dimKey = categoryToDimension[product.category];
                if (dimKey && faceAnalysis.dimensions[dimKey]) {
                    dimensionLink = {
                        dimension: DIMENSION_LABELS[dimKey] || dimKey,
                        score: faceAnalysis.dimensions[dimKey].score
                    };
                }
            }
            return {
                ...product,
                dimensionLink
            } as ProductCardData;
        });
    }, [products, faceAnalysis]);

    // 初始化滚动位置：让前3个推荐卡片居中显示
    useEffect(() => {
        if (!scrollRef.current || processedProducts.length === 0 || hasCentered.current) return;

        const container = scrollRef.current;
        const cards = Array.from(container.children) as HTMLElement[];
        if (cards.length < 3) {
            hasCentered.current = true;
            return;
        }

        const containerWidth = container.clientWidth;
        const card1 = cards[0];
        const card3 = cards[2];

        if (card1 && card3) {
            const scrollLeft = card1.offsetLeft;
            const contentRight = card3.offsetLeft + card3.offsetWidth;
            const contentWidth = contentRight - scrollLeft;
            const targetScroll = scrollLeft - (containerWidth - contentWidth) / 2;

            container.scrollTo({ left: Math.max(0, targetScroll), behavior: 'instant' });
            hasCentered.current = true;
        }
    }, [processedProducts]);

    if (layout === "grid") {
        return (
            <section
                id="product-recommendation"
                aria-labelledby="product-recommendation-title"
                className={cn("relative w-full", className)}
            >
                <div className="mx-auto w-full max-w-[1040px]">
                <div className="mb-4 flex items-end justify-between gap-3 md:mb-5">
                    <div className="min-w-0">
                        <h3
                            id="product-recommendation-title"
                            className="text-[18px] font-medium leading-[1.45] tracking-[0.02em] text-brand-primary md:text-[20px]"
                        >
                            为你甄选的护理组合
                        </h3>
                        <p className="mt-1.5 text-[12px] font-light leading-[1.7] text-brand-ink-soft">方案中的每一步护理，都为你对应好了具体选择</p>
                    </div>
                    {!isLoading && processedProducts.length > 0 && (
                        <span className="shrink-0 pb-0.5 text-[12px] font-light tabular-nums text-brand-ink-soft/80">
                            共 {processedProducts.length} 款
                        </span>
                    )}
                </div>

                {isLoading ? (
                    <div className="grid gap-3 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-6 lg:grid-cols-3 lg:gap-x-6 lg:gap-y-8">
                        {[0, 1, 2].map((i) => (
                            <div key={i} className="flex flex-col rounded-[24px] border border-brand-border/70 bg-brand-surface-warm/65 p-4 md:p-5">
                                <div className="aspect-[4/3] w-full animate-pulse rounded-[18px] bg-card/70 md:rounded-[20px]" />
                                <div className="mt-4 space-y-2">
                                    <div className="h-5 w-2/3 animate-pulse rounded bg-brand-charcoal/[0.06]" />
                                    <div className="h-3 w-1/2 animate-pulse rounded bg-brand-charcoal/[0.05]" />
                                    <div className="h-3 w-full animate-pulse rounded bg-brand-charcoal/[0.04]" />
                                    <div className="h-3 w-4/5 animate-pulse rounded bg-brand-charcoal/[0.04]" />
                                    <div className="flex items-center justify-between gap-2 pt-2">
                                        <div className="h-5 w-14 animate-pulse rounded bg-brand-charcoal/[0.06]" />
                                        <div className="h-10 w-24 animate-pulse rounded-full bg-brand-charcoal/[0.05]" />
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : processedProducts.length === 0 ? (
                    <div className="rounded-[24px] bg-brand-surface-warm/65 px-5 py-7 text-center text-[13px] leading-[1.85] text-brand-ink-soft">
                        本次暂未匹配到合适的产品，可先咨询专属顾问。
                    </div>
                ) : (
                    <div className="grid gap-3 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-6 lg:grid-cols-3 lg:gap-x-6 lg:gap-y-8">
                        {processedProducts.map((product, index) => (
                            <ProductCard
                                key={product.id}
                                product={product}
                                index={index}
                                onProductClick={onProductClick}
                                onViewDetail={(selected) => {
                                    trackEvent("product_detail_open", { productId: selected.id, productName: selected.name });
                                    setSelectedProduct(selected);
                                    setIsModalOpen(true);
                                }}
                                variant="report"
                            />
                        ))}
                    </div>
                )}

                <ProductDrawer
                    isOpen={isModalOpen}
                    onClose={() => setIsModalOpen(false)}
                    product={drawerProduct}
                    imageFit="contain"
                    onPurchaseClick={(link) => trackEvent("purchase_click", {
                        productId: selectedProduct?.id,
                        productName: selectedProduct?.name,
                        platform: link.platform,
                        platformKey: link.id,
                        url: link.url,
                    })}
                />
                </div>
            </section>
        );
    }

    if (!isLoading && products.length === 0) {
        return (
            <div className="py-12 text-center">
                <h4 className="text-base font-medium text-brand-charcoal mb-2">护理组合筹备中</h4>
                <p className="text-sm text-brand-ink-soft">正在为这个派系甄选产品，也可以先咨询专属顾问</p>
                <a
                    href="#advisor-service"
                    className="mt-4 inline-flex h-9 items-center justify-center rounded-full border border-brand-charcoal-light/25 bg-card px-5 text-[12px] font-medium text-brand-charcoal-light transition-colors hover:border-brand-charcoal-light/45 hover:bg-brand-charcoal-light/[0.06]"
                >
                    查看顾问服务
                </a>
            </div>
        );
    }

    return (
        <section id="product-recommendation" className={cn("relative w-full scroll-mt-32", className)}>
            {/* 标题：上方留白对齐"趋势对比→专业版报告"的视觉间距（卡片内边距 + 模块 gap 的同等量级） */}
            <m.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                className="text-center pt-6 lg:pt-10 mb-6"
            >
                <h2 className="text-lg lg:text-2xl font-bold text-brand-charcoal tracking-wide">
                    为您甄选的护理组合
                </h2>
                <p className="text-xs lg:text-sm text-brand-ink-soft mt-2">
                    方案中每一步护理，这里是为你对应好的具体选择
                </p>
            </m.div>

            {/* 产品展示区域 */}
            <div className="relative">
                {/* 滚动容器 */}
                {isLoading ? (
                    <div className={cn(
                        "flex gap-3",
                        centered
                            ? "flex-col lg:flex-row lg:justify-center"
                            : "px-[2%] sm:px-[4%] md:px-[6%]"
                    )}>
                        {[0, 1, 2].map(i => (
                            <div key={i} className={cn(
                                centered
                                    ? "w-full lg:flex-1 lg:min-w-[220px] lg:max-w-[290px]"
                                    : "flex-shrink-0 w-[85vw] sm:w-[45vw] md:w-[32vw] lg:w-[28vw]"
                            )}>
                                {/* 骨架屏：米白背景上 white/10 几乎不可见，用深色低透明度保证可见性 */}
                                <div className="bg-brand-charcoal/[0.06] rounded-xl border border-border/80 h-[380px] animate-pulse" />
                            </div>
                        ))}
                    </div>
                ) : (
            <div
                ref={scrollRef}
                className={cn(
                    "flex gap-3 pb-3 pt-3",
                    centered
                        ? "flex-col lg:flex-row lg:overflow-x-auto lg:snap-x lg:snap-mandatory lg:justify-center pb-0 pt-0 lg:pb-2 lg:pt-2"
                        : "overflow-x-auto snap-x snap-mandatory px-[2%] sm:px-[4%] md:px-[6%]"
                )}
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none', overscrollBehaviorX: 'contain' }}
            >
                        {processedProducts.map((product, index) => (
                            <div
                                key={product.id}
                                className={cn(
                                    centered
                                        ? "w-full lg:snap-center lg:flex-1 lg:min-w-[220px] lg:max-w-[290px]"
                                        : "snap-center flex-shrink-0 w-[85vw] sm:w-[45vw] md:w-[32vw] lg:w-[28vw] xl:w-[25vw]"
                                )}
                            >
                                <div className="relative">
                                    <ProductCard
                                        product={product}
                                        index={index}
                                        onProductClick={onProductClick}
                                        onViewDetail={centered ? (p) => {
                                            trackEvent("product_detail_open", { productId: p.id, productName: p.name });
                                            setSelectedProduct(p);
                                            setIsModalOpen(true);
                                        } : undefined}
                                        variant={centered ? "compact" : "default"}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {!centered && (
                <p className="text-xs text-brand-ink-soft text-center mt-6">
                    左右滑动查看更多产品
                </p>
            )}

            <ProductDrawer
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                product={drawerProduct}
                imageFit="contain"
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

export default ProductRecommendationSection;
