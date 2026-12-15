"use client";

import { useEffect, useCallback, useState, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { m, AnimatePresence } from "framer-motion";
import { X, ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { cn, formatPrice } from "@/lib/utils";
import type { ProductCardData } from "./ProductCard";
import { normalizeProductPurchaseLinks } from "@/lib/product-links";
import { PlatformIcon } from "./PlatformIcon";
import { lookupIngredient } from "@/lib/ingredient-glossary";
import { sanitizeHtml } from "@/lib/html-sanitize";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useModalBackClose } from "@/hooks/use-modal-back-close";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { MODAL_RADIUS } from "@/components/ui/modal-styles";

interface ProductDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    product: ProductCardData | null;
    onPurchaseClick?: (link: { platform: string; platformKey: string; url: string }) => void;
}

export function ProductDetailModal({ isOpen, onClose, product, onPurchaseClick }: ProductDetailModalProps) {
    const [mounted, setMounted] = useState(false);
    const reduceMotion = usePrefersReducedMotion();
    const [openAccordion, setOpenAccordion] = useState<string | null>(null);
    const [activeImageIndex, setActiveImageIndex] = useState(0);
    const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});
    const touchStartX = useRef(0);
    const touchStartY = useRef(0);
    // 焦点圈定：Tab 在弹窗内循环，关闭后焦点归还触发元素（Esc 由下方既有监听处理）
    const modalRef = useFocusTrap<HTMLDivElement>(isOpen);
    useBodyScrollLock({ enabled: isOpen, iosSafe: true });
    useModalBackClose(isOpen, onClose);

    // 合并主图 + 图库为完整图片列表
    const galleryImages = useMemo(() => {
        if (!product) return [];
        const imgs: string[] = [];
        if (product.image) imgs.push(product.image);
        if (product.images && product.images.length > 0) {
            for (const img of product.images) {
                if (img && img !== product.image && !imgs.includes(img)) {
                    imgs.push(img);
                }
            }
        }
        return imgs;
    }, [product]);

    // 重置索引与错误状态
    useEffect(() => {
        setActiveImageIndex(0);
        setImageErrors({});
    }, [product?.id]);

    const hasMultipleImages = galleryImages.length > 1;

    const goToPrev = useCallback(() => {
        setActiveImageIndex(prev => (prev === 0 ? galleryImages.length - 1 : prev - 1));
    }, [galleryImages.length]);

    const goToNext = useCallback(() => {
        setActiveImageIndex(prev => (prev === galleryImages.length - 1 ? 0 : prev + 1));
    }, [galleryImages.length]);

    // 触摸滑动手势
    const handleTouchStart = useCallback((e: React.TouchEvent) => {
        touchStartX.current = e.touches[0].clientX;
        touchStartY.current = e.touches[0].clientY;
    }, []);

    const handleTouchEnd = useCallback((e: React.TouchEvent) => {
        const deltaX = e.changedTouches[0].clientX - touchStartX.current;
        const deltaY = e.changedTouches[0].clientY - touchStartY.current;
        // 仅水平滑动超过 50px 且大于垂直滑动时触发翻页
        if (Math.abs(deltaX) > 50 && Math.abs(deltaX) > Math.abs(deltaY)) {
            if (deltaX > 0) goToPrev();
            else goToNext();
        }
    }, [goToPrev, goToNext]);

    useEffect(() => {
        setMounted(true);
        return () => setMounted(false);
    }, []);

    const toggleAccordion = (id: string) => {
        setOpenAccordion(openAccordion === id ? null : id);
    };

    const handleKeyDown = useCallback(
        (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        },
        [onClose]
    );

    useEffect(() => {
        if (isOpen) {
            document.addEventListener("keydown", handleKeyDown);
        }
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [isOpen, handleKeyDown]);

    useEffect(() => {
        if (!isOpen) setOpenAccordion(null);
    }, [isOpen]);

    if (!mounted || !product) return null;

    // H5 直接打开网页链接；微信小店仅在配置了 H5 链接时展示。
    const allLinks = normalizeProductPurchaseLinks(
        product.purchaseLinks,
        product.affiliateLinks
    ).filter((link) => link.url);

    return createPortal(
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5">
                    {/* Backdrop */}
                    <m.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.35 }}
                        onClick={onClose}
                        className="absolute inset-0 bg-brand-charcoal/25 backdrop-blur-sm"
                    />

                    {/* Modal Card */}
                    <m.div
                        ref={modalRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="product-detail-title"
                        tabIndex={-1}
                        initial={{ opacity: 0, scale: 0.96, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: -12 }}
                        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        className={cn(
                            "relative flex max-h-[85vh] w-full max-w-[1080px] flex-col overflow-hidden bg-dialog text-dialog-foreground shadow-dialog lg:h-[680px] lg:max-h-[720px] lg:flex-row",
                            MODAL_RADIUS,
                        )}
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Close Button */}
                        <button
                            type="button"
                            onClick={onClose}
                            className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-card/90 text-brand-charcoal shadow-sm transition-[background-color,transform] hover:bg-card hover:scale-105 active:scale-95 motion-reduce:hover:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 lg:right-5 lg:top-5"
                            aria-label="关闭"
                        >
                            <X className="w-4 h-4" />
                        </button>

                        {/* Left - Image Gallery */}
                        <div
                            className="relative aspect-square w-full flex-shrink-0 bg-brand-surface-warm lg:h-full lg:w-[45%] lg:aspect-auto"
                            onTouchStart={handleTouchStart}
                            onTouchEnd={handleTouchEnd}
                        >
                            {galleryImages.length > 0 ? (
                                <>
                                    {imageErrors[galleryImages[activeImageIndex]] ? (
                                        <div className="flex h-full w-full flex-col items-center justify-center text-brand-ink-soft/50">
                                            <ImageOff className="h-12 w-12" />
                                            <span className="mt-2 text-sm">图片加载未成功</span>
                                        </div>
                                    ) : (
                                        <Image
                                            key={galleryImages[activeImageIndex]}
                                            src={galleryImages[activeImageIndex]}
                                            alt={product.name}
                                            fill
                                            className="object-cover"
                                            sizes="(max-width: 1024px) 100vw, 42vw"
                                            quality={90}
                                            priority={activeImageIndex === 0}
                                            unoptimized={galleryImages[activeImageIndex]?.startsWith('/') || galleryImages[activeImageIndex]?.startsWith('https://')}
                                            onError={() => setImageErrors(prev => ({ ...prev, [galleryImages[activeImageIndex]]: true }))}
                                        />
                                    )}
                                    {/* 左右翻页按钮 */}
                                    {hasMultipleImages && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={goToPrev}
                                                className="absolute left-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-card/80 text-brand-charcoal shadow-sm hover:bg-card hover:scale-105 transition-all"
                                                aria-label="上一张"
                                            >
                                                <ChevronLeft className="w-4 h-4" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={goToNext}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-card/80 text-brand-charcoal shadow-sm hover:bg-card hover:scale-105 transition-all"
                                                aria-label="下一张"
                                            >
                                                <ChevronRight className="w-4 h-4" />
                                            </button>
                                        </>
                                    )}
                                    {/* 缩略图指示器 */}
                                    {hasMultipleImages && (
                                        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5">
                                            {galleryImages.map((_, idx) => (
                                                <button
                                                    key={idx}
                                                    type="button"
                                                    onClick={() => setActiveImageIndex(idx)}
                                                    className={cn(
                                                        "w-2 h-2 rounded-full transition-all",
                                                        idx === activeImageIndex
                                                            ? "bg-card shadow-sm w-5"
                                                            : "bg-card/50 hover:bg-card/70"
                                                    )}
                                                    aria-label={`查看第 ${idx + 1} 张图`}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </>
                            ) : (
                                <div className="flex h-full items-center justify-center text-brand-ink-soft/50">
                                    <span className="text-sm">暂无图片</span>
                                </div>
                            )}
                        </div>

                        {/* Right - Product Info */}
                        <div className="flex-1 overflow-y-auto px-5 py-6 lg:px-8 lg:py-8 scrollbar-hide">
                            {/* Category */}
                            <div className="mb-3">
                                <span className="inline-block rounded-full bg-brand-charcoal/8 px-3 py-1 text-[11px] font-medium text-brand-charcoal-light">
                                    {product.category}
                                </span>
                            </div>

                            {/* Product Name */}
                            <h2 id="product-detail-title" className="mb-0.5 text-[24px] font-bold leading-snug text-brand-charcoal lg:text-[28px]">
                                {product.name}
                            </h2>

                            {/* Price */}
                            <div className="mb-4 text-lg font-bold text-brand-charcoal">
                                {formatPrice(product.price)}
                            </div>

                            {/* Origin / Capacity */}
                            {(product.origin || product.capacity) && (
                                <div className="mb-4 grid grid-cols-2 gap-3 text-[13px]">
                                    {product.origin && (
                                        <div>
                                            <span className="text-brand-ink-soft">产地</span>
                                            <span className="ml-2 text-brand-charcoal">{product.origin}</span>
                                        </div>
                                    )}
                                    {product.capacity && (
                                        <div>
                                            <span className="text-brand-ink-soft">规格</span>
                                            <span className="ml-2 text-brand-charcoal">{product.capacity}</span>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Reason */}
                            <section className="mb-4">
                                <p className="text-[15px] leading-[1.7] text-brand-charcoal-light">
                                    {product.reason}
                                </p>
                            </section>

                            {/* 小红书链接 */}
                            <section className="mb-5">
                                {(() => {
                                    const keyword = `nihplod ${product.category}`;
                                    const encodedKeyword = encodeURIComponent(keyword);
                                    const webUrl = `https://www.xiaohongshu.com/search_result?keyword=${encodedKeyword}`;
                                    const schemeUrl = `xhsdiscover://search/result?keyword=${encodedKeyword}`;
                                    const isMobile = typeof navigator !== "undefined" && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
                                    return (
                                        <>
                                            <a
                                                href={isMobile ? schemeUrl : webUrl}
                                                target={isMobile ? undefined : "_blank"}
                                                rel="noopener noreferrer"
                                                className="group inline-flex items-center gap-2 text-[14px] text-brand-charcoal transition-opacity hover:opacity-60"
                                            >
                                                <span>去小红书了解更多</span>
                                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 transition-transform group-hover:translate-x-1">
                                                    <path d="M5 12h14" />
                                                    <path d="m12 5 7 7-7 7" />
                                                </svg>
                                            </a>
                                            {isMobile && (
                                                <p className="mt-1.5 text-[11px] text-brand-ink-soft">
                                                    若未唤起小红书App，请手动搜索「{keyword}」
                                                </p>
                                            )}
                                        </>
                                    );
                                })()}
                            </section>

                            {/* Accordions */}
                            <section className="border-t border-brand-charcoal/8">
                                {/* Description */}
                                {product.description && (
                                    <div className="border-b border-brand-charcoal/8">
                                        <button
                                            type="button"
                                            onClick={() => toggleAccordion("description")}
                                            aria-expanded={openAccordion === "description"}
                                            aria-controls="product-accordion-description"
                                            className="flex w-full cursor-pointer items-center justify-between py-4 text-left text-[14px] font-semibold text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                        >
                                            <span>产品描述</span>
                                            <span aria-hidden="true" className={cn(
                                                "text-[18px] transition-transform duration-200 text-brand-ink-soft motion-reduce:transition-none",
                                                openAccordion === "description" && "rotate-45"
                                            )}>+</span>
                                        </button>
                                        <AnimatePresence initial={false}>
                                            {openAccordion === "description" && (
                                                <m.div
                                                    id="product-accordion-description"
                                                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                                    animate={{ height: "auto", opacity: 1 }}
                                                    exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { height: 0, opacity: 0, pointerEvents: "none" }}
                                                    transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                                                    className="overflow-hidden"
                                                >
                                                    <RichText html={product.description} className="pb-4" />
                                                </m.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                )}

                                {/* Ingredients */}
                                {(product.ingredients || (product.keyIngredients && product.keyIngredients.length > 0)) && (
                                    <div className="border-b border-brand-charcoal/8">
                                        <button
                                            type="button"
                                            onClick={() => toggleAccordion("ingredients")}
                                            aria-expanded={openAccordion === "ingredients"}
                                            aria-controls="product-accordion-ingredients"
                                            className="flex w-full cursor-pointer items-center justify-between py-4 text-left text-[14px] font-semibold text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                        >
                                            <span>成分说明</span>
                                            <span aria-hidden="true" className={cn(
                                                "text-[18px] transition-transform duration-200 text-brand-ink-soft motion-reduce:transition-none",
                                                openAccordion === "ingredients" && "rotate-45"
                                            )}>+</span>
                                        </button>
                                        <AnimatePresence initial={false}>
                                            {openAccordion === "ingredients" && (
                                                <m.div
                                                    id="product-accordion-ingredients"
                                                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                                    animate={{ height: "auto", opacity: 1 }}
                                                    exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { height: 0, opacity: 0, pointerEvents: "none" }}
                                                    transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                                                    className="overflow-hidden"
                                                >
                                                    {product.ingredients ? (
                                                        <RichText html={product.ingredients} className="pb-4" />
                                                    ) : (
                                                        <div className="pb-4 space-y-3">
                                                            {product.keyIngredients?.map((ingredient, i) => {
                                                                const info = lookupIngredient(ingredient);
                                                                return (
                                                                    <div key={i} className="flex items-center gap-2.5">
                                                                        <span className="shrink-0 w-1.5 h-1.5 rounded-full bg-brand-bronze/40" />
                                                                        <span className="text-[15px] text-brand-charcoal-light">{info ? info.title : ingredient}</span>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </m.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                )}

                                {/* Benefits */}
                                {product.benefits && product.benefits.length > 0 && (
                                    <div className="border-b border-brand-charcoal/8">
                                        <button
                                            type="button"
                                            onClick={() => toggleAccordion("benefits")}
                                            aria-expanded={openAccordion === "benefits"}
                                            aria-controls="product-accordion-benefits"
                                            className="flex w-full cursor-pointer items-center justify-between py-4 text-left text-[14px] font-semibold text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                        >
                                            <span>主要功效</span>
                                            <span aria-hidden="true" className={cn(
                                                "text-[18px] transition-transform duration-200 text-brand-ink-soft motion-reduce:transition-none",
                                                openAccordion === "benefits" && "rotate-45"
                                            )}>+</span>
                                        </button>
                                        <AnimatePresence initial={false}>
                                            {openAccordion === "benefits" && (
                                                <m.div
                                                    id="product-accordion-benefits"
                                                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                                    animate={{ height: "auto", opacity: 1 }}
                                                    exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { height: 0, opacity: 0, pointerEvents: "none" }}
                                                    transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                                                    className="overflow-hidden"
                                                >
                                                    <p className="pb-4 text-[15px] text-brand-charcoal-light">
                                                        {product.benefits.join("、")}
                                                    </p>
                                                </m.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                )}

                                {/* How to Use */}
                                {product.howToUse && (
                                    <div className="border-b border-brand-charcoal/8">
                                        <button
                                            type="button"
                                            onClick={() => toggleAccordion("usage")}
                                            aria-expanded={openAccordion === "usage"}
                                            aria-controls="product-accordion-usage"
                                            className="flex w-full cursor-pointer items-center justify-between py-4 text-left text-[14px] font-semibold text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                        >
                                            <span>使用方法</span>
                                            <span aria-hidden="true" className={cn(
                                                "text-[18px] transition-transform duration-200 text-brand-ink-soft motion-reduce:transition-none",
                                                openAccordion === "usage" && "rotate-45"
                                            )}>+</span>
                                        </button>
                                        <AnimatePresence initial={false}>
                                            {openAccordion === "usage" && (
                                                <m.div
                                                    id="product-accordion-usage"
                                                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                                    animate={{ height: "auto", opacity: 1 }}
                                                    exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { height: 0, opacity: 0, pointerEvents: "none" }}
                                                    transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                                                    className="overflow-hidden"
                                                >
                                                    <RichText html={product.howToUse} className="pb-4" />
                                                </m.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                )}

                                {/* Purchase Links */}
                                <div className="pt-4">
                                    <div className="mb-4 text-[14px] font-semibold text-brand-charcoal">官方旗舰店</div>
                                    <div className="flex flex-wrap gap-4">
                                        {allLinks.length > 0 ? (
                                            allLinks.map((link) => (
                                                <a
                                                    key={link.platformKey}
                                                    href={link.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    onClick={() => onPurchaseClick?.({
                                                        platform: link.platform,
                                                        platformKey: link.platformKey,
                                                        url: link.url || "",
                                                    })}
                                                    aria-label={`前往${link.platform}购买`}
                                                    className="flex items-center gap-1.5 transition-opacity hover:opacity-60"
                                                >
                                                    <PlatformIcon platform={link.platform} />
                                                    <span className="text-[12px] text-brand-charcoal-light">{link.platform}</span>
                                                </a>
                                            ))
                                        ) : (
                                            <span className="text-[12px] text-brand-ink-soft">暂无购买链接</span>
                                        )}
                                    </div>
                                </div>
                            </section>
                        </div>
                    </m.div>
                </div>
            )}
        </AnimatePresence>,
        document.body
    );
}

/**
 * 富文本渲染：与主站详情页共用同一套 sanitize 白名单（p/br/ul/ol/li/strong/em/u/h/a）。
 * 旧数据/纯文本没有标签时按 pre-line 渲染，避免换行丢失。
 */
function RichText({ html, className }: { html: string; className?: string }) {
    const sanitized = sanitizeHtml(html);
    if (!sanitized) return null;

    const looksLikeHtml = /<[a-z][\s\S]*>/i.test(sanitized);
    if (!looksLikeHtml) {
        return (
            <p className={cn("whitespace-pre-line text-[15px] leading-[1.7] text-brand-charcoal-light", className)}>
                {sanitized}
            </p>
        );
    }

    return (
        <div
            className={cn(
                "text-[15px] leading-[1.7] text-brand-charcoal-light [&_a]:text-brand-bronze-dark [&_a]:underline [&_li+_li]:mt-1 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-[1.2em] [&_p+p]:mt-3 [&_strong]:font-semibold [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-[1.2em]",
                className
            )}
            dangerouslySetInnerHTML={{ __html: sanitized }}
        />
    );
}
