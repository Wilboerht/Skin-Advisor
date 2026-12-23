"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Angry,
  CalendarCheck,
  ChevronRight,
  Frown,
  Laugh,
  Loader2,
  Meh,
  Pencil,
  ScanFace,
  Smile,
  Trash2,
} from "lucide-react";
import {
  getHistoryFactionAccent,
  type HistorySession,
} from "@/components/website/TestHistoryList";
import { localDateStr } from "@/lib/local-date";
import { isAutoDiaryEntry, isDiaryDateInRange, parseClientDate } from "@/lib/diary-utils";

/**
 * DiaryTimeline — 护肤历程时间线（PRD v1.5）
 * 合并两类事件按日分组倒序：日记打卡 + 测肤里程碑；
 * 空日期不渲染，今天置顶，默认只展开最近有记录的三天 + "加载更早"。
 * 同日既有测肤又有其自动生成的日记条目时，隐藏自动日记卡避免重复展示。
 */

export interface DiaryEntry {
  id: string;
  date: string; // ISO，UTC 零点，表示客户端本地日历日
  skinState: string;
  tags?: string[] | null;
  note?: string | null;
  /** 测肤自动生成条目的来源会话（可跳转对应报告）；手动打卡为空 */
  sessionId?: string | null;
  /** manual=手动打卡；auto=测肤自动记录（旧数据可能缺失，回退备注前缀判断） */
  source?: "manual" | "auto" | string | null;
}

export const STATE_META: Record<string, { label: string; color: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }> = {
  great: { label: "很好", color: "var(--color-state-great)", icon: Laugh },
  good: { label: "不错", color: "var(--color-state-good)", icon: Smile },
  normal: { label: "一般", color: "var(--color-state-normal)", icon: Meh },
  bad: { label: "较差", color: "var(--color-state-bad)", icon: Frown },
  terrible: { label: "很差", color: "var(--color-state-terrible)", icon: Angry },
};

const RECENT_GROUPS = 3;

type TimelineEvent =
  | { kind: "diary"; entry: DiaryEntry }
  | { kind: "test"; test: HistorySession };

interface DayGroup {
  dateStr: string;
  events: TimelineEvent[];
}

interface DiaryTimelineProps {
  entries: DiaryEntry[];
  tests: HistorySession[];
  loading: boolean;
  /** "今天"快照（YYYY-MM-DD，父级在弹层打开时刷新），避免渲染期调用 new Date() */
  todayStr: string;
  /** 打开打卡弹层：existing 为 null 新建（dateStr 目标日期），非 null 编辑该日记录 */
  onCheckIn?: (existing: DiaryEntry | null, dateStr: string) => void;
  /** 删除指定日记条目（时间线卡片删除入口） */
  onDeleteEntry?: (entry: DiaryEntry) => void;
  /** 正在删除的条目 id（禁用态/加载提示） */
  deletingId?: string | null;
  /** 服务端还有更早的测肤记录未拉取（分页未拉完） */
  hasMoreTests?: boolean;
  /** 正在分页拉取更早的测肤记录 */
  testsLoadingMore?: boolean;
  /** 请求加载更早的测肤记录（追加到 tests） */
  onLoadMoreTests?: () => void;
  /** 服务端还有更早的日记记录未拉取（分页未拉完） */
  hasMoreEntries?: boolean;
  /** 正在分页拉取更早的日记记录 */
  entriesLoadingMore?: boolean;
  /** 请求加载更早的日记记录（追加到 entries） */
  onLoadMoreEntries?: () => void;
  /** 日记列表刷新（如打卡保存）后自增，用于收起"近 30 天"折叠态 */
  refreshKey?: number;
  /** 今日打卡 CTA 已由面板「打卡记录」区标题承载时置 true：今日引导只留文字提示，避免同屏重复 CTA */
  hideTodayCta?: boolean;
  /** 仅展示测肤记录（打卡已由独立的「打卡记录」区承载） */
  testsOnly?: boolean;
}

export function DiaryTimeline({
  entries,
  tests,
  loading,
  todayStr,
  onCheckIn,
  onDeleteEntry,
  deletingId,
  hasMoreTests = false,
  testsLoadingMore = false,
  onLoadMoreTests,
  hasMoreEntries = false,
  entriesLoadingMore = false,
  onLoadMoreEntries,
  refreshKey,
  hideTodayCta = false,
  testsOnly = false,
}: DiaryTimelineProps) {
  const [showAll, setShowAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // 打卡保存/刷新日记后回到"近 30 天"折叠态；
  // 追加分页（entries 尾部新增）不重置展开态
  useEffect(() => {
    setShowAll(false);
  }, [refreshKey]);

  // 删除确认 3s 未操作自动复原，避免误触后一直停留在确认态
  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = setTimeout(() => setConfirmDeleteId(null), 3000);
    return () => clearTimeout(timer);
  }, [confirmDeleteId]);

  const groups = useMemo<DayGroup[]>(() => {
    const byDay = new Map<string, TimelineEvent[]>();
    if (!testsOnly) {
      for (const entry of entries) {
        const day = entry.date.slice(0, 10);
        byDay.set(day, [...(byDay.get(day) ?? []), { kind: "diary", entry }]);
      }
    }
    for (const test of tests) {
      const day = localDateStr(new Date(test.completedAt));
      byDay.set(day, [...(byDay.get(day) ?? []), { kind: "test", test }]);
    }
    // 时间线模式：今天永远置顶（即使无事件，用于"今天还没记录"引导态）；
    // 仅测肤模式：只展示确有测肤记录的日期
    if (!testsOnly && !byDay.has(todayStr)) byDay.set(todayStr, []);
    return Array.from(byDay.entries())
      .map(([dateStr, events]) => ({ dateStr, events }))
      .sort((a, b) => b.dateStr.localeCompare(a.dateStr));
  }, [entries, tests, todayStr, testsOnly]);

  // 默认只展开「最近有记录的三天」（今天组恒显示——无论是否有事件），其余收起由"加载更早"展开
  const visibleGroups = showAll
    ? groups
    : groups
        .filter((g) => g.dateStr === todayStr || g.events.length > 0)
        .slice(0, RECENT_GROUPS);
  const hiddenCount = groups.length - visibleGroups.length;
  const hasAnyEvent = testsOnly ? tests.length > 0 : entries.length > 0 || tests.length > 0;

  if (loading) {
    return (
      <div role="status" aria-live="polite">
        <span className="sr-only">护肤记录加载中</span>
        {testsOnly ? (
          <div aria-hidden="true" className="animate-pulse space-y-4 pt-1">
            <div className="h-3 w-20 rounded-full bg-brand-charcoal/[0.07]" />
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex gap-3 md:gap-4">
                <div className="relative w-10 shrink-0 pt-3">
                  <span className="absolute bottom-[-16px] left-1/2 top-[38px] w-px -translate-x-1/2 bg-brand-charcoal/[0.07] last:hidden" />
                  <div className="relative z-10 mx-auto h-4 w-8 rounded-full bg-brand-charcoal/[0.07]" />
                </div>
                <div className="flex flex-1 items-center gap-3 rounded-[16px] border border-brand-border/60 bg-brand-surface-warm/55 px-3 py-2.5">
                  <div className="h-8 w-8 shrink-0 rounded-full bg-white/75" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="h-3 w-2/5 rounded-full bg-brand-charcoal/[0.07]" />
                    <div className="h-2.5 w-1/2 rounded-full bg-brand-charcoal/[0.05]" />
                  </div>
                  <div className="h-8 w-8 shrink-0 rounded-full bg-white/70" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div aria-hidden="true" className="animate-pulse space-y-4 pt-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex gap-4">
                <div className="w-7 shrink-0">
                  <div className="h-5 w-5 mx-auto rounded-md bg-brand-charcoal/[0.08]" />
                </div>
                <div className="flex-1 space-y-2 py-1">
                  <div className="h-3 w-2/5 rounded-full bg-brand-charcoal/[0.06]" />
                  <div className="h-3 w-4/5 rounded-full bg-brand-charcoal/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  const dayOf = (dateStr: string) => String(parseInt(dateStr.slice(8, 10), 10));
  const monthLabelOf = (dateStr: string) =>
    `${dateStr.slice(0, 4)} 年 ${parseInt(dateStr.slice(5, 7), 10)} 月`;
  const canBackfill = (dateStr: string) => {
    const d = parseClientDate(dateStr);
    const today = parseClientDate(todayStr);
    return !!d && !!today && isDiaryDateInRange(d, today);
  };

  return (
    <div>
      {!hasAnyEvent && (
        /* 空态引导：无框居中（与左列"解锁引导"同一种样式语言，全站弹层一致）；
           min-h 撑起时间线区域高度，提示文字在区域内垂直居中 */
        <div className="mb-6 flex min-h-[180px] flex-col items-center justify-center rounded-[18px] bg-brand-surface-warm/55 px-4 py-7 text-center">
          <p className="mb-3.5 text-[13px] font-light leading-[1.8] tracking-[0.03em] text-brand-ink-soft">
            {testsOnly
              ? "完成一次测肤后，这里会自动生成测肤记录"
              : "完成一次测肤后，这里会自动生成你的护肤记录"}
          </p>
          <div className="flex items-center justify-center gap-2">
            <Link
              href="/questions"
              className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-brand-border/55 bg-white/50 px-3.5 text-[12px] font-normal text-brand-ink-soft/85 transition-colors hover:border-brand-charcoal/15 hover:bg-white/75 hover:text-brand-charcoal active:scale-[0.98]"
            >
              去测肤
              <ChevronRight className="h-3.5 w-3.5 text-brand-ink-soft/70" strokeWidth={1.8} />
            </Link>
            {!testsOnly && onCheckIn && (
              <button
                type="button"
                onClick={() => onCheckIn(null, todayStr)}
                className="inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98]"
              >
                <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
                今日打卡
              </button>
            )}
          </div>
        </div>
      )}

      {hasAnyEvent && visibleGroups.map((group, gi) => {
        const isToday = group.dateStr === todayStr;
        const month = group.dateStr.slice(0, 7);
        const hasTest = group.events.some((e) => e.kind === "test");
        // 同日既有测肤又有其自动生成的日记条目时，隐藏自动日记卡，避免同一次测肤重复展示；
        // 当日无测肤事件时自动日记卡正常展示（如历史认领补建的条目）
        const visibleEvents = group.events.filter(
          (e) => e.kind === "test" || !isAutoDiaryEntry(e.entry) || !hasTest
        );
        // 当日的日记条目（含被隐藏的自动条目）：补打卡/打卡入口据此决定是新建还是接管编辑
        const dayDiaryEntry =
          group.events.flatMap((e) => (e.kind === "diary" ? [e.entry] : []))[0] ?? null;
        // 仅"手动打卡"算已记录：测肤自动生成的条目对用户不算打卡（时间线上也与测肤事件去重隐藏），
        // 未手动打卡时入口应显示"记录/补打卡"，点击以新建打卡覆盖自动条目
        const manualDiaryEntry =
          dayDiaryEntry && !isAutoDiaryEntry(dayDiaryEntry) ? dayDiaryEntry : null;
        // 当日测肤最高分（用于手动打卡卡片的同日对照提示）
        const dayScores = group.events
          .flatMap((e) => (e.kind === "test" ? [e.test] : []))
          .map((t) => t.analysisResult?.faceAnalysis?.overallScore)
          .filter((s): s is number => typeof s === "number" && s > 0);
        const maxDayScore = dayScores.length > 0 ? Math.max(...dayScores) : null;
        // 跨月时插入月份分隔行（纯函数判定，不依赖渲染期可变状态）
        const monthDivider =
          gi === 0 || visibleGroups[gi - 1].dateStr.slice(0, 7) !== month
            ? monthLabelOf(group.dateStr)
            : null;

        return (
          <div key={group.dateStr}>
            {monthDivider && (
              <div className="mb-3 mt-4 first:mt-0">
                <span className="px-1 text-[12px] font-light tracking-[0.06em] text-brand-ink-soft">
                  {monthDivider}
                </span>
              </div>
            )}
            <div className="flex gap-3 md:gap-4">
              {/* 左轴：日号（极简，无星期）；今天以「今日」字面标注 */}
              <div className={`relative w-10 shrink-0 text-center ${testsOnly ? "pt-3" : "pt-0.5"}`}>
                {testsOnly && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 left-1/2 top-[38px] w-px -translate-x-1/2 bg-brand-charcoal/[0.14]"
                  />
                )}
                <div
                  className={`relative z-10 font-sans leading-tight ${
                    testsOnly ? "text-[14px]" : "text-base"
                  } ${isToday ? "font-medium text-brand-charcoal" : "font-normal text-brand-ink-soft"}`}
                >
                  {isToday ? "今日" : `${dayOf(group.dateStr)}日`}
                </div>
              </div>

              {/* 右侧事件列：测肤记录用卡片承载；混合时间线保持细竖线串联 */}
              <div
                className={
                  testsOnly
                    ? "relative min-w-0 flex-1 space-y-2.5 pb-5"
                    : "relative flex-1 border-l border-brand-charcoal/[0.14] pl-5 pb-6 space-y-4"
                }
              >
                {/* 今日打卡引导：今天没有任何事件时展示完整引导盒；有测肤等事件但无日记时补一条打卡入口 */}
                {!testsOnly && isToday && !visibleEvents.some((e) => e.kind === "diary") && (
                  visibleEvents.length === 0 ? (
                    <div className="relative">
                      <span className="absolute -left-[24.5px] top-1 w-2 h-2 rounded-full border-2 border-dashed border-brand-charcoal/25 bg-card" />
                      {hideTodayCta ? (
                        /* 打卡 CTA 由「打卡记录」区标题承载：此处仅留文字提示，避免同屏重复入口 */
                        <span className="text-[14px] text-muted-foreground font-light">
                          今天还没有记录
                        </span>
                      ) : (
                      <div className="flex items-center gap-3">
                        <span className="flex-1 text-[14px] text-muted-foreground font-light">
                          今天还没有记录
                        </span>
                        {onCheckIn && (
                          <button
                            type="button"
                            onClick={() => onCheckIn(null, todayStr)}
                            className="shrink-0 inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-full bg-[var(--color-brand-charcoal-light)] text-white text-[12px] font-medium tracking-[0.05em] transition-colors hover:bg-brand-primary active:opacity-80 cursor-pointer"
                          >
                            <CalendarCheck className="w-3.5 h-3.5" strokeWidth={1.8} />
                            今日打卡
                          </button>
                        )}
                        <Link
                          href="/questions"
                          className="shrink-0 inline-flex items-center gap-1 h-8 px-1 text-[12px] text-muted-foreground transition-colors hover:text-foreground"
                        >
                          去测肤
                          <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.8} />
                        </Link>
                      </div>
                      )}
                    </div>
                  ) : (
                    onCheckIn && !hideTodayCta && (
                      <div className="relative">
                        <span className="absolute -left-[24.5px] top-1 w-2 h-2 rounded-full border-2 border-dashed border-brand-charcoal/25 bg-card" />
                        <button
                          type="button"
                          onClick={() => onCheckIn(manualDiaryEntry, todayStr)}
                          className="inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-full bg-[var(--color-brand-charcoal-light)] text-white text-[12px] font-medium tracking-[0.05em] transition-colors hover:bg-brand-primary active:opacity-80 cursor-pointer"
                        >
                          {manualDiaryEntry ? (
                            <>
                              <Pencil className="w-3 h-3" strokeWidth={1.8} />
                              编辑今日记录
                            </>
                          ) : (
                            <>
                              <CalendarCheck className="w-3.5 h-3.5" strokeWidth={1.8} />
                              今日打卡
                            </>
                          )}
                        </button>
                      </div>
                    )
                  )
                )}

                {/* 补打卡：过去的空日期（写入窗口内）提供补录入口，错过不再永久断档。
                    当日已有被隐藏的测肤自动条目时改为编辑入口，避免 upsert 静默覆盖 */}
                {!testsOnly &&
                  !isToday &&
                  !visibleEvents.some((e) => e.kind === "diary") &&
                  onCheckIn &&
                  canBackfill(group.dateStr) && (
                    <div className="relative">
                      <span className="absolute -left-[24.5px] top-1 w-2 h-2 rounded-full border-2 border-dashed border-brand-charcoal/25 bg-card" />
                      <button
                        type="button"
                        onClick={() => onCheckIn(manualDiaryEntry, group.dateStr)}
                        className="text-left text-[12px] text-muted-foreground font-light hover:text-foreground transition-colors cursor-pointer"
                      >
                        {manualDiaryEntry ? "编辑记录 →" : "补打卡 →"}
                      </button>
                    </div>
                  )}

                {visibleEvents.map((ev, i) => {
                  if (ev.kind === "diary") {
                    const meta = STATE_META[ev.entry.skinState] ?? STATE_META.normal;
                    const Icon = meta.icon;
                    const auto = isAutoDiaryEntry(ev.entry);
                    // 测肤自动条目带会话 id 时可跳转对应报告（同日已显示测肤里程碑时本卡会被隐藏，互不冲突）
                    const autoReportUrl = auto && ev.entry.sessionId ? `/reports/${ev.entry.sessionId}?skipCover=1` : null;
                    // 正文右侧留白按实际操作按钮数决定：自动条目只有删除一个按钮时不必留满 64px；
                    // 删除确认态按钮组更宽，单独加宽避免文字被压
                    const showEditAction = !!onCheckIn && (isToday || canBackfill(group.dateStr));
                    const showDeleteAction = !!onDeleteEntry;
                    const actionCount = (showEditAction ? 1 : 0) + (showDeleteAction ? 1 : 0);
                    const contentPadClass =
                      confirmDeleteId === ev.entry.id
                        ? "pr-32"
                        : actionCount >= 2
                          ? "pr-16"
                          : actionCount === 1
                            ? "pr-10"
                            : "";
                    return (
                      <div key={`d-${ev.entry.id}-${i}`} className="relative group">
                        <span
                          className="absolute -left-[24.5px] top-1 w-2 h-2 rounded-full border-2 border-card"
                          style={{ backgroundColor: meta.color }}
                        />
                        {/* 操作按钮：移动端常显（无 hover 可依赖），桌面端悬浮行尾显现；行内不占位（极简）。
                            编辑限写入窗口内（补录语义）；删除不受窗口限制（含历史数据，隐私诉求），与 DELETE 接口口径一致 */}
                        <div className="absolute right-0 -top-0.5 flex items-center gap-0.5 lg:hidden lg:group-hover:flex lg:group-focus-within:flex">
                          {showEditAction && (
                            <button
                              type="button"
                              onClick={() => onCheckIn?.(ev.entry, group.dateStr)}
                              aria-label={isToday ? "编辑今日记录" : "编辑记录"}
                              className="w-8 h-8 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-brand-charcoal/[0.05] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" strokeWidth={1.8} />
                            </button>
                          )}
                          {showDeleteAction && (confirmDeleteId === ev.entry.id ? (
                            <span className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingId === ev.entry.id}
                                onClick={() => onDeleteEntry?.(ev.entry)}
                                className="h-8 px-3 flex items-center rounded-full bg-brand-danger/10 text-brand-danger text-[12px] font-light tracking-[0.05em] disabled:opacity-50 cursor-pointer"
                              >
                                确认删除
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-8 px-3 flex items-center rounded-full text-foreground/75 text-[12px] font-light hover:bg-brand-charcoal/[0.05] cursor-pointer"
                              >
                                取消
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(ev.entry.id)}
                              aria-label="删除记录"
                              className="w-8 h-8 flex items-center justify-center rounded-full text-muted-foreground hover:text-brand-danger hover:bg-brand-danger/[0.06] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.8} />
                            </button>
                          ))}
                        </div>

                        {/* 事件内容：平铺直叙，无卡片边框与底色 */}
                        {autoReportUrl ? (
                          <Link href={autoReportUrl} className={`block ${contentPadClass}`}>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="flex items-center gap-1 text-[12px] font-medium" style={{ color: meta.color }}>
                                <Icon className="w-3.5 h-3.5" strokeWidth={1.8} />
                                {meta.label}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-[12px] text-muted-foreground group-hover:text-foreground transition-colors">
                                查看报告
                                <ChevronRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                              </span>
                            </div>
                            {ev.entry.note && (
                              <p className="mt-1 text-[14px] text-brand-charcoal/75 font-light leading-[1.8] tracking-[0.06em]">
                                {ev.entry.note}
                              </p>
                            )}
                          </Link>
                        ) : (
                          <div className={contentPadClass}>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="flex items-center gap-1 text-[12px] font-medium" style={{ color: meta.color }}>
                                <Icon className="w-3.5 h-3.5" strokeWidth={1.8} />
                                {meta.label}
                              </span>
                              {ev.entry.tags?.map((tag) => (
                                <span
                                  key={tag}
                                  className="text-[12px] text-muted-foreground"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                            {ev.entry.note && (
                              <p className="mt-1 text-[14px] text-brand-charcoal/75 font-light leading-[1.8] tracking-[0.06em]">
                                {ev.entry.note}
                              </p>
                            )}
                            {/* 同日冲突提示：手动打卡与测肤评分同屏时，补一句客观评分帮助对照 */}
                            {!auto && maxDayScore != null && (
                              <p className="mt-1 text-[12px] text-muted-foreground font-light">
                                同日测肤 {maxDayScore} 分
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  }

                  // 测肤里程碑：测肤模式用卡片 + 大分数建立视觉重心；混合时间线保持去卡片化
                  const result = ev.test.analysisResult;
                  const score = result?.faceAnalysis?.overallScore;
                  const skinType = result?.skinProfile?.typeLabel || result?.skinType?.typeLabel;
                  const accent = getHistoryFactionAccent(ev.test);
                  if (testsOnly) {
                    const hasScore = score != null && score > 0;
                    const scoreTone = !hasScore
                      ? "bg-white/75 text-brand-charcoal/70"
                      : score >= 80
                        ? "bg-brand-success/15 text-brand-success"
                        : score >= 60
                          ? "bg-brand-warning/20 text-brand-bronze-dark"
                          : "bg-brand-danger/10 text-brand-danger";
                    const testTime = new Date(ev.test.completedAt).toLocaleTimeString("zh-CN", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    });
                    return (
                      <Link
                        key={`t-${ev.test.sessionId}-${i}`}
                        href={`/reports/${ev.test.sessionId}?skipCover=1`}
                        className="group relative flex items-center justify-between gap-3 overflow-hidden rounded-[20px] bg-brand-surface-warm/65 px-4 py-3.5 transition-colors hover:bg-brand-surface-warm"
                      >
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-3.5 left-0 w-[3px] rounded-r-full"
                          style={{ backgroundColor: accent ?? "var(--color-brand-border)" }}
                        />
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accent ? "" : scoreTone}`}
                            style={
                              accent
                                ? {
                                    backgroundColor: `color-mix(in srgb, ${accent} 20%, #FBF8F1)`,
                                    color: `color-mix(in srgb, ${accent} 34%, #173E55)`,
                                  }
                                : undefined
                            }
                          >
                            <ScanFace className="h-4 w-4" strokeWidth={1.7} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-normal leading-[1.45] text-brand-charcoal">
                              {skinType || "肌肤分析"}
                            </p>
                            <p className="mt-0.5 text-[11.5px] font-light tabular-nums text-brand-ink-soft">
                              {testTime}
                            </p>
                          </div>
                          {hasScore && (
                            <p className="flex shrink-0 items-baseline gap-0.5">
                              <span className="text-[22px] font-medium leading-none tabular-nums tracking-[-0.01em] text-brand-charcoal">
                                {score}
                              </span>
                              <span className="text-[11px] font-light text-brand-ink-soft">分</span>
                            </p>
                          )}
                          <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft/75 transition-colors group-hover:border-brand-charcoal/35 group-hover:text-brand-charcoal">
                            <ChevronRight className="size-3.5" strokeWidth={1.8} />
                          </span>
                        </div>
                      </Link>
                    );
                  }
                  return (
                    <div key={`t-${ev.test.sessionId}-${i}`} className="relative">
                      <span
                        className="absolute -left-[24.5px] top-1 h-2 w-2 rounded-full border-2 border-card"
                        style={{ backgroundColor: accent ?? "var(--color-brand-charcoal-light)" }}
                      />
                      <Link
                        href={`/reports/${ev.test.sessionId}?skipCover=1`}
                        className="group flex items-center gap-2 pr-4"
                      >
                        <span className="text-[12px] font-medium text-foreground">完成测肤</span>
                        {skinType && (
                          <span
                            className="truncate text-[12px] font-light text-muted-foreground"
                            style={accent ? { color: `color-mix(in srgb, ${accent} 34%, #173E55)` } : undefined}
                          >
                            {skinType}
                          </span>
                        )}
                        {score != null && score > 0 && (
                          <span className="text-[12px] text-muted-foreground font-light shrink-0">{score} 分</span>
                        )}
                        <ChevronRight className="w-3 h-3 shrink-0 text-muted-foreground group-hover:text-muted-foreground group-hover:translate-x-0.5 transition-[color,transform] motion-reduce:transition-none motion-reduce:group-hover:translate-x-0" />
                      </Link>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}

      {(hiddenCount > 0 || hasMoreTests || (!testsOnly && hasMoreEntries)) && (
        <button
          type="button"
          onClick={() => {
            if (hiddenCount > 0 || hasMoreTests || (!testsOnly && hasMoreEntries)) {
              setShowAll(true);
            }
            onLoadMoreTests?.();
            if (!testsOnly) onLoadMoreEntries?.();
          }}
          disabled={testsLoadingMore || (!testsOnly && entriesLoadingMore)}
          className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-brand-border/70 bg-white/45 text-[12px] font-normal tracking-[0.02em] text-brand-charcoal-light transition-colors hover:border-brand-charcoal/20 hover:bg-white/70 hover:text-brand-charcoal disabled:cursor-wait disabled:opacity-60"
        >
          {(testsLoadingMore || (!testsOnly && entriesLoadingMore)) && (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          )}
          {hiddenCount > 0 ? `加载更早的记录（还有 ${hiddenCount} 天）` : "加载更早的记录"}
        </button>
      )}
    </div>
  );
}
