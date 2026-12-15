"use client";

import { useState } from "react";
import { STATE_META, type DiaryEntry } from "@/components/website/DiaryTimeline";
import { isAutoDiaryEntry, parseClientDate } from "@/lib/diary-utils";

const TREND_DAYS = 30;

/** 状态 → 纵坐标档位（1 最差 → 5 最好） */
const STATE_LEVEL: Record<string, number> = {
  terrible: 1,
  bad: 2,
  normal: 3,
  good: 4,
  great: 5,
};

/**
 * CheckInTrend — 近 30 天打卡状态趋势（纯 SVG 色带图）
 * 每日一格按肌肤状态着色，缺卡日显示为浅色空位；
 * 让"肌肤变化"在测肤次数不足时也有每日数据可看。
 *
 * 数据完备性依赖：entries 为首屏分页（按日期倒序的最近 30 条），必然覆盖
 * 近 30 天窗口内的全部打卡；若调整父级 ENTRIES_PAGE_SIZE 或服务端排序需重新评估。
 */
export function CheckInTrend({ entries, todayStr }: { entries: DiaryEntry[]; todayStr: string }) {
  // 触屏上 SVG <title> 不可达：点按色带把该日「日期 + 状态」显示在标题行（再点取消）
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const dayMap = new Map<string, DiaryEntry>();
  for (const entry of entries) {
    if (isAutoDiaryEntry(entry)) continue;
    const day = entry.date.slice(0, 10);
    if (STATE_META[entry.skinState] && !dayMap.has(day)) dayMap.set(day, entry);
  }

  // 以 todayStr 快照（本地日历日的 UTC 零点）为基准向前推 30 天，保持纯渲染
  const base = parseClientDate(todayStr);
  // todayStr 非法时无法构建窗口（正常路径不会发生，防御性返回避免 days[0] 取空崩溃）
  if (!base) return null;
  const days: { dateStr: string; entry?: DiaryEntry }[] = [];
  for (let i = TREND_DAYS - 1; i >= 0; i--) {
    const dateStr = new Date(base.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    days.push({ dateStr, entry: dayMap.get(dateStr) });
  }

  const activeInfo = activeDay ? days.find((d) => d.dateStr === activeDay) ?? null : null;
  const activeMeta = activeInfo?.entry ? STATE_META[activeInfo.entry.skinState] : null;
  const activeIndex = activeDay ? days.findIndex((d) => d.dateStr === activeDay) : -1;
  const tabbableIndex = activeIndex >= 0 ? activeIndex : TREND_DAYS - 1;
  const toggleDay = (dateStr: string) => {
    setActiveDay((prev) => (prev === dateStr ? null : dateStr));
  };
  const focusDay = (index: number) => {
    const next = Math.max(0, Math.min(TREND_DAYS - 1, index));
    const dateStr = days[next].dateStr;
    setActiveDay(dateStr);
    window.requestAnimationFrame(() => {
      document.getElementById(`checkin-day-${dateStr}`)?.focus();
    });
  };

  const W = 640;
  const H = 92;
  const PAD_L = 4;
  const PAD_R = 4;
  const PAD_TOP = 8;
  const PAD_BOTTOM = 34;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_TOP - PAD_BOTTOM;
  const cellW = plotW / TREND_DAYS;
  const gap = Math.max(1.5, cellW * 0.18);
  const bw = cellW - gap;

  const fmtShort = (dateStr: string) => {
    const d = new Date(`${dateStr}T00:00:00.000Z`);
    return d.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric", timeZone: "UTC" });
  };

  const firstLabel = fmtShort(days[0].dateStr);
  const lastLabel = fmtShort(days[TREND_DAYS - 1].dateStr);

  return (
    <div>
      {/* 标题行由父级「打卡记录」区标题承载（近 30 天打卡计数 + 今日打卡 CTA），此处只留色带与图例；
          触屏点按的当日状态反馈保留，仅在选中时显示（再点取消） */}
      <p
        className="mb-2.5 min-h-5 text-right text-[12px] font-light"
        style={activeInfo && activeMeta ? { color: activeMeta.color } : undefined}
        aria-live="polite"
      >
        {activeInfo ? (
          `${fmtShort(activeInfo.dateStr)} · ${activeMeta ? activeMeta.label : "未打卡"}`
        ) : (
          <span className="sr-only">点选日期查看当日状态</span>
        )}
      </p>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="group" aria-label="近 30 天打卡状态趋势">
        {days.map(({ dateStr, entry }, i) => {
          const x = PAD_L + i * cellW;
          const meta = entry ? STATE_META[entry.skinState] : null;
          const level = entry ? STATE_LEVEL[entry.skinState] ?? 3 : 3;
          // 色带高度随状态档位变化（1 档最低 → 5 档最高），缺卡为浅色矮条
          const barH = entry ? (plotH * (1 + level)) / 6 : 4;
          const y = PAD_TOP + plotH - barH;
          return (
            <g key={dateStr}>
              {/* 热区：桌面 hover 提示 + 触屏点按选中（选中列加淡底色，标题行显示当日状态） */}
              <rect
                id={`checkin-day-${dateStr}`}
                x={x}
                y={PAD_TOP}
                width={cellW}
                height={plotH}
                fill={activeDay === dateStr ? "rgba(92,73,55,0.07)" : "transparent"}
                className="cursor-pointer outline-none focus-visible:stroke-brand-bronze focus-visible:stroke-2"
                role="button"
                tabIndex={i === tabbableIndex ? 0 : -1}
                aria-label={
                  entry
                    ? `${fmtShort(dateStr)} · ${meta ? meta.label : entry.skinState}`
                    : `${fmtShort(dateStr)} · 未打卡`
                }
                onClick={() => toggleDay(dateStr)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    focusDay((activeIndex >= 0 ? activeIndex : tabbableIndex) - 1);
                  } else if (event.key === "ArrowRight") {
                    event.preventDefault();
                    focusDay((activeIndex >= 0 ? activeIndex : tabbableIndex) + 1);
                  } else if (event.key === "Home") {
                    event.preventDefault();
                    focusDay(0);
                  } else if (event.key === "End") {
                    event.preventDefault();
                    focusDay(TREND_DAYS - 1);
                  } else if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    toggleDay(dateStr);
                  }
                }}
              >
                <title>
                  {entry
                    ? `${fmtShort(dateStr)} · ${meta ? meta.label : entry.skinState}`
                    : `${fmtShort(dateStr)} · 未打卡`}
                </title>
              </rect>
              {entry && meta ? (
                <rect
                  x={x + gap / 2}
                  y={y}
                  width={bw}
                  height={barH}
                  rx={Math.min(3, bw / 3)}
                  fill={meta.color}
                  fillOpacity={dateStr === todayStr ? 1 : 0.75}
                />
              ) : (
                <rect
                  x={x + gap / 2}
                  y={PAD_TOP + plotH - 4}
                  width={bw}
                  height={4}
                  rx={2}
                  fill="var(--color-brand-charcoal-light)"
                  fillOpacity={0.07}
                />
              )}
            </g>
          );
        })}

        <text x={PAD_L} y={H - 8} fill="var(--color-brand-ink-soft)" className="checkin-chart-date">
          {firstLabel}
        </text>
        <text x={W - PAD_R} y={H - 8} textAnchor="end" fill="var(--color-brand-ink-soft)" className="checkin-chart-date">
          {lastLabel}
        </text>
      </svg>

      {/* 图例：5 色点 + 两端语义词（中间档位由颜色深浅自然表达），未打卡以灰点示意 */}
      <div className="flex items-center justify-center gap-1.5 mt-2">
        <span className="text-[12px] text-muted-foreground font-light mr-0.5">很好</span>
        {(["great", "good", "normal", "bad", "terrible"] as const).map((key) => (
          <span
            key={key}
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: STATE_META[key].color }}
          />
        ))}
        <span className="text-[12px] text-muted-foreground font-light ml-0.5">很差</span>
        <span className="w-px h-3 bg-brand-charcoal/[0.1] mx-1.5" />
        <span className="w-2 h-2 rounded-full bg-brand-charcoal/10" />
        <span className="text-[12px] text-muted-foreground font-light">未打卡</span>
      </div>
      {/* 触屏没有 hover 提示，给出点按发现性引导（桌面端 <title> 提示已覆盖） */}
      <p className="md:hidden mt-1.5 text-center text-[12px] text-muted-foreground font-light">
        点按色带查看每日状态
      </p>
    </div>
  );
}

export default CheckInTrend;
