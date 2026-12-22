"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { STATE_META, type DiaryEntry } from "@/components/website/DiaryTimeline";
import { isAutoDiaryEntry, parseClientDate } from "@/lib/diary-utils";

const RANGE_OPTIONS = [7, 30] as const;
type CheckInRange = (typeof RANGE_OPTIONS)[number];

/**
 * CheckInTrend — 近 7 / 30 天打卡状态色格
 * 默认展示近 7 天（单行大格），可切换近 30 天；
 * 每日一格按肌肤状态着色，缺卡日显示为浅色空位。
 */
export function CheckInTrend({
  entries,
  todayStr,
  onCheckIn,
}: {
  entries: DiaryEntry[];
  todayStr: string;
  /** 点击今日未打卡格：直接打开当日打卡抽屉 */
  onCheckIn?: (existing: DiaryEntry | null, dateStr: string) => void;
}) {
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const [rangeDays, setRangeDays] = useState<CheckInRange>(7);
  const dayMap = new Map<string, DiaryEntry>();
  for (const entry of entries) {
    if (isAutoDiaryEntry(entry)) continue;
    const day = entry.date.slice(0, 10);
    if (STATE_META[entry.skinState] && !dayMap.has(day)) dayMap.set(day, entry);
  }

  // 以 todayStr 快照（本地日历日的 UTC 零点）为基准向前推，保持纯渲染
  const base = parseClientDate(todayStr);
  if (!base) return null;
  const days: { dateStr: string; entry?: DiaryEntry }[] = [];
  for (let i = rangeDays - 1; i >= 0; i--) {
    const dateStr = new Date(base.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    days.push({ dateStr, entry: dayMap.get(dateStr) });
  }

  const activeInfo = activeDay ? days.find((d) => d.dateStr === activeDay) ?? null : null;
  const activeMeta = activeInfo?.entry ? STATE_META[activeInfo.entry.skinState] : null;
  const activeIndex = activeDay ? days.findIndex((d) => d.dateStr === activeDay) : -1;
  const tabbableIndex = activeIndex >= 0 ? activeIndex : days.length - 1;
  const columns = rangeDays === 7 ? 7 : 10;

  const toggleDay = (dateStr: string) => {
    setActiveDay((prev) => (prev === dateStr ? null : dateStr));
  };

  const activateDay = (dateStr: string, entry?: DiaryEntry) => {
    if (!entry && dateStr === todayStr && onCheckIn) {
      setActiveDay(null);
      onCheckIn(null, dateStr);
      return;
    }
    toggleDay(dateStr);
  };

  const focusDay = (index: number) => {
    const next = Math.max(0, Math.min(days.length - 1, index));
    const dateStr = days[next].dateStr;
    setActiveDay(dateStr);
    window.requestAnimationFrame(() => {
      document.getElementById(`checkin-day-${dateStr}`)?.focus();
    });
  };

  const changeRange = (next: CheckInRange) => {
    if (next === rangeDays) return;
    setActiveDay(null);
    setRangeDays(next);
  };

  const fmtShort = (dateStr: string) => {
    const d = new Date(`${dateStr}T00:00:00.000Z`);
    return d.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric", timeZone: "UTC" });
  };

  const firstLabel = fmtShort(days[0].dateStr);
  const lastLabel = fmtShort(days[days.length - 1].dateStr);
  const recentCount = days.filter((d) => d.entry).length;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[11.5px] font-light tabular-nums tracking-[0.02em] text-brand-ink-soft/80">
          近 {rangeDays} 天 · {firstLabel} – {lastLabel}
        </p>
        <div
          role="group"
          aria-label="打卡记录时间范围"
          className="grid w-24 shrink-0 grid-cols-2 rounded-full bg-brand-surface-warm/60 p-0.5 ring-1 ring-brand-border/50"
        >
          {RANGE_OPTIONS.map((option) => {
            const selected = rangeDays === option;
            return (
              <button
                key={option}
                type="button"
                onClick={() => changeRange(option)}
                aria-pressed={selected}
                className={`inline-flex h-6 cursor-pointer items-center justify-center rounded-full text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 ${
                  selected
                    ? "bg-white font-medium text-brand-charcoal shadow-[0_1px_2px_rgba(23,62,85,0.08)]"
                    : "font-light text-brand-ink-soft hover:text-brand-charcoal"
                }`}
              >
                {option} 天
              </button>
            );
          })}
        </div>
      </div>

      <div
        className={`grid ${rangeDays === 7 ? "grid-cols-7 gap-2" : "grid-cols-10 gap-1.5"}`}
        role="group"
        aria-label={`近 ${rangeDays} 天打卡状态`}
      >
        {days.map(({ dateStr, entry }, i) => {
          const meta = entry ? STATE_META[entry.skinState] : null;
          const label = entry
            ? `${fmtShort(dateStr)} · ${meta ? meta.label : entry.skinState}`
            : `${fmtShort(dateStr)} · 未打卡`;
          const active = activeDay === dateStr;
          const quickCheckIn = !entry && dateStr === todayStr && Boolean(onCheckIn);
          const displayLabel = quickCheckIn ? `${label}，点击打卡` : label;
          return (
            <button
              key={dateStr}
              id={`checkin-day-${dateStr}`}
              type="button"
              tabIndex={i === tabbableIndex ? 0 : -1}
              aria-label={displayLabel}
              aria-pressed={active}
              aria-haspopup={quickCheckIn ? "dialog" : undefined}
              title={displayLabel}
              onClick={() => activateDay(dateStr, entry)}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  focusDay((activeIndex >= 0 ? activeIndex : tabbableIndex) - 1);
                } else if (event.key === "ArrowRight") {
                  event.preventDefault();
                  focusDay((activeIndex >= 0 ? activeIndex : tabbableIndex) + 1);
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  focusDay((activeIndex >= 0 ? activeIndex : tabbableIndex) - columns);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  focusDay((activeIndex >= 0 ? activeIndex : tabbableIndex) + columns);
                } else if (event.key === "Home") {
                  event.preventDefault();
                  focusDay(0);
                } else if (event.key === "End") {
                  event.preventDefault();
                  focusDay(days.length - 1);
                } else if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  activateDay(dateStr, entry);
                }
              }}
              className={`relative aspect-square w-full ${
                rangeDays === 7 ? "rounded-[10px]" : "rounded-[8px]"
              } outline-none transition-[transform,box-shadow,background-color] duration-150 focus-visible:ring-2 focus-visible:ring-brand-charcoal/35 cursor-pointer ${
                entry
                  ? "hover:scale-[1.05]"
                  : quickCheckIn
                    ? "bg-brand-charcoal/[0.07] ring-1 ring-inset ring-brand-charcoal/10 hover:bg-brand-charcoal/[0.12]"
                    : "bg-brand-charcoal/[0.07] hover:bg-brand-charcoal/[0.12]"
              } ${
                active
                  ? "scale-[1.04] ring-2 ring-brand-charcoal/40 ring-offset-2 ring-offset-transparent"
                  : ""
              }`}
              style={
                entry && meta
                  ? {
                        backgroundColor: meta.color,
                        opacity: dateStr === todayStr ? 1 : 0.82,
                    }
                  : undefined
              }
            >
              {quickCheckIn && (
                <Plus
                  aria-hidden="true"
                  className="absolute inset-0 m-auto h-3.5 w-3.5 text-brand-charcoal/30"
                  strokeWidth={1.8}
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="mr-0.5 text-[11.5px] font-light text-brand-ink-soft">很好</span>
            {(["great", "good", "normal", "bad", "terrible"] as const).map((key) => (
              <span
                key={key}
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: STATE_META[key].color }}
              />
            ))}
            <span className="ml-0.5 text-[11.5px] font-light text-brand-ink-soft">很差</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-brand-charcoal/10" />
            <span className="text-[11.5px] font-light text-brand-ink-soft">未打卡</span>
          </div>
        </div>
        <p
          className="shrink-0 text-[11.5px] font-light tabular-nums"
          style={activeInfo && activeMeta ? { color: activeMeta.color } : undefined}
          aria-live="polite"
        >
          {activeInfo ? (
            `${fmtShort(activeInfo.dateStr)} · ${activeMeta ? activeMeta.label : "未打卡"}`
          ) : (
            <span className="text-brand-ink-soft/80">
              已打卡{" "}
              <span className="font-normal text-brand-charcoal">{recentCount}</span> 天
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

export default CheckInTrend;
