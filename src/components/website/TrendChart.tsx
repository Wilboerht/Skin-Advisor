"use client";

import { useEffect, useId, useState } from "react";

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

/** 肌肤变化图（纯 SVG，无图表库依赖）：平滑曲线 + 渐变面积 + 网格刻度 + 最新评分摘要 */
export function TrendChart({
  trends,
  totalTests,
  label = "综合评分",
  hideSummary = false,
}: {
  trends: TrendsData;
  totalTests?: number;
  label?: string;
  /** PC 护肤档案：摘要由面板标题行承载，仅保留图表本体 */
  hideSummary?: boolean;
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
  // 高度含放大的轴字号：绘图区 = H - PAD_TOP - PAD_BOTTOM，需保持 144 左右不显扁
  const H = 216;
  // 左内边距需容纳放大的 Y 轴刻度"100 分"；底部留出与 X 轴日期的行距（避免两行文字相撞）
  const PAD_L = 104;
  const PAD_R = 24;
  const PAD_TOP = 24;
  const PAD_BOTTOM = 48;

  const scores = trends.scores;
  const n = scores.length;
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  // Y 域对齐到 10 的整倍并留余量，刻度才有"数据感"
  let lo = Math.max(0, Math.floor((min - 8) / 10) * 10);
  let hi = Math.min(100, Math.ceil((max + 8) / 10) * 10);
  if (hi - lo < 20) hi = Math.min(100, lo + 20);
  if (hi - lo < 20) lo = Math.max(0, hi - 20);

  const gridValues = [lo, Math.round((lo + hi) / 2 / 10) * 10, hi];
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

  const latest = scores[n - 1];
  const delta = n >= 2 ? latest - scores[n - 2] : 0;
  const latestDate = new Date(trends.dates[n - 1]).toLocaleDateString("zh-CN", {
    month: "numeric",
    day: "numeric",
  });

  const fmtDay = (d: string) =>
    new Date(d).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });

  // 首末跨年时，首点日期补充年份（避免"一年前的 9.08"与"今年的 9.08"混淆）
  const firstYear = new Date(trends.dates[0]).getFullYear();
  const crossYear = firstYear !== new Date(trends.dates[n - 1]).getFullYear();

  // 起点分数：绘图区水平基准线，直观表达"相对第一次测肤是改善还是回落"
  const baselineY = yOf(scores[0]);

  // 少于 2 个点无法构成趋势（曲线/面积无意义），不渲染（置于所有 hooks 之后，保证 hooks 调用顺序一致）
  if (n < 2) return null;

  return (
    <div>
      {/* 摘要：最新评分 + 测评日期 + 与上次差值（PC 档案由面板摘要行承载时可隐藏） */}
      {!hideSummary && (
      <>
      <div className="flex items-end justify-between mb-3">
        <div>
          <p className="text-[12px] tracking-[0.15em] text-muted-foreground font-light mb-1">
            最新{label}
          </p>
          <p className="text-3xl md:text-4xl font-sans font-light text-foreground leading-none">
            {latest}
            <span className="text-sm text-muted-foreground ml-1.5">分</span>
          </p>
          <p className="mt-1.5 text-[12px] text-muted-foreground font-light tracking-[0.08em]">
            {latestDate} 测
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          {delta !== 0 && (
            <span
              className={`text-[12px] font-light px-2.5 py-1 rounded-full ${
                Math.abs(delta) <= 2
                  ? "bg-brand-charcoal/[0.06] text-muted-foreground"
                  : delta > 0
                    ? "bg-brand-success/10 text-brand-success"
                    : "bg-brand-danger/10 text-brand-danger"
              }`}
            >
              较上次 {delta > 0 ? `+${delta}` : delta}
            </span>
          )}
          {typeof totalTests === "number" && totalTests > 0 && (
            <p className="text-[12px] text-muted-foreground font-light tracking-[0.08em]">
              累计测肤 {totalTests} 次
            </p>
          )}
        </div>
      </div>

      <p className="mb-2 min-h-5 text-[12px] font-light text-muted-foreground" aria-live="polite">
        {activePoint
          ? `${fmtDay(activePoint.date)} · ${activePoint.score} 分`
          : <span className="sm:hidden">点按数据点查看当日分数</span>}
      </p>
      </>
      )}

      {hideSummary && (
        <p className="mb-2 min-h-5 text-right text-[12px] font-light text-muted-foreground" aria-live="polite">
          {activePoint ? `${fmtDay(activePoint.date)} · ${activePoint.score} 分` : "点选数据点查看当日分数"}
        </p>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="group" aria-label={`近几次测肤${label}趋势`}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#335569" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#335569" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* 横向网格线 + 左侧刻度（最高刻度标注单位"分"，刻度自解释） */}
        {gridValues.map((v, idx) => (
          <g key={v}>
            <line
              x1={PAD_L}
              y1={yOf(v)}
              x2={W - PAD_R}
              y2={yOf(v)}
              stroke="#335569"
              strokeOpacity="0.08"
              strokeDasharray="3 5"
            />
            <text x={PAD_L - 10} y={yOf(v) + 9} textAnchor="end" fill="#4F6B7A" className="trend-chart-scale">
              {v}{idx === gridValues.length - 1 ? " 分" : ""}
            </text>
          </g>
        ))}

        {/* 起点基准线：相对首次测肤的参照，线上=改善、线下=回落（无文字标签，hover 提示） */}
        <line
          x1={PAD_L}
          y1={baselineY}
          x2={W - PAD_R}
          y2={baselineY}
          stroke="#335569"
          strokeOpacity="0.22"
          strokeDasharray="2 6"
          strokeWidth="1"
        >
          <title>起点 {scores[0]} 分</title>
        </line>

        {/* 面积 + 曲线 */}
        <path d={areaPath} fill={`url(#${gradientId})`} />
        <path
          d={linePath}
          fill="none"
          stroke="#335569"
          strokeWidth="2"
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
                className="cursor-pointer focus-visible:outline-none"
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
                  stroke="#335569"
                  strokeOpacity="0.25"
                  strokeDasharray="2 4"
                  pointerEvents="none"
                />
              )}
              {(isActive || isLatest) && (
                <circle cx={p.x} cy={p.y} r={isActive ? 11 : 9} fill="none" stroke="#335569" strokeOpacity={isActive ? 0.45 : 0.25} strokeWidth="1.5" />
              )}
              <circle
                cx={p.x}
                cy={p.y}
                r={isLatest || isActive ? 4.5 : 3}
                fill={isLatest || isActive ? "#335569" : "#FBF8F1"}
                stroke="#335569"
                strokeWidth="2"
                className="pointer-events-none"
              />
              {(isFirst || isLatest) && (
                <text
                  x={p.x}
                  y={H - 8}
                  textAnchor={isLatest ? "end" : "start"}
                  fontWeight={isLatest ? 600 : 400}
                  fill={isLatest ? "#335569" : "#4F6B7A"}
                  className="trend-chart-date"
                >
                  {crossYear && isFirst ? `${firstYear}.${fmtDay(p.date)}` : fmtDay(p.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
