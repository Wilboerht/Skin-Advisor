"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TrendMetric {
  key: string;
  label: string;
  values: (number | null)[];
}

export interface TrendsData {
  dates: string[];
  scores: number[];
  metrics?: TrendMetric[];
}

const TREND_LINE_COLOR = "#5B7CAE";
const TREND_LABEL_COLOR = "#173E55";

/** 肌肤变化图（纯 SVG，无图表库依赖）：平滑曲线 + 渐变面积 + 最新评分摘要 */
export function TrendChart({
  trends,
  label = "综合评分",
  filters,
}: {
  trends: TrendsData;
  totalTests?: number;
  label?: string;
  /** 筛选工具栏（指标下拉 + 时间范围），展示在摘要卡片顶部 */
  filters?: ReactNode;
}) {
  // 实例级唯一 ID，避免同页多图表实例的渐变 defs 互相覆盖
  const gradientId = `trendArea-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  // 触屏探索：点按/键盘选中数据点后，在图表上方展示当日日期与分数
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  // 切换时间范围/指标后重置选中点，避免旧索引指向新序列中的另一天
  useEffect(() => {
    setActiveIndex(null);
  }, [trends]);
  const W = 640;
  const H = 230;
  const PAD_L = 36;
  const PAD_R = 16;
  const PAD_TOP = 18;
  const PAD_BOTTOM = 34;

  const scores = trends.scores;
  const n = scores.length;
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  // Y 域按实际波动自适应收紧，避免分差小时曲线被压在底部、卡片显得过高
  const dataSpan = max - min;
  const domainPadding = Math.max(4, Math.round(dataSpan * 0.35));
  let lo = Math.max(0, Math.floor((min - domainPadding) / 5) * 5);
  let hi = Math.min(100, Math.ceil((max + domainPadding) / 5) * 5);
  if (hi - lo < 10) hi = Math.min(100, lo + 10);
  if (hi - lo < 10) lo = Math.max(0, hi - 10);

  const yOf = (v: number) => PAD_TOP + ((hi - v) / (hi - lo)) * (H - PAD_TOP - PAD_BOTTOM);

  // X 轴按真实时间距离映射：点间距 ∝ 天数差（"隔了 30 天"与"昨天测的"视觉间距不同）
  const times = trends.dates.map((d) => new Date(d).getTime());
  const tMin = Math.min(...times);
  const tMax = Math.max(...times);
  const tSpan = tMax - tMin;
  const xOf = (i: number) =>
    tSpan > 0 ? PAD_L + ((times[i] - tMin) / tSpan) * (W - PAD_L - PAD_R) : W / 2;

  const points = scores.map((score, i) => ({
    x: xOf(i),
    y: yOf(score),
    score,
    date: trends.dates[i],
  }));
  const safeActiveIndex = activeIndex !== null && activeIndex < n ? activeIndex : null;
  const activePoint = safeActiveIndex !== null ? points[safeActiveIndex] : null;

  // Catmull-Rom 平滑曲线
  const smoothPath = (pts: { x: number; y: number }[]): string => {
    if (pts.length < 2) return "";
    if (pts.length === 2) return `M ${pts[0].x},${pts[0].y} L ${pts[1].x},${pts[1].y}`;
    let d = `M ${pts[0].x},${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${c1x},${c1y} ${c2x},${c2y} ${p2.x},${p2.y}`;
    }
    return d;
  };

  const linePath = smoothPath(points);
  const areaPath = `${linePath} L ${points[n - 1].x},${H - PAD_BOTTOM} L ${points[0].x},${H - PAD_BOTTOM} Z`;
  const midValue = Math.round((hi + lo) / 2);
  const gridTicks = [
    { value: hi, label: hi },
    { value: midValue, label: midValue },
    { value: lo, label: lo },
  ];

  const latest = scores[n - 1];
  const delta = n >= 2 ? latest - scores[n - 2] : 0;
  const fmtDay = (d: string) =>
    new Date(d).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });

  // 首末跨年时，首点日期补充年份（避免"一年前的 9.08"与"今年的 9.08"混淆）
  const firstYear = new Date(trends.dates[0]).getFullYear();
  const crossYear = firstYear !== new Date(trends.dates[n - 1]).getFullYear();

  // 少于 2 个点无法构成趋势（曲线/面积无意义），不渲染（置于所有 hooks 之后，保证 hooks 调用顺序一致）
  if (n < 2) return null;

  return (
    <div className="overflow-hidden rounded-[18px] border border-brand-border/70 shadow-[0_1px_2px_rgba(23,62,85,0.06)]">
      {/* 顶部：筛选栏（暖色底） */}
      {filters && (
        <div className="border-b border-brand-border/45 bg-brand-surface-warm/55 p-4">
          {filters}
        </div>
      )}

      {/* 折线图 + 底部摘要框（浅白底） */}
      <div className="bg-white/45 px-3 pb-3 pt-3.5">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto outline-none" role="group" aria-label={`近几次测肤${label}趋势`}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={TREND_LINE_COLOR} stopOpacity="0.18" />
            <stop offset="55%" stopColor={TREND_LINE_COLOR} stopOpacity="0.05" />
            <stop offset="100%" stopColor={TREND_LINE_COLOR} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* 刻度参考线与分值刻度 */}
        {gridTicks.map((tick, index) => (
          <g key={tick.label}>
            <line
              x1={PAD_L}
              y1={yOf(tick.value)}
              x2={W - PAD_R}
              y2={yOf(tick.value)}
              stroke={TREND_LINE_COLOR}
              strokeOpacity={index === 2 ? 0.18 : 0.1}
              strokeDasharray={index === 2 ? undefined : "2 6"}
              pointerEvents="none"
            />
            <text
              x={PAD_L - 8}
              y={yOf(tick.value) + 1}
              textAnchor="end"
              dominantBaseline="middle"
              fill="var(--color-brand-ink-soft)"
              fontSize="20"
              opacity="0.72"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {/* 面积 + 曲线 */}
        <path d={areaPath} fill={`url(#${gradientId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={TREND_LINE_COLOR}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* 数据点 + 日期：只标注首末两端（时间范围），数值由 hover 提示与摘要区承载 */}
        {points.map((p, i) => {
          const isLatest = i === n - 1;
          const isFirst = i === 0;
          const isActive = safeActiveIndex === i;
          const isTabbable = isActive || (safeActiveIndex === null && isLatest);
          const focusPoint = (index: number) => {
            const next = Math.max(0, Math.min(n - 1, index));
            setActiveIndex(next);
            window.requestAnimationFrame(() => {
              document.getElementById(`${gradientId}-point-${next}`)?.focus();
            });
          };
          return (
            <g key={i}>
              {/* 透明热区：兼容 hover 与触屏点按；title 作为桌面原生提示 */}
              <circle
                id={`${gradientId}-point-${i}`}
                cx={p.x}
                cy={p.y}
                r={40}
                fill="transparent"
                role="button"
                tabIndex={isTabbable ? 0 : -1}
                aria-label={`${fmtDay(p.date)} · ${p.score} 分`}
                className="cursor-pointer outline-none focus:outline-none focus-visible:outline-none"
                style={{ outline: "none" }}
                onClick={() => setActiveIndex(isActive ? null : i)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    focusPoint((safeActiveIndex ?? i) - 1);
                  } else if (event.key === "ArrowRight") {
                    event.preventDefault();
                    focusPoint((safeActiveIndex ?? i) + 1);
                  } else if (event.key === "Home") {
                    event.preventDefault();
                    focusPoint(0);
                  } else if (event.key === "End") {
                    event.preventDefault();
                    focusPoint(n - 1);
                  } else if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setActiveIndex(isActive ? null : i);
                  }
                }}
              >
                <title>{`${fmtDay(p.date)} · ${p.score} 分`}</title>
              </circle>
              {/* 选中参考线 + 光环 */}
              {isActive && (
                <line
                  x1={p.x}
                  y1={PAD_TOP}
                  x2={p.x}
                  y2={H - PAD_BOTTOM}
                  stroke={TREND_LINE_COLOR}
                  strokeOpacity="0.25"
                  strokeDasharray="2 4"
                  pointerEvents="none"
                />
              )}
              {(isActive || isLatest) && (
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isActive ? 11 : 9.5}
                  fill={TREND_LINE_COLOR}
                  fillOpacity={isActive ? 0.16 : 0.12}
                  className="pointer-events-none"
                />
              )}
              {(isLatest || isActive || n <= 4) && (
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isLatest || isActive ? 5.5 : 3.4}
                  fill={isLatest || isActive ? TREND_LINE_COLOR : "#FBF8F1"}
                  stroke={isLatest || isActive ? "#FFFFFF" : TREND_LINE_COLOR}
                  strokeWidth="2.2"
                  className="pointer-events-none"
                />
              )}
              {(isFirst || isLatest) && (
                <text
                  x={p.x}
                  y={H - 8}
                  textAnchor={isLatest ? "end" : "start"}
                  fontWeight={isLatest ? 600 : 400}
                  fill={isLatest ? TREND_LABEL_COLOR : "var(--color-brand-ink-soft)"}
                  className="trend-chart-date"
                >
                  {crossYear && isFirst ? `${firstYear}.${fmtDay(p.date)}` : fmtDay(p.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

        {/* 最新/选中指标摘要胶囊 */}
        <div className="mt-2.5 flex items-center justify-between gap-3 rounded-full border border-brand-bronze/15 bg-brand-selected/70 py-2.5 pl-4 pr-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_1px_2px_rgba(23,62,85,0.04)]">
          <p
            className="min-w-0 truncate text-[11.5px] font-light tracking-[0.03em] text-brand-ink-soft"
            aria-live="polite"
          >
            {activePoint ? `${fmtDay(activePoint.date)} 测` : `最新${label}`}
          </p>
          <div className="flex shrink-0 items-center gap-2.5">
            <span className="text-[16px] font-semibold leading-none tabular-nums tracking-[0.01em] text-brand-primary">
              {activePoint ? activePoint.score : latest} 分
            </span>
            {!activePoint && delta !== 0 && (
              <>
                <span aria-hidden="true" className="h-3.5 w-px bg-brand-bronze/20" />
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 text-[11.5px] font-normal leading-none tabular-nums",
                    Math.abs(delta) <= 2
                      ? "text-brand-ink-soft"
                      : delta > 0
                        ? "text-brand-success"
                        : "text-brand-danger",
                  )}
                >
                  {delta > 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                  ) : (
                    <TrendingDown className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                  )}
                  较上次 {delta > 0 ? `+${delta}` : delta}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
