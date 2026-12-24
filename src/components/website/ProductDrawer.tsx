"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useMounted } from "@/hooks/use-mounted";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useModalBackClose } from "@/hooks/use-modal-back-close";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { sanitizeHtml } from "@/lib/html-sanitize";
import Image from "next/image";
import { m, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, ShoppingBag, X } from "lucide-react";
import { cn, formatPrice } from "@/lib/utils";
import { XiaohongshuLink } from "@/components/website/XiaohongshuLink";
import { getPlatformIcon } from "./PlatformIcons";

interface PurchaseLink {
  id: string;
  platform: string;
  url: string;
}

interface ProductData {
  id: string;
  name: string;
  nameEn: string;
  slug: string;
  description: string;
  price: number | string;
  capacity?: string;
  /** 产地：undefined 时默认「法国」（积分商城礼品），空串表示不展示 */
  origin?: string;
  purchaseLinks?: PurchaseLink[];
  images: { url: string; alt?: string }[];
  category: { name: string };
  ingredients?: string;
  usage?: string;
  benefits?: string[];
  /** 报告推荐产品扩展字段：推荐理由、关联维度评分 */
  reason?: string;
  dimensionLink?: { dimension: string; score: number } | null;
}

interface ProductDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  product: ProductData | null;
  zIndexClassName?: string;
  actionArea?: ReactNode;
  brandLinkEnabled?: boolean;
  /** 隐藏标价（积分商城等以积分兑换的场景，改由 actionArea 展示参考价） */
  hidePrice?: boolean;
  /** 商品图填充方式：礼品默认 cover，报告推荐产品用 contain 完整展示商品图 */
  imageFit?: "cover" | "contain";
  /** 点击购买渠道链接时回调（用于报告端购买埋点） */
  onPurchaseClick?: (link: PurchaseLink) => void;
}

/** 平台图标组件 */
export function PlatformIcon({ platform }: { platform: string }) {
  const p = platform.trim();
  if (p.includes("微信小店") || p.toLowerCase().includes("wechat")) {
    return <>{getPlatformIcon("wechat-shop")}</>;
  }
  if (p.includes("天猫") || p.toLowerCase().includes("tmall")) {
    return <>{getPlatformIcon("tmall")}</>;
  }
  if (
    p.includes("小红书") ||
    p.toLowerCase().includes("xiaohongshu") ||
    p.toLowerCase().includes("xhs")
  ) {
    return <>{getPlatformIcon("xiaohongshu")}</>;
  }
  if (
    p.includes("抖音") ||
    p.toLowerCase().includes("douyin") ||
    p.toLowerCase().includes("tiktok")
  ) {
    return <>{getPlatformIcon("douyin")}</>;
  }
  return <ShoppingBag className="h-4 w-4" />;
}

/**
 * 产品详情抽屉
 * - 移动端：底部抽屉（圆角顶部 + 标题栏 + 滚动内容 + 吸底操作区）
 * - 桌面端：居中弹窗（两栏内容 + 统一标题栏 / 底部操作区）
 * - 支持 ESC / 返回键关闭、焦点锁定、背景滚动锁定与图片切换
 */
export function ProductDrawer({
  isOpen,
  onClose,
  product,
  zIndexClassName = "z-[var(--z-modal)]",
  actionArea,
  hidePrice = false,
  imageFit = "cover",
  onPurchaseClick,
}: ProductDrawerProps) {
  const mounted = useMounted();
  const reduceMotion = usePrefersReducedMotion();
  const isCompact = useMediaQuery("(max-width: 1023.98px)");
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);

  useBodyScrollLock({ enabled: isOpen && Boolean(product), iosSafe: true });
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen && mounted && Boolean(product), onClose);
  useModalBackClose(isOpen && Boolean(product), onClose);

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setCurrentImageIndex(0);
    }
  }

  useEffect(() => {
    if (isOpen) contentRef.current?.scrollTo({ top: 0 });
  }, [isOpen]);

  const handlePrevImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (product && product.images.length > 1) {
      setCurrentImageIndex((prev) => (prev === 0 ? product.images.length - 1 : prev - 1));
    }
  };

  const handleNextImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (product && product.images.length > 1) {
      setCurrentImageIndex((prev) => (prev === product.images.length - 1 ? 0 : prev + 1));
    }
  };

  if (!mounted) return null;

  const hasFooter = Boolean(actionArea);
  const headerTitle = actionArea ? "礼品详情" : "产品详情";

  return createPortal(
    <AnimatePresence>
      {isOpen && product && (
        <m.div
          key="product-drawer"
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.2 }}
          className={cn(
            "fixed inset-0 flex items-end justify-center lg:items-center lg:p-6",
            zIndexClassName,
          )}
          onClick={onClose}
        >
          <div className="absolute inset-0 bg-[#F4F1E7]/70 backdrop-blur-md lg:bg-black/20 lg:backdrop-blur-sm" />

          <m.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={product.name}
            tabIndex={-1}
            className="relative flex h-[88dvh] max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-card shadow-dialog outline-none lg:h-auto lg:max-h-[calc(100dvh-3rem)] lg:max-w-4xl lg:rounded-[32px]"
            initial={
              reduceMotion
                ? false
                : isCompact
                  ? { y: "100%" }
                  : { opacity: 0, scale: 0.96, y: 12 }
            }
            animate={isCompact ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
            exit={
              reduceMotion
                ? { opacity: 0, pointerEvents: "none" }
                : isCompact
                  ? { y: "100%", pointerEvents: "none" }
                  : { opacity: 0, scale: 0.96, y: 12, pointerEvents: "none" }
            }
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 0.32, ease: [0.16, 1, 0.3, 1] }
            }
            onClick={(e) => e.stopPropagation()}
          >
            {/* 统一标题栏 */}
            <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/50 px-6 lg:h-[72px]">
              <h2 className="min-w-0 flex-1 truncate text-left text-[18px] font-medium leading-6 tracking-[0.02em] text-brand-charcoal">
                {headerTitle}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭"
                className="-mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-brand-ink-soft transition-colors hover:bg-brand-charcoal/[0.05] hover:text-brand-charcoal active:bg-brand-charcoal/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 cursor-pointer"
              >
                <X className="h-5 w-5" strokeWidth={1.6} />
              </button>
            </div>

            {/* 滚动内容区 */}
            <div
              ref={contentRef}
              className="scrollbar-hide min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-4 pt-5 lg:px-8 lg:pb-6 lg:pt-7 [&::-webkit-scrollbar]:hidden"
            >
              <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-start lg:gap-8">
                {/* 产品图片 */}
                <div className="relative aspect-square w-full shrink-0 overflow-hidden rounded-[18px] bg-brand-surface-warm/60">
                  <AnimatePresence mode="wait">
                    {product.images[currentImageIndex] ? (
                      <m.div
                        key={currentImageIndex}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: reduceMotion ? 0 : 0.2 }}
                        className="absolute inset-0"
                      >
                        <Image
                          src={product.images[currentImageIndex].url}
                          alt={product.images[currentImageIndex].alt || product.name}
                          fill
                          className={imageFit === "contain" ? "object-contain" : "object-cover"}
                          sizes="(max-width: 1024px) 100vw, 40vw"
                          quality={90}
                          priority
                          unoptimized={
                            product.images[currentImageIndex].url.startsWith("/") ||
                            product.images[currentImageIndex].url.startsWith("https://")
                          }
                        />
                      </m.div>
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-2 text-brand-ink-soft/55">
                        <ShoppingBag className="h-8 w-8" strokeWidth={1.4} />
                        <span className="text-[12.5px] font-light">暂无图片</span>
                      </div>
                    )}
                  </AnimatePresence>

                  {product.images.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={handlePrevImage}
                        aria-label="上一张图片"
                        className="absolute left-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-card/80 text-brand-charcoal shadow-[0_1px_3px_rgba(23,62,85,0.12)] backdrop-blur-sm transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" strokeWidth={1.8} />
                      </button>
                      <button
                        type="button"
                        onClick={handleNextImage}
                        aria-label="下一张图片"
                        className="absolute right-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-card/80 text-brand-charcoal shadow-[0_1px_3px_rgba(23,62,85,0.12)] backdrop-blur-sm transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" strokeWidth={1.8} />
                      </button>
                      <div className="absolute bottom-2.5 left-1/2 z-10 flex -translate-x-1/2 items-center">
                        {product.images.map((_, index) => (
                          <button
                            key={index}
                            type="button"
                            onClick={() => setCurrentImageIndex(index)}
                            aria-label={`第 ${index + 1} 张图片`}
                            aria-current={currentImageIndex === index ? "true" : undefined}
                            className="flex h-6 w-4 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 cursor-pointer"
                          >
                            <span
                              className={cn(
                                "block h-1.5 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.28)] transition-all duration-300",
                                currentImageIndex === index ? "w-3.5 opacity-95" : "w-1.5 opacity-55"
                              )}
                            />
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* 产品信息 */}
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-[18px] font-medium leading-snug tracking-[0.01em] text-brand-charcoal lg:text-[20px]">
                      {product.name}
                    </h3>
                    {product.capacity && (
                      <span className="mt-0.5 shrink-0 rounded-full bg-brand-surface-warm/65 px-2.5 py-0.5 text-[11.5px] font-light text-brand-ink-soft">
                        {product.capacity}
                      </span>
                    )}
                  </div>
                  {(() => {
                    const originText =
                      product.origin === undefined
                        ? "产地 法国"
                        : product.origin.trim()
                          ? `产地 ${product.origin.trim()}`
                          : null;
                    const meta = [product.category?.name, originText].filter(Boolean).join(" · ");
                    if (!meta && !product.dimensionLink) return null;
                    return (
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        {meta && (
                          <span className="text-[12px] font-light tracking-[0.02em] text-brand-ink-soft">
                            {meta}
                          </span>
                        )}
                        {product.dimensionLink && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-bronze/30 bg-brand-surface-warm/55 px-2.5 py-1 text-[11.5px] font-medium leading-none text-brand-bronze-dark">
                            <span>针对 {product.dimensionLink.dimension}</span>
                            <span className="font-semibold tabular-nums">{product.dimensionLink.score} 分</span>
                          </span>
                        )}
                      </div>
                    );
                  })()}
                  {!hidePrice && (
                    <p className="mt-2 text-[20px] font-medium tabular-nums text-brand-charcoal">
                      {formatPrice(product.price)}
                    </p>
                  )}

                  {/* 产品信息：直接纵向排布，每段配浅暖色卡片底 */}
                  <div className="mt-4 space-y-3">
                    {product.reason?.trim() && (
                      <section className="rounded-[16px] bg-brand-surface-warm/50 p-3.5">
                        <h4 className="mb-2 text-[13.5px] font-medium tracking-[0.02em] text-brand-charcoal">
                          推荐理由
                        </h4>
                        <p className="whitespace-pre-line text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light">
                          {product.reason}
                        </p>
                      </section>
                    )}
                    {product.description?.trim() && (
                      <section className="rounded-[16px] bg-brand-surface-warm/50 p-3.5">
                        <h4 className="mb-2 text-[13.5px] font-medium tracking-[0.02em] text-brand-charcoal">
                          产品简介
                        </h4>
                        <div
                          className="text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light"
                          dangerouslySetInnerHTML={{
                            __html: sanitizeHtml(product.description),
                          }}
                        />
                        <div className="mt-3.5">
                          <XiaohongshuLink categoryName={product.category.name} />
                        </div>
                      </section>
                    )}
                    {product.benefits && product.benefits.length > 0 && (
                      <section className="rounded-[16px] bg-brand-surface-warm/50 p-3.5">
                        <h4 className="mb-2 text-[13.5px] font-medium tracking-[0.02em] text-brand-charcoal">
                          主要功效
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {product.benefits.map((benefit, index) => (
                            <span
                              key={`${benefit}-${index}`}
                              className="rounded-full bg-card/70 px-2.5 py-1 text-[12px] font-light leading-none text-brand-charcoal-light"
                            >
                              {benefit}
                            </span>
                          ))}
                        </div>
                      </section>
                    )}
                    {!product.description?.trim() && (
                      <div className="px-0.5">
                        <XiaohongshuLink categoryName={product.category.name} />
                      </div>
                    )}
                    {product.ingredients && (
                      <section className="rounded-[16px] bg-brand-surface-warm/50 p-3.5">
                        <h4 className="mb-2 text-[13.5px] font-medium tracking-[0.02em] text-brand-charcoal">
                          主要成分
                        </h4>
                        <div
                          className="text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light"
                          dangerouslySetInnerHTML={{
                            __html: sanitizeHtml(product.ingredients),
                          }}
                        />
                      </section>
                    )}
                    {product.usage && (
                      <section className="rounded-[16px] bg-brand-surface-warm/50 p-3.5">
                        <h4 className="mb-2 text-[13.5px] font-medium tracking-[0.02em] text-brand-charcoal">
                          使用方法
                        </h4>
                        <div
                          className="text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light"
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(product.usage) }}
                        />
                      </section>
                    )}
                    {product.purchaseLinks && product.purchaseLinks.length > 0 && (
                      <section className="rounded-[16px] bg-brand-surface-warm/50 p-3.5">
                        <h4 className="mb-2 text-[13.5px] font-medium tracking-[0.02em] text-brand-charcoal">
                          官方旗舰店
                        </h4>
                        <div className="flex flex-wrap items-center gap-2">
                          {product.purchaseLinks.map((link) => (
                            <a
                              key={link.id}
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => onPurchaseClick?.(link)}
                              aria-label={`前往${link.platform}购买`}
                              title={link.platform}
                              className="inline-flex h-9 min-w-[52px] items-center justify-center rounded-full border border-brand-border/70 bg-card/70 px-3.5 transition-colors hover:border-brand-charcoal/20 hover:bg-card"
                            >
                              <PlatformIcon platform={link.platform} />
                            </a>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 吸底操作区（仅礼品详情等自定义操作区使用） */}
            {hasFooter && (
              <div className="shrink-0 border-t border-border/50 bg-card px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 lg:px-8">
                {actionArea}
              </div>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export type { ProductData, ProductDrawerProps };
