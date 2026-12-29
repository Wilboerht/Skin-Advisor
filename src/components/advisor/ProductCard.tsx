"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { m } from "framer-motion";
import { LoadingImage } from "@/components/ui/LoadingImage";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { ChevronRight, ExternalLink, ShoppingCart, ImageOff } from "lucide-react";
import { AffiliateLinks, openAffiliateLink } from "@/lib/affiliate-links";
import {
    normalizeProductPurchaseLinks,
    type ProductPurchaseLink,
} from "@/lib/product-links";
import { PlatformIcon } from "@/components/website/PlatformIcons";
import { cn, formatPrice } from "@/lib/utils";
import { REPORT_CARD_SHADOW_CLASS } from "./report/ReportPanel";
import { htmlToPlainText } from "@/lib/html-sanitize";

export interface ProductCardData {
    id: string;
    name: string;
    category: string;
    image: string;
    images?: string[] | null;
    price: string;
    reason: string;
    description?: string | null;
    ingredients?: string | null;
    score?: number;
    matchScore?: number; // 匹配度百分比
    keyIngredients?: string[];
    benefits?: string[];
    howToUse?: string | null;
    origin?: string | null;
    capacity?: string | null;
    affiliateLinks?: AffiliateLinks | null;
    purchaseLinks?: ProductPurchaseLink[] | null;
    dimensionLink?: {
        dimension: string;
        score: number;
    } | null; // 关联的维度评分
    /** 推荐来源：ai（AI 精选）| persona（IP 池内）| algorithm（池外补充） */
    source?: "ai" | "persona" | "algorithm";
    /** 社交证明：同肤质报告推荐占比（label 如"混干肌 · 沙漠派高频推荐"） */
    socialProof?: {
        label: string;
        affinity: number;
        detail: string;
    };
}

interface ProductCardProps {
    product: ProductCardData;
    index?: number;
    onProductClick?: (productId: string) => void;
    onViewDetail?: (product: ProductCardData) => void;
    variant?: "default" | "compact" | "horizontal" | "report";
    showMatchScore?: boolean;
}

export function ProductCard({
    product,
    index = 0,
    onProductClick,
    onViewDetail,
    variant = "default",
}: ProductCardProps) {
    if (variant === "horizontal") {
        return (
            <HorizontalProductCard
                product={product}
                onProductClick={onProductClick}
            />
        );
    }

    if (variant === "report") {
        return (
            <ReportProductCard
                product={product}
                index={index}
                onProductClick={onProductClick}
                onViewDetail={onViewDetail}
            />
        );
    }

    if (variant === "compact") {
        return (
            <CompactProductCard
                product={product}
                index={index}
                onProductClick={onProductClick}
                onViewDetail={onViewDetail}
            />
        );
    }

    return (
        <DefaultProductCard
            product={product}
            index={index}
            onProductClick={onProductClick}
        />
    );
}

function CompactProductCard({
    product,
    index = 0,
    onProductClick,
    onViewDetail,
}: {
    product: ProductCardData;
    index?: number;
    onProductClick?: (productId: string) => void;
    onViewDetail?: (product: ProductCardData) => void;
}) {
    const [imageError, setImageError] = useState(false);
    const reduceMotion = usePrefersReducedMotion();

    useEffect(() => {
        setImageError(false);
    }, [product.image]);

    const handleCardClick = useCallback(() => {
        onProductClick?.(product.id);
        onViewDetail?.(product);
    }, [product, onProductClick, onViewDetail]);

    return (
        <m.div
            initial={reduceMotion ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduceMotion ? 0 : Math.min(index, 6) * 0.05, duration: reduceMotion ? 0 : 0.3 }}
            className="group relative overflow-hidden rounded-[20px] bg-card shadow-sm transition-[box-shadow] duration-300 hover:shadow-md"
            onClick={handleCardClick}
        >
            <div className="flex flex-row lg:block">
                {/* 图片区域 */}
                <div className="relative h-[120px] w-[120px] shrink-0 overflow-hidden p-2 lg:aspect-square lg:h-auto lg:w-auto lg:p-3">
                    <ProductImage
                        product={product}
                        imageError={imageError}
                        onImageError={() => setImageError(true)}
                        compact
                        priority={index < 3}
                    />
                </div>

                {/* 内容区域 */}
                <div className="flex min-w-0 flex-1 flex-col p-3 lg:p-4">
                    <div>
                        {/* 产品名称 */}
                        <h4 className="mb-1 line-clamp-2 text-base font-bold leading-snug text-text-primary lg:mb-2 lg:text-lg">
                            {product.name}
                        </h4>

                        {/* 功效标签 */}
                        {product.benefits && product.benefits.length > 0 && (
                            <p className="mb-1 truncate text-xs text-brand-bronze-dark lg:text-xs">
                                {product.benefits.join(" | ")}
                            </p>
                        )}

                        {/* 推荐理由：引用本次诊断的具体发现，最多展示 3 行 */}
                        <p className="line-clamp-3 text-xs leading-relaxed text-[var(--color-brand-ink-soft)] lg:text-muted-foreground">
                            {product.reason}
                        </p>

                        {/* 对应维度：把“为什么推荐”落到本次报告的具体分数上 */}
                        {product.dimensionLink && (
                            <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--color-brand-charcoal)]/[0.06] px-2 py-0.5 text-[10px] text-[var(--color-brand-charcoal-light)]">
                                针对 {product.dimensionLink.dimension}
                                <span className="font-medium tabular-nums">{product.dimensionLink.score} 分</span>
                            </p>
                        )}
                        {product.howToUse && (
                            <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-[var(--color-brand-ink-soft)]">
                                用法：{htmlToPlainText(product.howToUse)}
                            </p>
                        )}

                        {/* 社交证明标签 */}
                        {product.socialProof && product.socialProof.affinity >= 10 && (
                            <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-cream/70 px-2 py-0.5 text-[10px] text-brand-bronze-dark font-medium">
                                <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none">
                                    <path d="M8 1L10 5l4 0.5-3 3 1 4.5L8 11l-4 2 1-4.5-3-3L6 5 8 1z" fill="var(--color-brand-gold)" opacity="0.7"/>
                                </svg>
                                <span>{product.socialProof.label} · {product.socialProof.affinity}%</span>
                            </div>
                        )}
                    </div>

                    {/* 价格 + 查看详情 - mobile only */}
                    <div className="mt-auto flex items-center justify-between lg:hidden">
                        <span className="text-base font-bold text-text-primary">
                            {formatPrice(product.price)}
                        </span>
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                onViewDetail?.(product);
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-brand-charcoal-light)]/30 bg-transparent px-3 py-1.5 text-xs font-medium text-[var(--color-brand-charcoal-light)] transition-colors hover:border-[var(--color-brand-charcoal-light)]/50 hover:bg-[var(--color-brand-charcoal-light)]/5"
                        >
                            查看详情
                            <ChevronRight className="w-3 h-3" />
                        </button>
                    </div>

                    {/* 底部操作栏 - desktop only */}
                    <div className="hidden items-center justify-between pt-3 lg:flex">
                        <span className="text-xl font-bold text-text-primary">
                            {formatPrice(product.price)}
                        </span>
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                onViewDetail?.(product);
                            }}
                            className="group/btn inline-flex items-center gap-1.5 rounded-full border border-[var(--color-brand-charcoal-light)]/30 bg-transparent px-4 py-2 text-[13px] font-medium text-[var(--color-brand-charcoal-light)] transition-colors hover:border-[var(--color-brand-charcoal-light)]/50 hover:bg-[var(--color-brand-charcoal-light)]/5"
                        >
                            查看详情
                            <ChevronRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover/btn:translate-x-0.5" />
                        </button>
                    </div>
                </div>
            </div>
        </m.div>
    );
}

function ReportProductCard({
    product,
    index = 0,
    onProductClick,
    onViewDetail,
}: {
    product: ProductCardData;
    index?: number;
    onProductClick?: (productId: string) => void;
    onViewDetail?: (product: ProductCardData) => void;
}) {
    const [imageError, setImageError] = useState(false);
    const reduceMotion = usePrefersReducedMotion();

    useEffect(() => {
        setImageError(false);
    }, [product.image]);

    const openDetail = () => {
        onProductClick?.(product.id);
        onViewDetail?.(product);
    };

    return (
        <m.div
            initial={reduceMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduceMotion ? 0 : Math.min(index, 6) * 0.05, duration: reduceMotion ? 0 : 0.3 }}
            onClick={openDetail}
            className={cn("flex h-full min-w-0 cursor-pointer flex-row gap-2.5 rounded-[20px] border border-brand-border/50 bg-card p-2.5 transition-colors active:bg-brand-surface-warm sm:active:bg-transparent md:flex-col md:gap-0 md:rounded-[24px] md:bg-brand-surface-warm/65 md:p-5", REPORT_CARD_SHADOW_CLASS)}
        >
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    openDetail();
                }}
                className="group relative h-[128px] w-[128px] shrink-0 cursor-pointer self-start overflow-hidden rounded-[16px] border border-brand-border/40 bg-brand-surface-warm/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-[359px]:h-[112px] max-[359px]:w-[112px] md:aspect-square md:h-auto md:w-full md:self-auto md:rounded-[20px]"
                aria-label={`查看${product.name}详情`}
            >
                <ProductImage
                    product={product}
                    imageError={imageError}
                    onImageError={() => setImageError(true)}
                    compact
                    fit="cover"
                    priority={index < 3}
                    sizes="(max-width: 359px) 120px, (max-width: 767px) 136px, (max-width: 1023px) 46vw, 33vw"
                />
            </button>

            <div className="flex min-w-0 flex-1 flex-col md:mt-4 md:flex-none">
                <h4 className="line-clamp-2 break-words text-[15px] font-semibold leading-[1.4] text-brand-primary md:text-[17px] md:leading-[1.45] pc:text-[18px]">
                    {product.name}
                </h4>

                {product.dimensionLink && (
                    <span className="mt-2 hidden w-fit max-w-full items-center gap-1.5 overflow-hidden rounded-full border border-brand-bronze/30 bg-brand-surface-warm/55 px-2.5 py-1 text-[11px] font-medium leading-none text-brand-bronze-dark md:inline-flex">
                        <span className="truncate">针对 {product.dimensionLink.dimension}</span>
                        <span className="shrink-0 font-semibold tabular-nums">{product.dimensionLink.score} 分</span>
                    </span>
                )}

                <p className="mt-1.5 line-clamp-2 break-words text-[12.5px] leading-[1.65] text-brand-ink-soft md:mt-2 md:line-clamp-4 md:text-[13px] md:leading-[1.75]">
                    {product.reason}
                </p>

                <div className="mt-auto flex items-center justify-between gap-2 pt-3 md:gap-3 md:pt-4">
                    <span className="min-w-0 truncate text-[17px] font-semibold leading-none tabular-nums text-brand-charcoal md:text-[20px]">
                        {formatPrice(product.price)}
                    </span>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            openDetail();
                        }}
                        className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-0.5 whitespace-nowrap rounded-full bg-brand-selected px-2.5 text-[12px] font-medium text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-11 md:gap-1 md:px-4 md:text-[13px]"
                    >
                        查看详情
                        <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                    </button>
                </div>
            </div>
        </m.div>
    );
}

function DefaultProductCard({
    product,
    index = 0,
    onProductClick,
}: {
    product: ProductCardData;
    index?: number;
    onProductClick?: (productId: string) => void;
}) {
    const [imageError, setImageError] = useState(false);
    const [showPlatforms, setShowPlatforms] = useState(false);
    const platformRef = useRef<HTMLDivElement>(null);
    const reduceMotion = usePrefersReducedMotion();

    useEffect(() => {
        setImageError(false);
    }, [product.image]);

    // 点击外部关闭平台下拉
    useEffect(() => {
        if (!showPlatforms) return;
        const handleClick = (e: MouseEvent) => {
            if (platformRef.current && !platformRef.current.contains(e.target as Node)) {
                setShowPlatforms(false);
            }
        };
        document.addEventListener('mousedown', handleClick);
        return () => document.removeEventListener('mousedown', handleClick);
    }, [showPlatforms]);

    // H5 卡片只展示可直接打开的网页链接；微信小店无 H5 入口，隐藏。
    const allLinks = normalizeProductPurchaseLinks(
        product.purchaseLinks,
        product.affiliateLinks
    ).filter((link) => link.platformKey !== "wechat-shop" && link.url);
    const primaryLink = allLinks[0];

    const handleCardClick = useCallback(() => {
        onProductClick?.(product.id);
    }, [product.id, onProductClick]);

    const handleBuyClick = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        onProductClick?.(product.id);

        if (allLinks.length > 1) {
            setShowPlatforms(prev => !prev);
        } else if (primaryLink?.url) {
            openAffiliateLink(primaryLink.url, product.id, primaryLink.platform);
        }
    }, [allLinks, primaryLink, product.id, onProductClick]);

    const handlePlatformClick = useCallback((link: ProductPurchaseLink) => {
        if (!link.url) return;
        openAffiliateLink(link.url, product.id, link.platform);
        setShowPlatforms(false);
    }, [product.id]);

    return (
        <m.div
            initial={reduceMotion ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduceMotion ? 0 : Math.min(index, 6) * 0.05, duration: reduceMotion ? 0 : 0.3 }}
            className="group relative cursor-pointer overflow-hidden rounded-xl border border-white/10 bg-card/10 transition-[border-color,box-shadow] duration-300 hover:border-white/20 hover:shadow-card"
            onClick={handleCardClick}
        >
            {/* 图片区域 */}
            <div className="relative aspect-square overflow-hidden bg-card/5">
                <ProductImage
                    product={product}
                    imageError={imageError}
                    onImageError={() => setImageError(true)}
                    priority={index < 3}
                />
            </div>

            {/* 内容区域 */}
            <div className="p-4">
                {/* 产品名称 */}
                <h4 className="mb-1 text-sm font-semibold text-white group-hover:text-brand-gold line-clamp-2">
                    {product.name}
                </h4>

                {/* 产地 / 规格 */}
                {(product.origin || product.capacity) && (
                    <p className="mb-2 text-[11px] text-white/55">
                        {product.origin && <span>产地：{product.origin}</span>}
                        {product.origin && product.capacity && <span className="mx-1.5">·</span>}
                        {product.capacity && <span>规格：{product.capacity}</span>}
                    </p>
                )}

                {/* 推荐理由 */}
                <p className="mb-3 text-xs text-white/70 line-clamp-2">
                    {product.reason}
                </p>

                {allLinks.length > 0 ? (
                    <div className="relative" ref={platformRef}>
                        <button
                            onClick={handleBuyClick}
                            className="flex items-center gap-1 rounded-full bg-card/20 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-card/30"
                        >
                            去购买
                            {allLinks.length > 1 ? (
                                <ChevronRight className={cn(
                                    "w-3 h-3 transition-transform",
                                    showPlatforms && "rotate-90"
                                )} />
                            ) : (
                                <ExternalLink className="w-3 h-3" />
                            )}
                        </button>

                        {/* 多平台选择下拉 */}
                        {showPlatforms && allLinks.length > 1 && (
                            <div className="absolute bottom-full right-0 z-20 mb-1 min-w-[120px] rounded-lg border border-white/10 bg-card/10 py-1 shadow-card">
                                {allLinks.map(link => (
                                    <button
                                        key={link.platformKey}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handlePlatformClick(link);
                                        }}
                                        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-medium text-white transition-colors hover:bg-card/10"
                                    >
                                        <PlatformIcon platform={link.platform} />
                                        {link.platform}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                ) : (
                    <ChevronRight className="w-4 h-4 text-white/50" />
                )}
            </div>
        </m.div>
    );
}

function ProductImage({
    product,
    imageError,
    onImageError,
    compact = false,
    fit = "cover",
    priority = false,
    sizes = "(max-width: 1023px) 120px, (max-width: 1200px) 33vw, 25vw",
}: {
    product: ProductCardData;
    imageError: boolean;
    onImageError: () => void;
    compact?: boolean;
    fit?: "cover" | "contain";
    priority?: boolean;
    sizes?: string;
}) {
    // 与产品详情弹窗保持一致：本地图片与外链 https 图均绕过 Next.js 图片优化器
    // 原因：/uploads/ 图片在 standalone 构建中被排除，由 Nginx 直接 alias；
    //       /images/ 图片为静态资源；HTTPS 图片多为 CDN/OSS，无需二次优化。
    const isUnoptimized = !!product.image && (
        product.image.startsWith('/') || product.image.startsWith('https://')
    );

    if (!product.image || imageError) {
        return (
            <div className={cn(
                "flex h-full w-full flex-col items-center justify-center",
                compact ? "text-[var(--color-brand-ink-soft)]/50" : "text-white/30"
            )}>
                <ImageOff className={cn("h-8 w-8", compact && "h-6 w-6")} />
                {!compact && (
                    <span className="mt-1 text-[10px]">图片加载未成功</span>
                )}
            </div>
        );
    }

    return (
        <div className="relative h-full w-full overflow-hidden rounded-[12px] lg:rounded-[16px]">
            <LoadingImage
                src={product.image}
                alt={product.name}
                fill
                className={fit === "contain" ? "object-contain" : "object-cover"}
                sizes={sizes}
                unoptimized={isUnoptimized}
                priority={priority}
                skeletonClassName={compact ? undefined : "bg-white/10 animate-pulse motion-reduce:animate-none"}
                spinnerClassName={compact ? undefined : "text-white/60"}
                onError={onImageError}
            />
        </div>
    );
}

/**
 * 横向布局产品卡片 (用于精选/TOP推荐)
 */
function HorizontalProductCard({
    product,
    onProductClick
}: {
    product: ProductCardData;
    onProductClick?: (productId: string) => void;
}) {
    const [imageError, setImageError] = useState(false);
    const reduceMotion = usePrefersReducedMotion();
    // 与产品详情弹窗保持一致：本地 SVG 与外链 https 图均绕过图片优化器
    const isLocalImage = product.image?.startsWith('/') || product.image?.startsWith('https://');

    return (
        <m.div
            initial={reduceMotion ? false : { opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.3 }}
            className="group flex cursor-pointer overflow-hidden rounded-xl border border-white/10 bg-card/10 transition-[border-color,box-shadow] duration-300 hover:border-white/20 hover:shadow-card"
            onClick={() => onProductClick?.(product.id)}
        >
            {/* 图片 */}
            <div className="relative h-32 w-32 flex-shrink-0 overflow-hidden bg-card/5">
                {product.image && !imageError ? (
                    <LoadingImage
                        src={product.image}
                        alt={product.name}
                        fill
                        className="object-cover"
                        sizes="128px"
                        unoptimized={isLocalImage}
                        skeletonClassName="bg-white/10 animate-pulse motion-reduce:animate-none"
                        spinnerClassName="text-white/60"
                        onError={() => setImageError(true)}
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/30">
                        <ShoppingCart className="h-8 w-8" />
                    </div>
                )}
            </div>

            {/* 内容 */}
            <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-white/50">
                        {product.category}
                    </span>
                    <h4 className="mt-0.5 text-sm font-semibold text-white line-clamp-1">
                        {product.name}
                    </h4>
                    <p className="mt-1 text-xs text-white/70 line-clamp-2">
                        {product.reason}
                    </p>
                </div>

                <div className="mt-2 flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">{formatPrice(product.price)}</span>
                </div>
            </div>
        </m.div>
    );
}

export default ProductCard;
