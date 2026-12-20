"use client";

import { useId, useState, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useMounted } from "@/hooks/use-mounted";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useModalBackClose } from "@/hooks/use-modal-back-close";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { sanitizeHtml } from "@/lib/html-sanitize";
import Image from "next/image";
import { m, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { ChevronLeft, ChevronRight, ShoppingBag } from "lucide-react";
import { cn, formatPrice } from "@/lib/utils";
import { XiaohongshuLink } from "@/components/website/XiaohongshuLink";
import { getPlatformIcon } from "./PlatformIcons";

/**
 * 购买链接类型
 */
interface PurchaseLink {
  id: string;
  platform: string;
  url: string;
}

/**
 * 产品数据类型
 */
interface ProductData {
  id: string;
  name: string;
  nameEn: string;
  slug: string;
  description: string;
  price: number;
  capacity?: string;
  purchaseLinks?: PurchaseLink[];
  images: { url: string; alt?: string }[];
  category: { name: string };
  ingredients?: string;
  usage?: string;
  benefits: string[];
}

interface ProductDrawerProps {
  /** 是否打开 */
  isOpen: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 产品数据 */
  product: ProductData | null;
  /**
   * 最外层层级类名（默认 z-[210]，用于普通页面）。
   * 在账户弹层等更高层级内打开时，必须传入高于 --z-modal（100100）的值，
   * 本项目惯例用 z-[100110]（与 LegalDocModal 同层），否则会被弹层盖在下面。
   */
  zIndexClassName?: string;
  /**
   * 底部操作区（如积分商城「兑换」按钮）。
   * 传入时替代购买链接区块（桌面端与移动端各渲染一次），不展示三方购买入口。
   */
  actionArea?: ReactNode;
  /**
   * 顶栏 Logo 是否链接首页（默认 true）。
   * 嵌在用户中心等弹层内时建议传 false，避免在弹层后面导航导致用户迷失。
   */
  brandLinkEnabled?: boolean;
  /** 隐藏标价（积分商城等以积分兑换的场景，改由 actionArea 展示参考价） */
  hidePrice?: boolean;
}

/**
 * 平台图标组件
 * 每个平台 Logo 的视觉重量不同，需要单独调整大小以保持视觉平衡
 */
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
 * 产品详情全屏弹窗组件
 * 基于 Products Page.html 设计
 * 功能：
 * - 全屏从下滑入动画
 * - ESC 键关闭
 * - 锁定背景滚动
 * - 左右分栏布局
 */
export function ProductDrawer({
  isOpen,
  onClose,
  product,
  zIndexClassName = "z-[var(--z-modal)]",
  actionArea,
  brandLinkEnabled = true,
  hidePrice = false,
}: ProductDrawerProps) {
  const mounted = useMounted();
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [openAccordion, setOpenAccordion] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"description" | "ingredients" | "usage">(
    "description"
  );

  const mobileContentRef = useRef<HTMLDivElement>(null);
  const reduceMotion = usePrefersReducedMotion();
  // 与全站滚动锁统一管理；首次挂载即打开时需等 Portal 渲染后再圈定焦点
  useBodyScrollLock({ enabled: isOpen && Boolean(product), iosSafe: true });
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen && mounted && Boolean(product), onClose);
  // 无障碍关联 id（桌面/移动同组件渲染，useId 保证唯一）
  const a11yId = useId();

  // 嵌套弹层：返回键/返回手势先关闭本抽屉，再交给下层账户弹层
  useModalBackClose(isOpen && Boolean(product), onClose);

  // 切换 Tab 时重置滚动位置
  const handleTabChange = (tab: "description" | "ingredients" | "usage") => {
    setActiveTab(tab);
    if (mobileContentRef.current) {
      mobileContentRef.current.scrollTop = 0;
    }
  };

  // 手风琴切换
  const toggleAccordion = (id: string) => {
    setOpenAccordion(openAccordion === id ? null : id);
  };

  // 关闭时重置状态（渲染阶段同步，避免 effect 内 setState）
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setCurrentImageIndex(0);
      setOpenAccordion(null);
      setActiveTab("description");
    }
  }

  // 切换图片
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

  const brandLogo = (
    <div className="relative h-[28px] w-[100px]">
      <Image
        src="/NIHPLOD-logo.svg"
        alt="NIHPLOD Logo"
        fill
        className="object-contain"
        priority
      />
    </div>
  );

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && product && (
        <m.div
          key="product-drawer"
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.25 }}
          className={cn("fixed inset-0 flex items-center justify-center lg:p-6", zIndexClassName)}
          onClick={onClose}
        >
            {/* 遮罩层：随外层整体淡入，避免动画带动全屏 backdrop-filter 逐帧重算 */}
            <div className="absolute inset-0 bg-card lg:bg-brand-charcoal/25 lg:backdrop-blur-sm" />
            <m.div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={product.name}
              tabIndex={-1}
              className="relative flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-t-[28px] bg-transparent shadow-dialog outline-none lg:h-[min(700px,calc(100dvh_-_3rem))] lg:flex-row lg:rounded-[40px] lg:bg-dialog"
              initial={reduceMotion ? false : { opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { opacity: 0, scale: 0.95, y: 20, pointerEvents: "none" }}
              transition={{ duration: reduceMotion ? 0 : 0.4, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* 关闭按钮 */}
              <button
                type="button"
                onClick={onClose}
                className="absolute right-4 top-4 z-[220] hidden h-10 w-10 items-center justify-center rounded-full text-2xl font-light text-foreground transition-colors hover:bg-brand-charcoal/5 active:bg-brand-charcoal/10 lg:flex"
                aria-label="关闭"
              >
                &times;
              </button>

              {/* 手机端背景水印 */}
              <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden lg:hidden">
                <Image
                  src="/images/watermark-mobile.webp"
                  alt=""
                  fill
                  className="object-cover opacity-75 blur-[7.5px]"
                  sizes="100vw"
                />
              </div>

              {/* 手机端顶部栏（高度含顶部安全区，避免返回键/Logo 顶到状态栏） */}
              <div className="relative flex h-[calc(88px_+_env(safe-area-inset-top))] w-full flex-shrink-0 items-center justify-center pt-[env(safe-area-inset-top)] lg:hidden">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭"
                  className="absolute bottom-0 left-0 top-0 flex min-w-11 items-center justify-center px-4 py-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <ChevronLeft className="h-6 w-6 text-foreground" />
                </button>
                {brandLinkEnabled ? (
                  <Link href="/" className="flex items-center justify-center py-[30px]">
                    {brandLogo}
                  </Link>
                ) : (
                  <div className="flex items-center justify-center py-[30px]">{brandLogo}</div>
                )}
              </div>

              {/* 左侧 - 产品图片区域 */}
              <div className="relative mx-6 h-[50%] max-h-[45vh] w-[calc(100%-3rem)] flex-shrink-0 self-center overflow-hidden rounded-2xl lg:mx-0 lg:h-full lg:max-h-none lg:w-[45%] lg:self-auto lg:rounded-none">
                <AnimatePresence mode="wait">
                  {product.images[currentImageIndex] ? (
                    <m.div
                      key={currentImageIndex}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.3 }}
                      className="absolute inset-0"
                    >
                      <Image
                        src={product.images[currentImageIndex].url}
                        alt={product.images[currentImageIndex].alt || product.name}
                        fill
                        className="object-cover"
                        sizes="(max-width: 1024px) 100vw, 50vw"
                        quality={90}
                        priority
                      />
                    </m.div>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 bg-brand-surface-warm/70 text-brand-ink-soft/55">
                      <ShoppingBag className="h-8 w-8" strokeWidth={1.4} />
                      <span className="text-[12.5px] font-light">暂无图片</span>
                    </div>
                  )}
                </AnimatePresence>

                {/* 左右切换按钮 */}
                {product.images.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrevImage}
                      aria-label="上一张图片"
                      className="absolute left-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-card/75 text-brand-charcoal shadow-[0_1px_3px_rgba(23,62,85,0.12)] backdrop-blur-sm transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 lg:left-4 lg:h-10 lg:w-10"
                    >
                      <ChevronLeft className="h-4 w-4 lg:h-5 lg:w-5" strokeWidth={1.8} />
                    </button>
                    <button
                      type="button"
                      onClick={handleNextImage}
                      aria-label="下一张图片"
                      className="absolute right-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-card/75 text-brand-charcoal shadow-[0_1px_3px_rgba(23,62,85,0.12)] backdrop-blur-sm transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 lg:right-4 lg:h-10 lg:w-10"
                    >
                      <ChevronRight className="h-4 w-4 lg:h-5 lg:w-5" strokeWidth={1.8} />
                    </button>
                  </>
                )}

                {/* 图片指示器 */}
                {product.images.length > 1 && (
                  <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 lg:bottom-6">
                    {product.images.map((_, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => setCurrentImageIndex(index)}
                        aria-label={`第 ${index + 1} 张图片`}
                        aria-current={currentImageIndex === index ? "true" : undefined}
                        className="group flex h-11 w-6 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <span
                          className={cn(
                            "block h-[2px] rounded-full border-none shadow-[0_1px_3px_rgba(0,38,62,0.4)] transition-[width,background-color] duration-300",
                            currentImageIndex === index ? "w-5 bg-card" : "w-2 bg-card/60"
                          )}
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 右侧 - 产品信息区域 */}
              <div className="scrollbar-hide flex-1 overflow-hidden lg:overflow-y-auto lg:px-10 lg:py-10">
                {/* PC 端内容 */}
                <div className="hidden h-full lg:block">
                  <div className="max-w-none">
                    {/* 基本信息 */}
                    <section className="mb-7">
                      <h2 className="mb-2 text-[24px] font-medium leading-snug tracking-[0.01em] text-brand-charcoal">
                        {product.name}
                      </h2>
                      <div className="mb-3 text-[12px] font-light tracking-[0.02em] text-brand-ink-soft">
                        {[product.capacity ? `规格 ${product.capacity}` : null, "产地 法国"]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                      {!hidePrice && (
                        <div className="text-[20px] font-medium tabular-nums text-brand-charcoal">
                          {formatPrice(product.price)}
                        </div>
                      )}
                    </section>

                    {/* 描述 */}
                    <section className="mb-6">
                      <div
                        className="text-[14px] font-light leading-[1.9] text-brand-charcoal-light"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeHtml(product.description),
                        }}
                      />
                    </section>

                    {/* 小红书链接 */}
                    <section className="mb-6">
                      <XiaohongshuLink categoryName={product.category.name} />
                    </section>

                    {/* 折叠面板 */}
                    <section className="space-y-2.5">
                      {product.ingredients && (
                        <div className="rounded-[14px] bg-brand-surface-warm/45">
                          <button
                            type="button"
                            aria-expanded={openAccordion === "ingredients"}
                            onClick={() => toggleAccordion("ingredients")}
                            className="flex w-full cursor-pointer items-center justify-between px-4 py-3.5 text-left text-[14px] font-medium tracking-[0.01em] text-brand-charcoal"
                          >
                            <span>主要成分</span>
                            <span
                              className={cn(
                                "flex h-6 w-6 items-center justify-center rounded-full border border-brand-border/60 bg-white/75 text-[15px] font-light text-brand-ink-soft transition-transform duration-200",
                                openAccordion === "ingredients" && "rotate-45"
                              )}
                            >
                              +
                            </span>
                          </button>
                          <AnimatePresence initial={false}>
                            {openAccordion === "ingredients" && (
                              <m.div
                                initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { height: 0, opacity: 0, pointerEvents: "none" }}
                                transition={{ duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
                                className="overflow-hidden"
                              >
                                <div
                                  className="px-4 pb-4 text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light"
                                  dangerouslySetInnerHTML={{
                                    __html: sanitizeHtml(product.ingredients),
                                  }}
                                />
                              </m.div>
                            )}
                          </AnimatePresence>
                        </div>
                      )}

                      {product.usage && (
                        <div className="rounded-[14px] bg-brand-surface-warm/45">
                          <button
                            type="button"
                            aria-expanded={openAccordion === "usage"}
                            onClick={() => toggleAccordion("usage")}
                            className="flex w-full cursor-pointer items-center justify-between px-4 py-3.5 text-left text-[14px] font-medium tracking-[0.01em] text-brand-charcoal"
                          >
                            <span>使用方法</span>
                            <span
                              className={cn(
                                "flex h-6 w-6 items-center justify-center rounded-full border border-brand-border/60 bg-white/75 text-[15px] font-light text-brand-ink-soft transition-transform duration-200",
                                openAccordion === "usage" && "rotate-45"
                              )}
                            >
                              +
                            </span>
                          </button>
                          <AnimatePresence initial={false}>
                            {openAccordion === "usage" && (
                              <m.div
                                initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { height: 0, opacity: 0, pointerEvents: "none" }}
                                transition={{ duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
                                className="overflow-hidden"
                              >
                                <div
                                  className="px-4 pb-4 text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light"
                                  dangerouslySetInnerHTML={{
                                    __html: sanitizeHtml(product.usage),
                                  }}
                                />
                              </m.div>
                            )}
                          </AnimatePresence>
                        </div>
                      )}

                      {/* 官方旗舰店（传入 actionArea 时改为自定义操作区，如积分商城「兑换」） */}
                      <div className="pt-3">
                        {actionArea ?? (
                          <>
                            <div className="mb-4 text-[15px] font-semibold text-foreground">
                              官方旗舰店
                            </div>

                            <div className="flex flex-wrap items-center gap-4">
                              {product.purchaseLinks && product.purchaseLinks.length > 0 ? (
                                product.purchaseLinks.map((link) => (
                                  <a
                                    key={link.id}
                                    href={link.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="transition-opacity hover:opacity-60"
                                  >
                                    <PlatformIcon platform={link.platform} />
                                  </a>
                                ))
                              ) : (
                                <span className="text-[14px] text-muted-foreground">
                                  暂无购买链接
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </section>
                  </div>
                </div>

                {/* 手机端内容 */}
                <div
                  ref={mobileContentRef}
                  className="mt-3 flex h-[calc(100%-0.75rem)] flex-col overflow-y-auto rounded-t-[28px] bg-card/90 px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 shadow-[0_-4px_20px_rgba(23,62,85,0.06)] backdrop-blur-md [-ms-overflow-style:none] [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
                >
                  {/* 标题与规格 */}
                  <div className="mb-2 flex items-start justify-between gap-3">
                    <h2 className="text-[18px] font-medium leading-snug tracking-[0.01em] text-brand-charcoal">
                      {product.name}
                    </h2>
                    {product.capacity && (
                      <span className="mt-0.5 shrink-0 rounded-full bg-brand-surface-warm/65 px-2.5 py-0.5 text-[11.5px] font-light text-brand-ink-soft">
                        {product.capacity}
                      </span>
                    )}
                  </div>

                  {/* 价格与产地 */}
                  <div className="mb-4 flex items-center justify-between gap-3">
                    {!hidePrice ? (
                      <span className="text-[20px] font-medium tabular-nums text-brand-charcoal">
                        {formatPrice(product.price)}
                      </span>
                    ) : (
                      <span className="text-[12px] font-light text-brand-ink-soft">
                        {product.category.name}
                      </span>
                    )}
                    <span className="text-[11.5px] font-light text-brand-ink-soft">产地：法国</span>
                  </div>

                  {/* Tab 切换 */}
                  <div className="relative z-40 mb-4 shrink-0">
                    <div
                      role="tablist"
                      aria-label="产品信息"
                      className="flex h-10 items-center rounded-full bg-brand-surface-warm/70 p-1"
                    >
                      <button
                        type="button"
                        role="tab"
                        id={`${a11yId}-tab-description`}
                        aria-selected={activeTab === "description"}
                        aria-controls={`${a11yId}-panel-description`}
                        onClick={() => handleTabChange("description")}
                        className={cn(
                          "relative flex h-full flex-1 items-center justify-center whitespace-nowrap text-[12.5px] transition-colors duration-200",
                          activeTab === "description"
                            ? "text-brand-charcoal"
                            : "text-brand-ink-soft hover:text-brand-charcoal"
                        )}
                      >
                        <span
                          className={cn(
                            "rounded-full px-3 py-1.5",
                            activeTab === "description"
                              ? "bg-white/85 font-medium shadow-[0_1px_2px_rgba(23,62,85,0.08)]"
                              : "font-light"
                          )}
                        >
                          产品简介
                        </span>
                      </button>
                      {product.ingredients && (
                        <button
                          type="button"
                          role="tab"
                          id={`${a11yId}-tab-ingredients`}
                          aria-selected={activeTab === "ingredients"}
                          aria-controls={`${a11yId}-panel-ingredients`}
                          onClick={() => handleTabChange("ingredients")}
                          className={cn(
                            "relative flex h-full flex-1 items-center justify-center whitespace-nowrap text-[12.5px] transition-colors duration-200",
                            activeTab === "ingredients"
                              ? "text-brand-charcoal"
                              : "text-brand-ink-soft hover:text-brand-charcoal"
                          )}
                        >
                          <span
                            className={cn(
                              "rounded-full px-3 py-1.5",
                              activeTab === "ingredients"
                                ? "bg-white/85 font-medium shadow-[0_1px_2px_rgba(23,62,85,0.08)]"
                                : "font-light"
                            )}
                          >
                            主要成分
                          </span>
                        </button>
                      )}
                      {product.usage && (
                        <button
                          type="button"
                          role="tab"
                          id={`${a11yId}-tab-usage`}
                          aria-selected={activeTab === "usage"}
                          aria-controls={`${a11yId}-panel-usage`}
                          onClick={() => handleTabChange("usage")}
                          className={cn(
                            "relative flex h-full flex-1 items-center justify-center whitespace-nowrap text-[12.5px] transition-colors duration-200",
                            activeTab === "usage"
                              ? "text-brand-charcoal"
                              : "text-brand-ink-soft hover:text-brand-charcoal"
                          )}
                        >
                          <span
                            className={cn(
                              "rounded-full px-3 py-1.5",
                              activeTab === "usage"
                                ? "bg-white/85 font-medium shadow-[0_1px_2px_rgba(23,62,85,0.08)]"
                                : "font-light"
                            )}
                          >
                            使用方法
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Tab 内容（面板常驻，非激活用 hidden 隐藏，保证 aria-controls 引用有效） */}
                  <div className="flex-1">
                    <div
                      role="tabpanel"
                      id={`${a11yId}-panel-description`}
                      aria-labelledby={`${a11yId}-tab-description`}
                      hidden={activeTab !== "description"}
                    >
                      <div
                        className="mb-4 text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeHtml(product.description),
                        }}
                      />
                      <XiaohongshuLink categoryName={product.category.name} />
                    </div>
                    {product.ingredients && (
                      <div
                        role="tabpanel"
                        id={`${a11yId}-panel-ingredients`}
                        aria-labelledby={`${a11yId}-tab-ingredients`}
                        hidden={activeTab !== "ingredients"}
                      >
                        <div
                          className="text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light"
                          dangerouslySetInnerHTML={{
                            __html: sanitizeHtml(product.ingredients),
                          }}
                        />
                      </div>
                    )}
                    {product.usage && (
                      <div
                        role="tabpanel"
                        id={`${a11yId}-panel-usage`}
                        aria-labelledby={`${a11yId}-tab-usage`}
                        hidden={activeTab !== "usage"}
                      >
                        <div
                          className="text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light"
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(product.usage) }}
                        />
                      </div>
                    )}
                  </div>

                  {/* 购买渠道（第三方平台外链）；传入 actionArea 时改为自定义操作区 */}
                  <div className="mt-5">
                    {actionArea ?? (
                      <div className="flex flex-wrap gap-2">
                        {product.purchaseLinks &&
                          product.purchaseLinks.length > 0 &&
                          product.purchaseLinks.map((link) => (
                            <a
                              key={link.id}
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-[12px] text-foreground"
                            >
                              <PlatformIcon platform={link.platform} />
                              <span>{link.platform}</span>
                            </a>
                          ))}
                      </div>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="mt-7 text-center">
                    <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-brand-ink-soft/40">
                      &copy; {new Date().getFullYear()} NIHPLOD. All Rights Reserved.
                    </p>
                  </div>
                </div>
              </div>
            </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export type { ProductData, ProductDrawerProps };
