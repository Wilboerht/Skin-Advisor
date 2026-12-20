"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Clock, ScanFace } from "lucide-react";
import { STATE_META } from "@/components/website/DiaryTimeline";
import { scoreToSkinState } from "@/lib/diary-utils";

/**
 * TestHistoryList — 测肤记录列表（含数据拉取与分页）
 * 使用方：账户弹层「护肤档案」面板（DiaryPanel）的测肤记录视图
 * 数据源：/api/advisor/history（分页、排除冷层归档）
 * 条目按天分组：日期分组头 + 时间 · 肤质 · 分数（颜色与时间线状态点同源），点击进入报告详情
 */

export interface HistoryAnalysisResult {
  faceAnalysis?: { overallScore?: number; skinAge?: number };
  skinProfile?: { type?: string; typeLabel?: string; concerns?: string[]; skinAge?: number };
  skinType?: { typeLabel?: string };
  concerns?: string[];
}

export interface HistorySession {
  sessionId: string;
  completedAt: string;
  expiresAt?: string | null;
  analysisResult?: HistoryAnalysisResult;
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

function formatDay(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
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
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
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

  const latestYear = history.length > 0 ? new Date(history[0].completedAt).getFullYear() : 0;
  const dayGroups: Array<{
    key: string;
    day: string;
    year: number;
    weekday: string;
    sessions: HistorySession[];
  }> = [];
  for (const session of history) {
    const date = new Date(session.completedAt);
    const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
    const last = dayGroups[dayGroups.length - 1];
    if (last && last.key === key) {
      last.sessions.push(session);
    } else {
      dayGroups.push({
        key,
        day: formatDay(session.completedAt),
        year: date.getFullYear(),
        weekday: date.toLocaleDateString("zh-CN", { weekday: "short" }),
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
        <div className="animate-pulse space-y-2.5 pt-1">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="flex items-center gap-3 rounded-[16px] border border-brand-border/50 bg-brand-surface-warm/45 px-3.5 py-3.5"
            >
              <div className="h-9 w-9 shrink-0 rounded-full bg-white/70" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3 w-1/3 rounded-full bg-brand-charcoal/[0.07]" />
                <div className="h-2.5 w-1/2 rounded-full bg-brand-charcoal/[0.05]" />
              </div>
              <div className="h-6 w-10 rounded-full bg-brand-charcoal/[0.06]" />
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
        <div className="flex flex-col gap-5">
          {dayGroups.map((group) => (
            <section key={group.key}>
              <div className="mb-2.5 flex items-baseline gap-2 px-1">
                <p className="text-[13px] font-medium tabular-nums tracking-[0.01em] text-brand-charcoal">
                  {group.year !== latestYear ? `${group.year}.${group.day}` : group.day}
                </p>
                <span className="text-[11.5px] font-light text-brand-ink-soft">
                  {group.weekday}
                </span>
              </div>
              <div className="space-y-2.5">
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
                  const scoreState =
                    typeof score === "number" && score > 0 ? scoreToSkinState(score) : null;
                  const hasScore = typeof score === "number" && score > 0;
                  const scoreTone = !hasScore
                    ? "bg-white/75 text-brand-ink-soft/65"
                    : score >= 80
                      ? "bg-brand-success/15 text-brand-success"
                      : score >= 60
                        ? "bg-brand-warning/20 text-brand-bronze-dark"
                        : "bg-brand-danger/10 text-brand-danger";
                  const isExpired =
                    !!session.expiresAt && now !== null && new Date(session.expiresAt).getTime() < now;

                  return (
                    <Link
                      key={session.sessionId}
                      href={`/reports/${session.sessionId}?skipCover=1`}
                      className="group flex items-center gap-3 rounded-[16px] border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 py-3.5 shadow-[0_1px_2px_rgba(23,62,85,0.06)] transition-colors hover:bg-brand-surface-warm/80"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${scoreTone}`}
                      >
                        <ScanFace className="h-4 w-4" strokeWidth={1.7} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <p className="truncate text-[14px] font-medium tracking-[0.01em] text-brand-charcoal">
                            {skinType || "肌肤分析"}
                          </p>
                          {isExpired && (
                            <span className="inline-flex items-center rounded-full bg-brand-warning/15 px-2 py-0.5 text-[10.5px] font-normal tracking-[0.02em] text-brand-bronze-dark">
                              已过期
                            </span>
                          )}
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-[11.5px] font-light tabular-nums text-brand-ink-soft">
                          <Clock className="h-3 w-3 text-brand-ink-soft/65" strokeWidth={1.6} />
                          {time} 完成测肤
                        </p>
                      </div>
                      <div className="flex shrink-0 items-baseline gap-0.5">
                        {hasScore ? (
                          <>
                            <span
                              className="text-[22px] font-medium leading-none tabular-nums tracking-[-0.01em]"
                              style={
                                scoreState ? { color: STATE_META[scoreState].color } : undefined
                              }
                            >
                              {score}
                            </span>
                            <span className="text-[11px] font-light text-brand-ink-soft">分</span>
                          </>
                        ) : (
                          <span className="text-[14px] font-light text-brand-ink-soft">—</span>
                        )}
                      </div>
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/70 text-brand-ink-soft transition-colors group-hover:bg-white group-hover:text-brand-charcoal">
                        <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.7} />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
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
            className="inline-flex h-9 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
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
            className="inline-flex h-9 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            下一页
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
