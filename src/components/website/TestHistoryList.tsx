"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Clock, ScanFace } from "lucide-react";
import { getFactionAccent } from "@/components/website/faction-icons";

/**
 * TestHistoryList — 测肤记录列表（含数据拉取与分页）
 * 使用方：账户弹层「护肤档案」面板（DiaryPanel）的测肤记录视图
 * 数据源：/api/advisor/history（分页、排除冷层归档）
 * 条目按天分组：日期分组头 + 时间 · 肤质 · 分数（颜色与时间线状态点同源），点击进入报告详情
 */

export interface HistoryAnalysisResult {
  faceAnalysis?: { overallScore?: number; skinAge?: number };
  skinProfile?: {
    type?: string;
    typeLabel?: string;
    persona?: string;
    concerns?: string[];
    skinAge?: number;
  };
  skinType?: { type?: string; typeLabel?: string };
  persona?: string;
  concerns?: string[];
}

export interface HistorySession {
  sessionId: string;
  completedAt: string;
  expiresAt?: string | null;
  analysisResult?: HistoryAnalysisResult;
}

/** 从测肤记录中解析派系主色，用于记录卡片和标题的派系色彩标识 */
export function getHistoryFactionAccent(session: HistorySession): string | null {
  const result = session.analysisResult;
  const persona = result?.persona || result?.skinProfile?.persona;
  if (persona) return getFactionAccent(persona);
  const raw = result?.skinProfile?.type || result?.skinType?.type || result?.skinProfile?.typeLabel || result?.skinType?.typeLabel;
  if (!raw) return null;
  const value = raw.toLowerCase();
  if (/sensitive|敏感/.test(value)) return getFactionAccent("sensitive");
  if (/combination|mixed|combo|混合/.test(value)) return getFactionAccent("combination");
  if (/dry|干/.test(value)) return getFactionAccent("desert");
  if (/oily|油/.test(value)) return getFactionAccent("oily");
  if (/normal|中性|正常/.test(value)) return getFactionAccent("guardian");
  return null;
}

interface TestHistoryListProps {
  /** 传入时显示内置标题栏（标题 + 共 N 条）；模态框场景可不传（模态框自带标题） */
  title?: string;
  pageSize?: number;
  /** 提供非空首屏数据时跳过初始拉取（需与 pageSize 对齐），避免重复请求同一接口 */
  initialSessions?: HistorySession[];
  /** 首屏数据对应的服务端总条数（配合 initialSessions 使用） */
  initialTotal?: number;
  /** 初始页码（配合父级保留翻页位置） */
  initialPage?: number;
  /** 翻页回调（父级保存当前位置，重新进入时恢复） */
  onPageChange?: (page: number) => void;
  /** 每次数据加载完成后回调 */
  onDataChange?: (sessions: HistorySession[], total: number) => void;
  /** 401 登录态过期：由父级关闭弹层并打开登录引导 */
  onRequestLogin?: () => void;
}

export function TestHistoryList({
  title,
  pageSize = 10,
  initialSessions,
  initialTotal = 0,
  initialPage,
  onPageChange,
  onDataChange,
  onRequestLogin,
}: TestHistoryListProps) {
  const hasInitial = !!initialSessions && initialSessions.length > 0;
  const [history, setHistory] = useState<HistorySession[]>(initialSessions ?? []);
  const [loading, setLoading] = useState(!hasInitial);
  const [error, setError] = useState(false);
  const [authExpired, setAuthExpired] = useState(false);
  const [page, setPage] = useState(initialPage ?? 1);
  const [totalPages, setTotalPages] = useState(initialTotal > 0 ? Math.ceil(initialTotal / pageSize) : 0);
  const [total, setTotal] = useState(initialTotal);
  // 请求时序守卫：快速翻页/重试时丢弃晚到的旧响应，避免旧页数据覆盖新页
  const requestSeqRef = useRef(0);
  // 同步防抖锁：双击（同一帧内两次 click，state 尚未来得及禁用按钮）只放行一次翻页
  const busyRef = useRef(false);

  const fetchHistory = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    busyRef.current = true;
    setLoading(true);
    setError(false);
    setAuthExpired(false);
    try {
      const res = await fetch(`/api/advisor/history?page=${page}&limit=${pageSize}&lite=1`, {
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401) {
        if (seq === requestSeqRef.current) setAuthExpired(true);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (seq !== requestSeqRef.current) return; // 已被更新的请求取代，丢弃本次结果
      const sessions: HistorySession[] = data.history ?? [];
      const totalCount: number = data.pagination?.total || 0;
      const pages: number = data.pagination?.totalPages || 0;
      setHistory(sessions);
      setTotalPages(pages);
      setTotal(totalCount);
      onDataChange?.(sessions, totalCount);
      // 页码越界自愈（如末页记录被删后停留在空页）：回退到最后一页
      if (sessions.length === 0 && pages > 0 && page > pages) {
        setPage(pages);
      }
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      console.error("History fetch error:", e);
      setError(true);
    } finally {
      if (seq === requestSeqRef.current) {
        busyRef.current = false;
        setLoading(false);
      }
    }
  }, [page, pageSize, onDataChange]);

  // 卸载时作废在途请求，避免晚到响应写回已卸载组件
  useEffect(() => () => { requestSeqRef.current += 1; }, []);

  useEffect(() => {
    // 已提供首屏数据：跳过初始拉取，避免与父级（DiaryPanel 时间线）重复请求
    if (hasInitial) return;
    fetchHistory();
  }, [fetchHistory, hasInitial]);

  useEffect(() => {
    onPageChange?.(page);
  }, [page, onPageChange]);

  const dayGroups: Array<{
    key: string;
    dayLabel: string;
    monthKey: string;
    monthLabel: string;
    sessions: HistorySession[];
  }> = [];
  for (const session of history) {
    const date = new Date(session.completedAt);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const key = `${year}-${month}-${date.getDate()}`;
    const last = dayGroups[dayGroups.length - 1];
    if (last && last.key === key) {
      last.sessions.push(session);
    } else {
      dayGroups.push({
        key,
        dayLabel: `${date.getDate()}日`,
        monthKey: `${year}-${month}`,
        monthLabel: `${year} 年 ${month} 月`,
        sessions: [session],
      });
    }
  }

  return (
    <div>
      {title && (
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-[15px] font-medium text-brand-charcoal">{title}</h3>
          {total > 0 && (
            <span className="text-[12px] font-light tabular-nums text-brand-ink-soft">
              共 {total} 条
            </span>
          )}
        </div>
      )}

      {loading ? (
        <div aria-hidden="true" className="animate-pulse space-y-4 pt-1">
          <div className="h-3 w-24 rounded-full bg-white/65" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-3 md:gap-4">
              <div className="w-10 shrink-0 pt-3">
                <div className="mx-auto h-4 w-8 rounded-full bg-brand-charcoal/[0.07]" />
              </div>
              <div className="flex flex-1 items-center gap-3 rounded-[16px] border border-brand-border/50 bg-brand-surface-warm/45 px-3 py-2.5">
                <div className="h-8 w-8 shrink-0 rounded-full bg-white/70" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3 w-2/5 rounded-full bg-brand-charcoal/[0.07]" />
                  <div className="h-2.5 w-1/2 rounded-full bg-brand-charcoal/[0.05]" />
                </div>
                <div className="h-8 w-8 shrink-0 rounded-full bg-white/65" />
              </div>
            </div>
          ))}
        </div>
      ) : authExpired ? (
        <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 rounded-[18px] bg-brand-surface-warm/50 px-4 py-8 text-center">
          <p className="text-[12.5px] font-light leading-relaxed text-brand-ink-soft">
            登录状态已过期，请重新登录后查看
          </p>
          <button
            type="button"
            onClick={() => onRequestLogin?.()}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-brand-border/70 bg-white/65 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-white active:scale-[0.98] cursor-pointer"
          >
            重新登录
          </button>
        </div>
      ) : error ? (
        <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 rounded-[18px] bg-brand-surface-warm/50 px-4 py-8 text-center">
          <p className="text-[12.5px] font-light leading-relaxed text-brand-ink-soft">
            测肤记录加载失败，请检查网络后重试
          </p>
          <button
            type="button"
            onClick={() => {
              if (!busyRef.current) fetchHistory();
            }}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-brand-border/70 bg-white/65 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-white active:scale-[0.98] cursor-pointer"
          >
            重新加载
          </button>
        </div>
      ) : history.length === 0 ? (
        <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-[18px] bg-brand-surface-warm/50 px-4 py-8 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/70 text-brand-ink-soft/65">
            <Clock className="h-[18px] w-[18px]" strokeWidth={1.6} />
          </span>
          <h3 className="text-[13px] font-medium text-brand-charcoal">暂无测肤记录</h3>
          <p className="text-[12px] font-light leading-relaxed text-brand-ink-soft">
            开始第一次 AI 皮肤分析
          </p>
          <Link
            href="/questions"
            className="mt-1.5 inline-flex h-8 items-center gap-1 rounded-full border border-brand-border/70 bg-white/65 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-white active:scale-[0.98]"
          >
            <ScanFace className="h-3.5 w-3.5 text-brand-ink-soft/75" strokeWidth={1.7} />
            立即测肤
          </Link>
        </div>
      ) : (
        <div className="flex flex-col">
          {dayGroups.map((group, gi) => {
            const showMonth = gi === 0 || dayGroups[gi - 1].monthKey !== group.monthKey;
            return (
              <div key={group.key}>
                {showMonth && (
                  <div className={gi === 0 ? "mb-3" : "mb-3 mt-4"}>
                    <span className="px-1 text-[12px] font-light tracking-[0.06em] text-brand-ink-soft">
                      {group.monthLabel}
                    </span>
                  </div>
                )}
                <div className="flex gap-3 md:gap-4">
                  <div className="relative w-10 shrink-0 pt-3 text-center">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-0 left-1/2 top-[38px] w-px -translate-x-1/2 bg-brand-charcoal/[0.14]"
                    />
                    <div className="relative z-10 font-sans text-[14px] leading-tight text-brand-ink-soft">
                      {group.dayLabel}
                    </div>
                  </div>
                  <div className="relative min-w-0 flex-1 space-y-2.5 pb-5">
                    {group.sessions.map((session) => {
                      const result = session.analysisResult;
                      const score = result?.faceAnalysis?.overallScore;
                      const skinType =
                        result?.skinProfile?.typeLabel || result?.skinType?.typeLabel;
                      const time = new Date(session.completedAt).toLocaleTimeString("zh-CN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      });
                      const hasScore = typeof score === "number" && score > 0;
                      const accent = getHistoryFactionAccent(session);
                      const scoreTone = !hasScore
                        ? "bg-white/75 text-brand-charcoal/70"
                        : score >= 80
                          ? "bg-brand-success/15 text-brand-success"
                          : score >= 60
                            ? "bg-brand-warning/20 text-brand-bronze-dark"
                            : "bg-brand-danger/10 text-brand-danger";

                      return (
                        <Link
                          key={session.sessionId}
                          href={`/reports/${session.sessionId}?skipCover=1`}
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
                                {time}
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
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-6">
          <button
            type="button"
            onClick={() => {
              if (busyRef.current) return;
              setPage((p) => Math.max(1, p - 1));
            }}
            disabled={page <= 1 || loading}
            className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border border-brand-border/70 bg-card/60 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
            上一页
          </button>

          <span className="text-[12px] font-light tabular-nums text-brand-ink-soft">
            {page} / {totalPages}
          </span>

          <button
            type="button"
            onClick={() => {
              if (busyRef.current) return;
              setPage((p) => Math.min(totalPages, p + 1));
            }}
            disabled={page >= totalPages || loading}
            className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border border-brand-border/70 bg-card/60 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
          >
            下一页
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
