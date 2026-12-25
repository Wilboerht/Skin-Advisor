"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { ArrowRight, ChevronRight, Headset, Loader2, NotebookPen, ScanFace, Search, ShieldCheck } from "lucide-react";

import { BookmarkShape } from "@/components/website/HomeFeatureCards";

const DESIGN_WIDTH = 430;
const DESIGN_HEIGHT = 716;
/** 卡片含倾斜后的实际纵向占用比例（手机 10.5%–91.5% / 平板 8%–94%），按此适配可裁掉画布多余留白 */
const PHONE_CONTENT_HEIGHT_RATIO = 0.81;
const TABLET_CONTENT_HEIGHT_RATIO = 0.86;
/** 适配后上下保留的呼吸空间比例 */
const CONTENT_SAFE_RATIO = 0.92;
/** 卡牌视觉中心位于画布 51% 处（略低于画布中心 1%），缩放后上移补偿使其在可视区居中 */
const CONTENT_CENTER_OFFSET = (0.51 - 0.5) * DESIGN_HEIGHT;
/** 高屏（宽度受限）时上下卡片向外展开的目标外边距与最大展开距离（设计稿单位，保证仍与中间卡保持层叠） */
const SPREAD_TARGET_GAP_PX = 20;
const MAX_SPREAD_DESIGN_PX: Record<"phone" | "tablet", number> = {
  phone: 112,
  tablet: 94,
};

interface HomeMobileHeroProps {
  onStartTest: () => void;
  onOpenProfile: () => void;
  onOpenAdvisor: () => void;
  /** 点击开始后等待限额/授权校验期间展示加载态 */
  isStarting?: boolean;
  /** 会话未就绪时点击专属顾问，等待登录态期间展示加载态 */
  isOpeningAdvisor?: boolean;
}

const titleClass =
  "block text-[30px] font-semibold leading-[1.12] tracking-[0.06em] text-brand-primary";

function MobileTab({
  className,
  icon,
  fill,
}: {
  className: string;
  icon: ReactNode;
  fill: string;
}) {
  return (
    <span aria-hidden="true" className={`absolute flex items-center justify-center ${className}`}>
      <BookmarkShape fill={fill} />
      <span className="relative z-10 flex -translate-y-[8px] items-center justify-center">{icon}</span>
    </span>
  );
}

export function HomeMobileHero({ onStartTest, onOpenProfile, onOpenAdvisor, isStarting = false, isOpeningAdvisor = false }: HomeMobileHeroProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [isScaled, setIsScaled] = useState(false);
  const [phoneBleed, setPhoneBleed] = useState(0);
  const [deckSpread, setDeckSpread] = useState(0);
  const [isPhoneLayout, setIsPhoneLayout] = useState(true);
  const [isCompactLandscape, setIsCompactLandscape] = useState(false);

  // 768–1023 半屏：以 430×716 手机设计稿为基准整体等比缩放，
  // 保持手机端三卡排列与倾斜角度不变；<768 维持手机原尺寸，≥1024 交给 PC 版
  // 使用 useLayoutEffect 在首帧绘制前完成缩放，避免 SSR 首帧原尺寸后再跳变
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    let raf = 0;
    const update = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const compactLandscape = width >= 640 && width < 1024 && width > height && height < 560;
      setIsCompactLandscape(compactLandscape);
      setIsPhoneLayout(width < 768);
      if (width >= 1024 || compactLandscape) {
        setIsScaled(false);
        setScale(1);
        setPhoneBleed(0);
        setDeckSpread(0);
        return;
      }
      // 用 clientWidth/clientHeight（布局尺寸）而非 getBoundingClientRect：
      // 首页入场动画会对 home-shell 做 0.98 缩放，getBoundingClientRect 会被动画污染导致比例偏小
      const viewportWidth = viewport.clientWidth;
      const viewportHeight = viewport.clientHeight;
      // 按卡牌实际占用区域（而非整张 716 画布）适配高度：短视口下卡牌保持更大，
      // 画布上下预留的空白由 overflow-hidden 裁掉，避免大面积留白
      const contentRatio = width < 768 ? PHONE_CONTENT_HEIGHT_RATIO : TABLET_CONTENT_HEIGHT_RATIO;
      const nextScale = Math.min(
        viewportWidth / DESIGN_WIDTH,
        (viewportHeight * CONTENT_SAFE_RATIO) / (DESIGN_HEIGHT * contentRatio),
        1.5
      );
      setIsScaled(true);
      setScale(nextScale);
      // 手机端让中间白卡延伸到屏幕右缘；半屏（768–1023）仍保持居中卡片
      setPhoneBleed(
        width < 768 && nextScale > 0
          ? Math.max(0, (viewportWidth / nextScale - DESIGN_WIDTH) / 2)
          : 0
      );
      // 高屏（宽度受限）时卡牌组按高度居中会留下较大上下空白：
      // 在保持与中间卡层叠的前提下，把上/下两张卡向外展开吃满多余高度
      const contentHeightPx = DESIGN_HEIGHT * contentRatio * nextScale;
      const naturalGap = Math.max(0, (viewportHeight - contentHeightPx) / 2);
      const neededSpreadCss = Math.max(0, naturalGap - SPREAD_TARGET_GAP_PX);
      const maxSpread = width < 768 ? MAX_SPREAD_DESIGN_PX.phone : MAX_SPREAD_DESIGN_PX.tablet;
      setDeckSpread(Math.min(maxSpread, neededSpreadCss / nextScale));
    };

    const scheduleUpdate = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        update();
      });
    };

    update();
    const observer = new ResizeObserver(scheduleUpdate);
    observer.observe(viewport);
    window.addEventListener("resize", scheduleUpdate);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, []);

  // 中间卡片左缘对齐顶部栏菜单图标右缘（16px 左边距 + 24px 图标宽 = 40px 视口坐标），右缘延伸至屏幕右缘。
  // 设计稿容器居中 + mx-auto 偏移（scale > 1 时）一并计入，保证各尺寸下都落在 40px 线上。
  const menuIconRight = 40;
  const designScale = scale > 0 ? scale : 1;
  const autoMargin = Math.max(0, (DESIGN_WIDTH * designScale - DESIGN_WIDTH) / 2);
  const boxLeft = phoneBleed * designScale + autoMargin;
  const centerLeft = isPhoneLayout
    ? (menuIconRight - boxLeft) / designScale
    : menuIconRight / designScale - phoneBleed;
  const centerWidth = isPhoneLayout
    ? DESIGN_WIDTH + phoneBleed - autoMargin / designScale - centerLeft
    : DESIGN_WIDTH + phoneBleed - centerLeft;

  if (isCompactLandscape) {
    return (
      <div className="relative flex flex-1 overflow-hidden pc:hidden">
        <div ref={viewportRef} className="relative z-10 mx-auto flex h-full w-full max-w-[980px] items-center gap-8 px-8">
          <div className="min-w-0 flex-1">
            <h1 className="text-[clamp(28px,4vw,38px)] font-bold leading-[1.16] tracking-[0.08em] text-brand-royal-soft">
              觉醒
              <span className="mt-1 block text-[clamp(18px,2.6vw,24px)] font-medium tracking-[0.06em] text-brand-primary">
                你的肌肤派系
              </span>
            </h1>
            <p className="mt-3 max-w-[360px] text-[13px] leading-[1.7] tracking-[0.02em] text-muted-foreground">
              获得专业的面部分析报告，你口袋里的专属护肤管家
            </p>
            <button
              type="button"
              onClick={onStartTest}
              disabled={isStarting}
              aria-busy={isStarting || undefined}
              aria-haspopup="dialog"
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-primary px-6 text-[14px] font-medium tracking-[0.04em] text-white transition-transform active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 focus-visible:ring-offset-2 cursor-pointer disabled:cursor-wait disabled:opacity-75"
            >
              {isStarting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在检查
                </>
              ) : (
                <>
                  开始测肤
                  <ArrowRight className="h-4 w-4" strokeWidth={1.8} />
                </>
              )}
            </button>
          </div>
          <div className="grid w-[45%] max-w-[380px] shrink-0 grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onStartTest}
              disabled={isStarting}
              aria-busy={isStarting || undefined}
              aria-label={isStarting ? "正在检查测肤资格" : "开始在线测肤"}
              aria-haspopup="dialog"
              className="col-span-2 flex min-h-[68px] items-center justify-between rounded-[22px] border border-white/70 bg-[#F4E9D7] px-5 text-left shadow-[0_10px_24px_-16px_rgba(70,64,45,0.16)] transition-transform active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 cursor-pointer disabled:cursor-wait disabled:opacity-75"
            >
              <span>
                <span className="block text-[20px] font-semibold tracking-[0.06em] text-brand-primary">在线测肤</span>
                <span className="mt-1 block text-[11px] tracking-[0.04em] text-brand-charcoal-light">
                  {isStarting ? "正在检查，请稍候…" : "AI 面部分析 · 专属报告"}
                </span>
              </span>
              {isStarting ? (
                <Loader2 className="h-7 w-7 animate-spin text-[#6B4A33]" />
              ) : (
                <ScanFace className="h-7 w-7 text-[#6B4A33]" strokeWidth={1.55} />
              )}
            </button>
            <button
              type="button"
              onClick={onOpenAdvisor}
              disabled={isOpeningAdvisor}
              aria-busy={isOpeningAdvisor || undefined}
              aria-label={isOpeningAdvisor ? "正在打开专属顾问" : "联系专属顾问"}
              aria-haspopup="dialog"
              className="flex min-h-[62px] flex-col justify-between rounded-[20px] border border-white/70 bg-[#C8D1DE] p-4 text-left shadow-[0_10px_24px_-16px_rgba(70,64,45,0.16)] transition-transform active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 cursor-pointer disabled:cursor-wait disabled:opacity-80"
            >
              {isOpeningAdvisor ? (
                <Loader2 className="h-5 w-5 animate-spin text-[#5A4440]" />
              ) : (
                <Headset className="h-5 w-5 text-[#5A4440]" strokeWidth={1.55} />
              )}
              <span className="mt-2 block text-[16px] font-semibold tracking-[0.04em] text-brand-primary">专属顾问</span>
            </button>
            <button
              type="button"
              onClick={onOpenProfile}
              aria-label="查看护肤档案"
              aria-haspopup="dialog"
              className="flex min-h-[62px] flex-col justify-between rounded-[20px] border border-white/70 bg-[#D4C5B3] p-4 text-left shadow-[0_10px_24px_-16px_rgba(70,64,45,0.13)] transition-transform active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 cursor-pointer"
            >
              <NotebookPen className="h-5 w-5 text-[#4C3A33]" strokeWidth={1.55} />
              <span className="mt-2 block text-[16px] font-semibold tracking-[0.04em] text-brand-primary">护肤档案</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 overflow-hidden pc:hidden">
      <h1 className="sr-only">觉醒你的肌肤派系</h1>
      <div ref={viewportRef} className="relative z-10 flex h-full w-full flex-1 items-center justify-center">
        <div
          className={isScaled ? "absolute left-1/2 top-1/2" : "relative h-full w-full"}
          style={
            isScaled
              ? {
                  width: DESIGN_WIDTH * scale,
                  height: DESIGN_HEIGHT * scale,
                  transform: `translate(-50%, calc(-50% - ${CONTENT_CENTER_OFFSET * scale}px))`,
                }
              : undefined
          }
        >
        <div
          className="relative mx-auto h-full w-full max-w-[430px]"
          style={
            isScaled
              ? {
                  width: DESIGN_WIDTH,
                  height: DESIGN_HEIGHT,
                  maxWidth: "none",
                  transform: `scale(${scale})`,
                  transformOrigin: "top left",
                }
              : undefined
          }
        >
        <button
          type="button"
          onClick={onOpenAdvisor}
          disabled={isOpeningAdvisor}
          aria-busy={isOpeningAdvisor || undefined}
          aria-label={isOpeningAdvisor ? "正在打开专属顾问" : "联系专属顾问"}
          aria-haspopup="dialog"
          className="absolute left-[36%] top-[17%] z-10 flex h-[28%] w-[85%] rotate-[16deg] flex-col justify-start rounded-[28px] border border-white/70 bg-[#C8D1DE] p-6 text-left shadow-[0_1px_2px_rgba(23,62,85,0.08),0_6px_14px_-8px_rgba(23,62,85,0.22)] transition-transform duration-200 active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 focus-visible:ring-offset-2 cursor-pointer disabled:cursor-wait disabled:opacity-80 md:top-[14.5%]"
          style={{ translate: `0 ${-deckSpread}px` }}
        >
          <div className="flex flex-col items-start">
            <div className="flex items-center gap-2.5">
              <span className={titleClass}>专属顾问</span>
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/45 text-[#4A5A6E]"
              >
                {isOpeningAdvisor ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.2} />
                ) : (
                  <ChevronRight className="h-5 w-5" strokeWidth={2.2} />
                )}
              </span>
            </div>
            <span className="mt-2 inline-flex items-center rounded-md bg-[#9BA9BE] px-2.5 py-1 text-[13px] font-medium tracking-[0.02em] text-white">
              # 专属解析
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenProfile}
          aria-label="查看护肤档案"
          aria-haspopup="dialog"
          className="absolute left-[36%] top-[57%] z-10 flex h-[28%] w-[85%] -rotate-[16deg] flex-col justify-end rounded-[28px] border border-white/70 bg-[#D4C5B3] p-6 text-left shadow-[0_1px_2px_rgba(23,62,85,0.09),0_7px_16px_-8px_rgba(23,62,85,0.23)] transition-transform duration-200 active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 focus-visible:ring-offset-2 cursor-pointer md:top-[59.5%]"
          style={{ translate: `0 ${deckSpread}px` }}
        >
          <div className="flex flex-col items-start">
            <span className="inline-flex items-center rounded-md bg-[#A49082] px-2.5 py-1 text-[13px] font-medium tracking-[0.02em] text-white">
              # 每日打卡
            </span>
            <div className="mt-2 flex items-center gap-2.5">
              <span className={titleClass}>护肤档案</span>
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/45 text-[#4C3A33]"
              >
                <ChevronRight className="h-5 w-5" strokeWidth={2.2} />
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onStartTest}
          disabled={isStarting}
          aria-busy={isStarting || undefined}
          aria-label={isStarting ? "正在检查测肤资格" : "开始在线测肤"}
          aria-haspopup="dialog"
          className="group absolute top-[33%] z-20 flex h-[36%] flex-col justify-between rounded-[28px] border border-white/70 bg-[#F4E9D7] p-6 text-left shadow-[0_1px_2px_rgba(23,62,85,0.1),0_8px_18px_-9px_rgba(23,62,85,0.25)] transition-transform duration-200 active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-royal/50 focus-visible:ring-offset-2 max-md:rounded-r-none cursor-pointer disabled:cursor-wait"
          style={{ left: `${centerLeft}px`, width: `${centerWidth}px` }}
        >
          <MobileTab
            className="-top-[32px] right-[9%] h-[130px] w-[86px] text-[#6B4A33]"
            icon={<ScanFace className="h-11 w-11" strokeWidth={2.25} />}
            fill="#E5C8B5"
          />
          <Image
            src="/images/jzp-eyebrow.png"
            alt="肌智派"
            width={256}
            height={156}
            className="mt-2 h-16 w-auto self-start object-contain"
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#CCAB9E] px-2.5 py-1 text-[14px] font-medium tracking-[0.02em] text-brand-primary">
              <Search className="h-4 w-4" strokeWidth={2.1} />
              派系鉴定
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5C8B5] px-2.5 py-1 text-[14px] font-medium tracking-[0.02em] text-brand-primary">
              <ShieldCheck className="h-4 w-4" strokeWidth={2.1} />
              专属测肤报告
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[32px] font-semibold leading-[1.12] tracking-[0.06em] text-[#1A1A1A]">
              在线测肤
            </span>
            <span
              aria-hidden="true"
              className="inline-flex min-h-[46px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-brand-charcoal/10 bg-white px-5 py-2.5 text-[14px] font-semibold tracking-[0.04em] text-brand-primary shadow-[0_4px_10px_rgba(23,62,85,0.16)]"
            >
              {isStarting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} />
                  正在检查
                </>
              ) : (
                <>
                  立即开始
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-active:translate-x-0 motion-reduce:transition-none" strokeWidth={2} />
                </>
              )}
            </span>
          </div>
        </button>
        </div>
        </div>
      </div>
    </div>
  );
}
