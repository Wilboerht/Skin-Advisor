"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { LoadingImage } from "@/components/ui/LoadingImage";
import { cn } from "@/lib/utils";
import type { SkinTypeData } from "@/lib/result-content";
import { SkinTypeModal } from "@/components/website/SkinTypeModal";
import { getFactionIcon } from "@/components/website/faction-icons";
import { getFactionTrait } from "@/config/faction-traits";
import { MODAL_HEADING_TEXT_CLASS } from "@/components/ui/modal-styles";

interface SkinTypesClientProps {
  types: SkinTypeData[];
  /** 透传给详情弹窗：分析等待期复用时隐藏"开始测肤"CTA */
  hideTestCTA?: boolean;
  /**
   * compact：手机/平板通用弹窗内的旧版紧凑形态（顶部 chip 导航）；
   * showcase：PC 设计稿 1.5 沉浸形态（箭头 + 圆点 + 画像进度条）。
   */
  variant?: "compact" | "showcase";
}

/** 环形偏移归一化：8 张卡对称排布，d ∈ [-4, 3] */
function offsetOf(i: number, activeIdx: number, total: number): number {
  let d = i - activeIdx;
  if (d > Math.floor(total / 2)) d -= total;
  if (d < -Math.floor(total / 2)) d += total;
  return d;
}

function TraitBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-14 shrink-0 text-[12px] leading-[1.7] tracking-[0.04em] text-brand-charcoal-light">
        {label}
      </span>
      <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#DCE8F3]">
        <span
          className="block h-full rounded-full bg-[#BFD7EC]"
          style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        />
      </span>
    </div>
  );
}

/**
 * SkinTypesClient — 肌智派派系轮播
 * - compact：紧凑卡 + chip 导航（平板/旧弹窗形态）
 * - showcase：PC 设计稿形态，中央大卡 + 左右箭头 + 圆点 + 稳定程度/护肤焦虑
 */
export function SkinTypesClient({
  types,
  hideTestCTA = false,
  variant = "compact",
}: SkinTypesClientProps) {
  const [selected, setSelected] = useState<SkinTypeData | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const dragMovedRef = useRef(false);
  const isShowcase = variant === "showcase";

  const step = (dir: 1 | -1) =>
    setActiveIdx((prev) => (prev + dir + types.length) % types.length);

  // 视口缩到移动端时自动关闭详情：组件被 display:none 隐藏后，
  // 弹窗状态与滚动锁会残留（看不见弹窗但整页无法滚动），必须在此释放
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (!e.matches) setSelected(null);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const closeDetail = () => setSelected(null);

  // 键盘 ←/→ 切换（详情弹窗打开时不响应）
  useEffect(() => {
    if (selected) return;
    const onKey = (e: KeyboardEvent) => {
      // 移动端紧凑轮播被隐藏（由弹层内的 SkinTypesClient 接管）；输入控件内不抢方向键
      if (window.innerWidth < 768) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- step 仅依赖 types.length（稳定），此处按需忽略
  }, [selected, types.length]);

  const onCarouselTouchStart = (e: React.TouchEvent) => {
    dragMovedRef.current = false;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onCarouselTouchEnd = (e: React.TouchEvent) => {
    const st = touchStartRef.current;
    touchStartRef.current = null;
    if (!st) return;
    const dx = e.changedTouches[0].clientX - st.x;
    const dy = e.changedTouches[0].clientY - st.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      dragMovedRef.current = true;
      step(dx < 0 ? 1 : -1);
    }
  };

  // 桌面鼠标拖拽：惰性指针捕获——仅当确认是拖拽（位移 > 8px）后才 capture，
  // 保证普通点击的 click 事件仍落在卡片按钮上（先捕获会导致点击被容器吞掉）
  const onCarouselPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return; // 触摸走 Touch 逻辑
    dragMovedRef.current = false;
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const onCarouselPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved && Math.abs(e.clientX - d.x) > 8) {
      d.moved = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch { /* 捕获失败不影响后续逻辑 */ }
    }
  };
  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || e.pointerId !== d.id) return;
    dragMovedRef.current = d.moved;
    if (d.moved) {
      // click 事件在 pointerup 后同步派发；异步清除避免拖拽结束后误吞下一次正常点击
      window.setTimeout(() => {
        dragMovedRef.current = false;
      }, 0);
    }
    if (cancelled) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      step(dx < 0 ? 1 : -1);
    }
  };

  return (
    <>
      {!isShowcase && (
        <div
          role="group"
          aria-label="派系导航"
          className="mb-8 mx-auto flex flex-wrap justify-center gap-2 md:max-w-[360px] lg:max-w-none"
        >
          {types.map((t, i) => {
            const active = i === activeIdx;
            const Icon = getFactionIcon(t.ipKey);
            return (
              <button
                key={t.route}
                type="button"
                onClick={() => setActiveIdx(i)}
                aria-pressed={active}
                className={cn(
                  "inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] tracking-[0.04em] transition-colors duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/30 focus-visible:ring-offset-2",
                  active
                    ? "border border-[var(--color-brand-charcoal-light)]/[0.3] bg-[var(--color-brand-charcoal-light)]/[0.06] text-[var(--color-brand-charcoal-light)] font-medium"
                    : "border border-transparent text-foreground/75 font-light hover:text-foreground/75 hover:bg-brand-charcoal/[0.03]"
                )}
              >
                <Icon aria-hidden="true" className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                {t.typeName}
              </button>
            );
          })}
        </div>
      )}

      <div
        className="relative w-full"
        style={
          isShowcase
            ? ({
                "--showcase-card-w": "clamp(420px, min(34.375vw, 61.11vh), 660px)",
                "--showcase-card-h": "calc(var(--showcase-card-w) * 0.563636)",
                "--fan-offset": "calc(var(--showcase-card-w) * 0.581818)",
              } as CSSProperties)
            : undefined
        }
      >
        {isShowcase && (
          <>
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="上一位派系"
              style={{ top: "calc(var(--showcase-card-h) / 2)" }}
              className="absolute left-6 z-40 flex h-12 w-12 -translate-y-1/2 cursor-pointer items-center justify-center text-white/90 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <svg viewBox="0 0 18 24" className="h-7 w-6" fill="currentColor" aria-hidden="true">
                <path d="M18 0 0 12l18 12V0Z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="下一位派系"
              style={{ top: "calc(var(--showcase-card-h) / 2)" }}
              className="absolute right-6 z-40 flex h-12 w-12 -translate-y-1/2 cursor-pointer items-center justify-center text-white/90 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <svg viewBox="0 0 18 24" className="h-7 w-6 rotate-180" fill="currentColor" aria-hidden="true">
                <path d="M18 0 0 12l18 12V0Z" />
              </svg>
            </button>
          </>
        )}

        <div
          className={cn(
            "relative w-full select-none overflow-hidden md:cursor-grab md:active:cursor-grabbing",
            isShowcase ? "px-[72px]" : "px-0",
          )}
          style={{
            WebkitMaskImage: "linear-gradient(to right, transparent, #000 6%, #000 94%, transparent)",
            maskImage: "linear-gradient(to right, transparent, #000 6%, #000 94%, transparent)",
          }}
          onTouchStart={onCarouselTouchStart}
          onTouchEnd={onCarouselTouchEnd}
          onPointerDown={onCarouselPointerDown}
          onPointerMove={onCarouselPointerMove}
          onPointerUp={(e) => finishPointerDrag(e, false)}
          onPointerCancel={(e) => finishPointerDrag(e, true)}
        >
          <div
            className={cn(
              "relative",
              isShowcase
                ? "h-[var(--showcase-card-h)]"
                : "h-[210px] md:h-[320px] [--fan-offset:130px] md:[--fan-offset:150px]",
            )}
          >
            {types.map((type, i) => {
              const d = offsetOf(i, activeIdx, types.length);
              const abs = Math.abs(d);
              const isCenter = abs === 0;
              const Icon = getFactionIcon(type.ipKey);
              const trait = getFactionTrait(type.ipKey);
              const scale = isShowcase
                ? ([1, 0.83, 0.64, 0.5, 0.38][abs] ?? 0.32)
                : ([1, 0.85, 0.7, 0.58, 0.45][abs] ?? 0.4);
              const opacity = isShowcase
                ? ([1, 0.92, 0, 0, 0][abs] ?? 0)
                : ([1, 0.78, 0.52, 0.32, 0.16][abs] ?? 0.12);
              const veilOpacity = isShowcase
                ? ([0, 0.08, 0.2, 0.32, 0.42][abs] ?? 0.46)
                : ([0, 0.1, 0.2, 0.3, 0.38][abs] ?? 0.42);
              const transform = `translate(calc(-50% + ${d} * var(--fan-offset)), -50%) scale(${scale})`;
              const zIndex = 10 - abs;
              const hidden = isShowcase ? abs >= 3 : abs >= 4;
              const interactive = !hidden && !(isShowcase && abs >= 2);

              return (
                <div
                  key={type.route}
                  aria-hidden={hidden}
                  className={cn(
                    "group absolute left-1/2 top-1/2 overflow-hidden border border-brand-charcoal/[0.12] bg-card text-left transition-[border-color] duration-300 hover:border-brand-charcoal/[0.22] motion-reduce:transition-none",
                    isShowcase
                      ? "aspect-[660/372] w-[var(--showcase-card-w)] rounded-[calc(var(--showcase-card-w)*0.0606)] px-[calc(var(--showcase-card-w)*0.0667)] py-[calc(var(--showcase-card-w)*0.0303)]"
                      : "aspect-[16/10] w-[280px] rounded-2xl p-4 md:w-[500px] md:rounded-2xl md:p-5",
                  )}
                  style={{
                    transform,
                    opacity,
                    zIndex,
                    pointerEvents: interactive ? "auto" : "none",
                    visibility: hidden ? "hidden" : "visible",
                    transition:
                      "transform 500ms cubic-bezier(0.16,1,0.3,1), opacity 500ms cubic-bezier(0.16,1,0.3,1), border-color 300ms ease",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (dragMovedRef.current) { dragMovedRef.current = false; return; }
                      if (isCenter) setSelected(type);
                      else setActiveIdx(i);
                    }}
                    aria-label={isCenter ? `${type.typeName}（查看详情）` : type.typeName}
                    tabIndex={isCenter ? 0 : -1}
                    className={cn(
                      "absolute inset-0 z-20 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/30",
                      isShowcase ? "rounded-[calc(var(--showcase-card-w)*0.0606)]" : "rounded-2xl",
                    )}
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-0 bg-card transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                      isShowcase ? "rounded-[calc(var(--showcase-card-w)*0.0606)]" : "rounded-2xl",
                    )}
                  >
                    {!isShowcase && (
                      <Icon
                        className="h-4 w-4 text-brand-ink-soft md:h-[18px] md:w-[18px]"
                        strokeWidth={1.5}
                      />
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-0 bg-card transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                      isShowcase ? "rounded-[calc(var(--showcase-card-w)*0.04545)]" : "rounded-2xl",
                    )}
                    style={{ opacity: isCenter ? 0 : veilOpacity }}
                  />

                  <div
                    className={cn(
                      "relative flex h-full items-center",
                      isShowcase ? "gap-[calc(var(--showcase-card-w)*0.04848)]" : "gap-3 md:gap-5",
                    )}
                  >
                    <div
                      className={cn(
                        "relative flex min-w-0 items-center justify-center",
                        isShowcase ? "w-[38%] flex-none" : "h-full flex-[4_1_0%]",
                      )}
                    >
                      <LoadingImage
                        src={`/images/character/${type.ipKey}/${type.ipKey}_female.webp`}
                        alt=""
                        width={180}
                        height={240}
                        loading="lazy"
                        fetchPriority={isCenter ? "high" : "auto"}
                        sizes={isShowcase ? "240px" : "184px"}
                        spinnerSize="sm"
                        className={cn(
                          "pointer-events-none h-auto w-full object-contain",
                          isShowcase ? "max-h-full max-w-[calc(var(--showcase-card-w)*0.3788)]" : "max-w-[112px] md:max-w-[184px]",
                        )}
                      />
                    </div>
                    <div
                      className={cn(
                        "min-w-0 transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                        isShowcase ? "flex-1" : "flex-[6_1_0%]",
                      )}
                      style={isShowcase ? { opacity: isCenter ? 1 : 0.35 } : undefined}
                    >
                      <h2
                        className={cn(
                          "inline-flex items-center font-sans",
                          isShowcase
                            ? `gap-2 ${MODAL_HEADING_TEXT_CLASS}`
                            : "gap-1.5 font-light text-lg tracking-[0.02em] text-foreground md:text-xl",
                        )}
                      >
                        <Icon
                          className={cn(
                            isShowcase
                              ? "h-5 w-5 shrink-0 text-brand-charcoal-light"
                              : "h-4 w-4 shrink-0 text-muted-foreground md:h-5 md:w-5",
                          )}
                          strokeWidth={1.5}
                        />
                        {type.typeName}
                      </h2>
                      <p
                        className={cn(
                          "transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                          isShowcase
                            ? "mt-2 line-clamp-3 max-w-[300px] text-[14px] leading-[1.9] text-brand-charcoal"
                            : "mt-2 line-clamp-2 font-light text-muted-foreground text-[12px] leading-[1.6] md:text-[13px]",
                        )}
                        style={{ opacity: isCenter ? 1 : 0 }}
                      >
                        {type.m1.persona}
                      </p>
                      {isShowcase && (
                        <div
                          className="mt-4 max-w-[300px] space-y-2.5 transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                          style={{ opacity: isCenter ? 1 : 0 }}
                        >
                          <TraitBar label="稳定程度" value={trait.stability} />
                          <TraitBar label="护肤焦虑" value={trait.anxiety} />
                        </div>
                      )}
                      <div
                        className={cn(
                          "inline-flex items-center tracking-[0.12em] transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                          isShowcase
                            ? "mt-4 text-[12px] leading-[1.7] text-brand-charcoal-light"
                            : "mt-3 text-xs font-light text-muted-foreground md:text-[13px]",
                        )}
                        style={{ opacity: isCenter ? 1 : 0 }}
                      >
                        查看完整解读
                        <ArrowRight
                          className="ml-1.5 h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {isShowcase && (
          <div className="mt-[calc(var(--showcase-card-h)*0.34)] flex items-center justify-center gap-2.5" role="tablist" aria-label="派系位置">
            {types.map((type, index) => {
              const active = index === activeIdx;
              return (
                <button
                  key={type.route}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={type.typeName}
                  onClick={() => setActiveIdx(index)}
                  className={cn(
                    "h-2 rounded-full transition-[width,background-color] duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent",
                    active ? "w-7 bg-white" : "w-2 bg-white/40 hover:bg-white/70",
                  )}
                />
              );
            })}
          </div>
        )}
      </div>

      <SkinTypeModal data={selected} onClose={closeDetail} hideTestCTA={hideTestCTA} />
    </>
  );
}
