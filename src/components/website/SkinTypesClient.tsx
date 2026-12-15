"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SkinTypeData } from "@/lib/result-content";
import { SkinTypeModal } from "@/components/website/SkinTypeModal";
import { getFactionIcon } from "@/components/website/faction-icons";
import { getFactionTrait } from "@/config/faction-traits";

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
    <div className="flex items-center gap-[calc(var(--showcase-card-w)*0.02424)]">
      <span className="w-[calc(var(--showcase-card-w)*0.1091)] shrink-0 text-[calc(var(--showcase-card-w)*0.02045)] font-light tracking-[0.04em] text-muted-foreground">
        {label}
      </span>
      <span className="h-[calc(var(--showcase-card-w)*0.02121)] flex-1 overflow-hidden rounded-full bg-[#DCE8F3]">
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
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- step 仅依赖 types.length（稳定），此处按需忽略
  }, [selected, types.length]);

  const onCarouselTouchStart = (e: React.TouchEvent) => {
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onCarouselTouchEnd = (e: React.TouchEvent) => {
    const st = touchStartRef.current;
    touchStartRef.current = null;
    if (!st) return;
    const dx = e.changedTouches[0].clientX - st.x;
    const dy = e.changedTouches[0].clientY - st.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) {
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
              const blurPx = isShowcase
                ? ([0, 1.5, 3.5, 5.5, 8][abs] ?? 9)
                : ([0, 2.5, 4.5, 6.5, 9][abs] ?? 10);
              const veilOpacity = isShowcase
                ? ([0, 0.02, 0.1, 0.2, 0.3][abs] ?? 0.34)
                : ([0, 0.06, 0.14, 0.22, 0.3][abs] ?? 0.34);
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
                      ? "aspect-[660/372] w-[var(--showcase-card-w)] rounded-[calc(var(--showcase-card-w)*0.0606)] p-[calc(var(--showcase-card-w)*0.02424)]"
                      : "aspect-[16/10] w-[280px] rounded-2xl p-4 md:w-[500px] md:rounded-2xl md:p-5",
                  )}
                  style={{
                    transform,
                    opacity,
                    zIndex,
                    filter: isCenter ? "none" : `blur(${blurPx}px)`,
                    pointerEvents: interactive ? "auto" : "none",
                    visibility: hidden ? "hidden" : "visible",
                    transition:
                      "transform 500ms cubic-bezier(0.16,1,0.3,1), opacity 500ms cubic-bezier(0.16,1,0.3,1), filter 500ms cubic-bezier(0.16,1,0.3,1), border-color 300ms ease",
                    willChange: hidden ? "auto" : "transform, opacity, filter",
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
                      isShowcase ? "gap-[calc(var(--showcase-card-w)*0.0606)]" : "gap-3 md:gap-5",
                    )}
                  >
                    <div
                      className={cn(
                        "flex min-w-0 items-center justify-center",
                        isShowcase ? "w-[38%] flex-none" : "h-full flex-[4_1_0%]",
                      )}
                    >
                      <Image
                        src={`/images/character/${type.ipKey}/${type.ipKey}_female.webp`}
                        alt=""
                        width={180}
                        height={240}
                        loading="lazy"
                        fetchPriority={isCenter ? "high" : "auto"}
                        sizes={isShowcase ? "240px" : "184px"}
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
                          "inline-flex items-center font-sans font-light tracking-[0.02em] text-foreground",
                          isShowcase
                            ? "gap-[calc(var(--showcase-card-w)*0.01818)] text-[calc(var(--showcase-card-w)*0.04545)]"
                            : "gap-1.5 text-lg md:text-xl",
                        )}
                      >
                        <Icon
                          className={cn(
                            "shrink-0 text-muted-foreground",
                            isShowcase
                              ? "h-[calc(var(--showcase-card-w)*0.04242)] w-[calc(var(--showcase-card-w)*0.04242)]"
                              : "h-4 w-4 md:h-5 md:w-5",
                          )}
                          strokeWidth={1.5}
                        />
                        {type.typeName}
                      </h2>
                      <p
                        className={cn(
                          "transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                          isShowcase
                            ? "mt-[calc(var(--showcase-card-w)*0.02424)] line-clamp-3 max-w-[calc(var(--showcase-card-w)*0.42424)] font-light text-[calc(var(--showcase-card-w)*0.02424)] leading-[1.75] tracking-[0.02em] text-muted-foreground"
                            : "mt-2 line-clamp-2 font-light text-muted-foreground text-[12px] leading-[1.6] md:text-[13px]",
                        )}
                        style={{ opacity: isCenter ? 1 : 0 }}
                      >
                        {type.m1.persona}
                      </p>
                      {isShowcase && (
                        <div
                          className="mt-[calc(var(--showcase-card-w)*0.0303)] max-w-[calc(var(--showcase-card-w)*0.5091)] space-y-[calc(var(--showcase-card-w)*0.03333)] transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                          style={{ opacity: isCenter ? 1 : 0 }}
                        >
                          <TraitBar label="稳定程度" value={trait.stability} />
                          <TraitBar label="护肤焦虑" value={trait.anxiety} />
                        </div>
                      )}
                      <div
                        className={cn(
                          "inline-flex items-center font-light tracking-[0.12em] text-muted-foreground transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                          isShowcase
                            ? "mt-[calc(var(--showcase-card-w)*0.0303)] text-[calc(var(--showcase-card-w)*0.02121)]"
                            : "mt-3 text-xs md:text-[13px]",
                        )}
                        style={{ opacity: isCenter ? 1 : 0 }}
                      >
                        查看完整解读
                        <ArrowRight
                          className={cn(
                            "ml-1.5 transition-transform duration-300 group-hover:translate-x-0.5 motion-reduce:transition-none",
                            isShowcase
                              ? "h-[calc(var(--showcase-card-w)*0.02424)] w-[calc(var(--showcase-card-w)*0.02424)]"
                              : "h-3.5 w-3.5",
                          )}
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
                    "h-2 rounded-full transition-all duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent",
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
