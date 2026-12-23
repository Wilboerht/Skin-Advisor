"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LazyMotion, domAnimation, m } from "framer-motion";
import {
  CalendarCheck,
  ChartSpline,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flame,
  Gift,
  RefreshCw,
  ScanFace,
  Sparkles,
  Trophy,
} from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/hooks/useAuth";
import type { HistorySession } from "@/components/website/TestHistoryList";
import { TestHistoryList, getHistoryFactionAccent } from "@/components/website/TestHistoryList";
import { DiaryTimeline, STATE_META, type DiaryEntry } from "@/components/website/DiaryTimeline";
import { TrendChart, type TrendsData, type TrendMetric } from "@/components/website/TrendChart";
import { CheckInTrend } from "@/components/website/CheckInTrend";
import { CheckInModal } from "@/components/website/CheckInModal";
import { SpecularButton } from "@/components/ui/SpecularButton";
import {
  ProductFeedbackEntry,
  ProductFeedbackSection,
} from "@/components/website/ProductFeedbackSection";
import { PanelShell } from "@/components/website/user-center/PanelShell";
import { useAccountBackHandler } from "@/components/website/AccountBackContext";
import { useToast } from "@/components/ui/Toast";
import { fetchWithCsrf, fetchWithTimeout } from "@/lib/fetch-client";
import { localDateStr } from "@/lib/local-date";
import { parseClientDate, isAutoDiaryEntry, checkinPointsForStreak } from "@/lib/diary-utils";
import { hasPrivacyConsent } from "@/lib/consent-storage";
import { useIsDesktop } from "@/hooks/useMediaQuery";

/** 登录状态过期（GET 401）：与网络错误区分，统一走登录引导而非"重试" */
class AuthExpiredError extends Error {
  constructor() {
    super("unauthorized");
    this.name = "AuthExpiredError";
  }
}

/** 档案域读请求：8s 超时（防挂起）+ 401 语义化 */
async function diaryFetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetchWithTimeout(input, init);
  if (res.status === 401) throw new AuthExpiredError();
  return res;
}

const TESTS_PAGE_SIZE = 50;
const ENTRIES_PAGE_SIZE = 30;

interface DiarySummary {
  totalCheckins: number;
  currentStreak: number;
  longestStreak: number;
  testCount: number;
  totalRecords?: number;
}

// 60s 短缓存：趋势与测肤列表重复开关弹层时不重复请求（打卡/删除通过刷新路径绕开）
// 注意缓存解析后的 JSON 而非 Response——Response body 只能消费一次，缓存 Response 会导致二次读取抛 "body stream already read"
// key 必须带用户标识（scope）：同设备退出再登录另一账号时（SPA 无刷新），
// 仅按 URL 缓存会把上一账号的趋势/测肤记录透给新账号
const SHORT_CACHE_TTL_MS = 60_000;
const shortCache = new Map<string, { ts: number; promise: Promise<unknown> }>();
function fetchWithShortCache(url: string, scope: string): Promise<unknown> {
  const key = `${scope}:${url}`;
  const hit = shortCache.get(key);
  if (hit && Date.now() - hit.ts < SHORT_CACHE_TTL_MS) return hit.promise;
  const promise = fetchWithTimeout(url).then((res) => {
    if (res.status === 401) throw new AuthExpiredError();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<unknown>;
  });
  promise.catch(() => shortCache.delete(key));
  shortCache.set(key, { ts: Date.now(), promise });
  return promise;
}

// 打卡/删除等数据变更后作废趋势与测肤列表缓存，保证下次打开立即拉取新数据
function bustShortCache(): void {
  for (const key of Array.from(shortCache.keys())) {
    if (key.includes("/api/user/skin-trends") || key.includes("/api/advisor/history")) {
      shortCache.delete(key);
    }
  }
}

/** 时间窗截止时刻（N 天前）。模块级工具：react-hooks/purity 禁止组件作用域内调用 Date.now 等非纯函数 */
function daysAgoCutoff(days: number): number {
  return Date.now() - days * 24 * 60 * 60 * 1000;
}

interface DiaryPanelProps {
  /** 面板激活（可见）状态：由账户弹层 tab 驱动，替代原弹层的 isOpen */
  active: boolean;
  /** 登录过期统一引导（弹层职责：关弹层 + 打开 AuthModal） */
  onRequestLogin: () => void;
  /** 「全部测肤记录」子视图（受控）：移动端头部标题/返回由账户弹层承载，故状态上抛 */
  historyView: boolean;
  onHistoryViewChange: (view: boolean) => void;
  /** 「产品使用反馈」子视图（受控）：点击主页面入口卡后整面淡入 */
  feedbackView: boolean;
  onFeedbackViewChange: (view: boolean) => void;
}

/**
 * DiaryPanel — 「护肤档案」面板（2026-09 由独立 DiaryModal 合并进「我的」账户弹层的「护肤档案」tab）
 * 肌肤变化 + 护肤历程时间线；「全部记录」为面板内视图切换（原内容淡出 → 记录淡入），
 * 打卡保持二级弹层。弹层外壳/滚动锁/Escape/未登录引导由 AccountModal 统一负责；标题与滚动区走 PanelShell 共享外壳。
 */
export function DiaryPanel({
  active,
  onRequestLogin,
  historyView,
  onHistoryViewChange,
  feedbackView,
  onFeedbackViewChange,
}: DiaryPanelProps) {
  const { user } = useAuth();
  const pendingScrollResetRef = useRef(false);
  const handleSubViewBack = useCallback(() => {
    if (historyView) {
      pendingScrollResetRef.current = true;
      onHistoryViewChange(false);
      return true;
    }
    if (feedbackView) {
      pendingScrollResetRef.current = true;
      onFeedbackViewChange(false);
      return true;
    }
    return false;
  }, [historyView, feedbackView, onHistoryViewChange, onFeedbackViewChange]);
  useAccountBackHandler(active && (historyView || feedbackView) ? handleSubViewBack : null, active);
  // 短缓存/请求的用户隔离标识：依赖 user?.id 而非 user 引用（定时续期返回同内容新对象不应触发重置）
  const userId = user?.id;
  const toast = useToast();
  // 无本地隐私同意时先走首页 Onboarding，避免问卷做完才在扫脸页被服务端打回
  const [testEntryHref, setTestEntryHref] = useState("/questions");
  useEffect(() => {
    if (!active) return;
    setTestEntryHref(hasPrivacyConsent() ? "/questions" : "/?start=1");
  }, [active]);

  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [entriesLoaded, setEntriesLoaded] = useState(false);
  // 日记列表加载失败标记：区分"查询失败"与"真的没有记录"，避免 401/网络抖动显示成空白引导
  const [entriesError, setEntriesError] = useState(false);
  // 服务端是否还有更早的日记条目（来自分页响应的 hasMore；游标分页下 total 口径会变化，不能再用 length < total 判断）
  const [entriesHasMore, setEntriesHasMore] = useState(false);
  const [entriesLoadingMore, setEntriesLoadingMore] = useState(false);
  const [diaryRefreshKey, setDiaryRefreshKey] = useState(0);
  // 游标分页：当前已加载最旧一条的日历日（YYYY-MM-DD），"加载更早"时作为 before 参数
  const entriesCursorRef = useRef<string | null>(null);
  const [summary, setSummary] = useState<DiarySummary | null>(null);
  const [trends, setTrends] = useState<TrendsData | null>(null);
  const [trendsLoaded, setTrendsLoaded] = useState(false);
  // 趋势加载失败：与"测肤不足 2 次"区分，失败展示错误条 + 重试，而不是解锁引导
  const [trendsError, setTrendsError] = useState(false);
  const [trendsRefreshKey, setTrendsRefreshKey] = useState(0);
  const [tests, setTests] = useState<HistorySession[]>([]);
  const [testsLoaded, setTestsLoaded] = useState(false);
  const latestTestAccent = useMemo(() => {
    for (const test of tests) {
      const accent = getHistoryFactionAccent(test);
      if (accent) return accent;
    }
    return "#5B7CAE";
  }, [tests]);
  // 测肤列表加载失败标记：区分"查询失败"与"真的没有记录"，避免 401/网络抖动显示成空白态
  const [testsError, setTestsError] = useState(false);
  const [testsTotal, setTestsTotal] = useState(0);
  const [testsLoadingMore, setTestsLoadingMore] = useState(false);
  const [testsExhausted, setTestsExhausted] = useState(false);
  // 游标分页：当前已加载最旧一条测肤记录的完成时间（ISO），"加载更早"时作为 before 参数
  const testsCursorRef = useRef<string | null>(null);
  const loadedTestIdsRef = useRef<Set<string>>(new Set());
  // "今天"快照（YYYY-MM-DD）：每次打开弹层时刷新，供时间线/打卡色带统一使用，
  // 避免子组件渲染期调用 new Date()（react-hooks/purity）且跨午夜常驻后口径不刷新
  const [todayStr, setTodayStr] = useState(() => localDateStr(new Date()));
  // 全部记录翻页位置保留
  const [lastHistoryPage, setLastHistoryPage] = useState(1);
  // 删除中条目 id
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // 登录状态过期（GET 401）：顶部提示条 + 重新登录引导
  const [sessionExpired, setSessionExpired] = useState(false);

  // 请求时序守卫：打开/切号/重开时自增；所有异步回调写回 state 前比对，
  // 防止旧账号/旧请求的晚到响应串入当前界面（bootstrap/趋势由 effect cancelled 覆盖）
  const requestSeqRef = useRef(0);
  // 同步防抖锁：同帧双击「加载更早」时 state 守卫尚未生效，用 ref 保证只发一次请求
  const entriesLoadingMoreRef = useRef(false);
  const testsLoadingMoreRef = useRef(false);

  // 打卡弹层：existing 为 null 表示新建；dateStr 为目标日历日（补打卡为过去日期）
  const [checkIn, setCheckIn] = useState<{ open: boolean; existing: DiaryEntry | null; dateStr: string | null }>({
    open: false,
    existing: null,
    dateStr: null,
  });
  const scrollRef = useRef<HTMLDivElement>(null);

  // 近 30 天内有效打卡天数（与 CheckInTrend 的 30 天窗口口径一致，避免旧数据触发空图）
  const recentCheckInCount = useMemo(() => {
    const today = parseClientDate(todayStr);
    if (!today) return 0;
    const cutoffStr = new Date(today.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
    return entries.filter(
      (e) =>
        !isAutoDiaryEntry(e) &&
        Boolean(STATE_META[e.skinState]) &&
        e.date.slice(0, 10) >= cutoffStr
    ).length;
  }, [entries, todayStr]);

  // 今日手动打卡条目：测肤自动生成的条目对用户不算打卡（与时间线"接管"口径一致），
  // 供「打卡记录」区标题的 CTA 状态机使用（null = 未手动打卡，按钮显示"打卡"）
  const manualTodayEntry = useMemo(() => {
    const e = entries.find((en) => en.date.slice(0, 10) === todayStr);
    return e && !isAutoDiaryEntry(e) ? e : null;
  }, [entries, todayStr]);

  // 趋势按天聚合（本地日历日，同日多次测肤取当日最后一次）：
  // 图看趋势、时间线看明细——单日多次对长期趋势是噪声，且避免 X 轴出现重复日期/等距失真
  const aggregatedTrends = useMemo<TrendsData | null>(() => {
    if (!trends || !Array.isArray(trends.dates) || !Array.isArray(trends.scores)) return null;
    const metricDefinitions: TrendMetric[] = trends.metrics && trends.metrics.length > 0
      ? trends.metrics
      : [{ key: "overall", label: "综合评分", values: trends.scores }];
    const byDay = new Map<string, {
      date: string;
      score: number;
      metricValues: Record<string, number | null>;
    }>();
    for (let i = 0; i < trends.dates.length; i++) {
      const day = localDateStr(new Date(trends.dates[i]));
      const metricValues: Record<string, number | null> = {};
      for (const metric of metricDefinitions) {
        const value = metric.values[i];
        metricValues[metric.key] = typeof value === "number" ? value : null;
      }
      byDay.set(day, { date: trends.dates[i], score: trends.scores[i], metricValues });
    }
    const days = Array.from(byDay.values()).slice(-90); // 保留最近 90 天，供时间窗切换
    // 聚合后不足两个"天"无法构成趋势（如当天连测两次）→ 视为无趋势，走解锁引导
    if (days.length < 2) return null;
    return {
      dates: days.map((d) => d.date),
      scores: days.map((d) => d.score),
      metrics: metricDefinitions.map((metric) => ({
        ...metric,
        values: days.map((d) => d.metricValues[metric.key] ?? null),
      })),
    };
  }, [trends]);

  // 图表指标：综合评分 / 十维 / 细腻度；旧接口没有 metrics 时保持综合评分
  const [trendMetric, setTrendMetric] = useState("overall");
  // 图表时间窗：近 7 天 / 近 30 天 / 近 90 天（默认 30 天）
  const [trendRange, setTrendRange] = useState<7 | 30 | 90>(30);
  // 时间窗截止时刻：渲染期禁止调用 Date.now 等非纯函数（react-hooks/purity），
  // 由切换事件与挂载 effect 维护；null = 尚未初始化（渲染占位）
  const [rangeCutoff, setRangeCutoff] = useState<number | null>(null);
  useEffect(() => {
    if (rangeCutoff === null) setRangeCutoff(daysAgoCutoff(trendRange));
  }, [rangeCutoff, trendRange]);
  const switchTrendRange = (r: 7 | 30 | 90) => {
    setTrendRange(r);
    setRangeCutoff(daysAgoCutoff(r));
  };

  const trendMetricOptions = aggregatedTrends?.metrics ?? [];
  const selectedTrendMetric = trendMetricOptions.find((metric) => metric.key === trendMetric)
    ?? trendMetricOptions[0];
  const trendMetricLabel = selectedTrendMetric?.label ?? "综合评分";

  // 按时间窗过滤后的趋势数据；窗口内测肤日不足 2 天 → null（该窗口无趋势可看）
  const rangeTrends = useMemo<TrendsData | null>(() => {
    if (!aggregatedTrends || rangeCutoff === null) return null;
    const idx = aggregatedTrends.dates.findIndex((d) => new Date(d).getTime() >= rangeCutoff);
    if (idx === -1) return null;
    const dates = aggregatedTrends.dates.slice(idx);
    const values = (selectedTrendMetric?.values ?? aggregatedTrends.scores).slice(idx);
    const points = dates
      .map((date, index) => ({ date, score: values[index] }))
      .filter((point): point is { date: string; score: number } => typeof point.score === "number");
    return points.length >= 2
      ? { dates: points.map((point) => point.date), scores: points.map((point) => point.score) }
      : null;
  }, [aggregatedTrends, rangeCutoff, selectedTrendMetric]);

  // 聚合首屏响应落库：条目 + 分页信息 + 里程碑统计（含游标复位）
  const applyBootstrap = useCallback((data: {
    data?: DiaryEntry[];
    pagination?: { total?: number; hasMore?: boolean };
    summary?: DiarySummary | null;
  }) => {
    const list = data.data ?? [];
    setEntries(list);
    setEntriesHasMore(data.pagination?.hasMore ?? false);
    entriesCursorRef.current = list.length > 0 ? list[list.length - 1].date.slice(0, 10) : null;
    setSummary(data.summary ?? null);
  }, []);

  // 聚合首屏直传（不走缓存）：打卡/删除/重试等需要立即回源的路径
  const fetchBootstrap = useCallback(async (limit: number) => {
    const res = await diaryFetch(`/api/user/diary?bootstrap=1&limit=${limit}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }, []);

  // 测肤记录首屏加载：带 60s 短缓存（重复开关弹层不重复请求）；
  // 失败置 testsError（区别于"无记录"），重试时先作废缓存强制回源；
  // seq 守卫：账号切换/重开后晚到的旧响应不再写回
  const loadTests = useCallback(async (bustCache = false) => {
    const seq = requestSeqRef.current;
    if (bustCache) bustShortCache();
    setTestsError(false);
    try {
      const data = (await fetchWithShortCache(`/api/advisor/history?page=1&limit=${TESTS_PAGE_SIZE}&lite=1`, userId ?? "anon")) as {
        history?: HistorySession[];
        pagination?: { total?: number };
      };
      if (seq !== requestSeqRef.current) return;
      const history: HistorySession[] = data.history ?? [];
      setTests(history);
      testsCursorRef.current = history.length > 0 ? history[history.length - 1].completedAt : null;
      loadedTestIdsRef.current = new Set(history.map((t) => t.sessionId));
      setTestsTotal(data.pagination?.total ?? 0);
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      console.error("Test history fetch error:", e);
      if (e instanceof AuthExpiredError) setSessionExpired(true);
      else setTestsError(true);
    } finally {
      if (seq === requestSeqRef.current) setTestsLoaded(true);
    }
  }, [userId]);

  // 打卡保存/删除后刷新：聚合首屏直传回源（条目 + 里程碑统计一次返回），
  // 带回已加载过的条目数量（不多拉一页）+ 折叠回"近 30 天"（refreshKey 自增触发时间线收起）
  const refreshEntries = useCallback(() => {
    const seq = requestSeqRef.current;
    const limit = Math.max(ENTRIES_PAGE_SIZE, entries.length);
    fetchBootstrap(limit)
      .then((data) => {
        if (seq !== requestSeqRef.current) return;
        applyBootstrap(data);
        setEntriesLoaded(true);
        setDiaryRefreshKey((k) => k + 1);
      })
      .catch((e) => {
        if (seq !== requestSeqRef.current) return;
        console.error("Diary fetch error:", e);
        setEntriesLoaded(true);
        // 刷新失败要明确告知：打卡/删除刚提示成功，列表却没更新会让用户以为丢记录
        toast.error(e instanceof AuthExpiredError ? "登录状态已过期，请重新登录" : "列表刷新失败，请稍后再试");
      });
    // 数据变更后作废短缓存，保证趋势/测肤列表/聚合首屏下次打开拉取新数据
    bustShortCache();
  }, [entries.length, fetchBootstrap, applyBootstrap, toast]);

  // 时间线"加载更早"：游标分页追加更早的日记（before = 当前最旧一条的日历日），
  // 分页期间新增打卡不会像 offset 分页那样漂移；append 时按 id 去重兜底
  const loadMoreEntries = useCallback(async () => {
    const seq = requestSeqRef.current;
    const cursor = entriesCursorRef.current;
    if (entriesLoadingMoreRef.current || entriesLoadingMore || !cursor) return;
    entriesLoadingMoreRef.current = true;
    setEntriesLoadingMore(true);
    try {
      const res = await diaryFetch(`/api/user/diary?limit=${ENTRIES_PAGE_SIZE}&before=${cursor}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (seq !== requestSeqRef.current) return;
      const list: DiaryEntry[] = data.data ?? [];
      setEntries((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...list.filter((e) => !seen.has(e.id))];
      });
      setEntriesHasMore(data.pagination?.hasMore ?? false);
      if (list.length > 0) entriesCursorRef.current = list[list.length - 1].date.slice(0, 10);
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      console.error("Load more entries error:", e);
      if (e instanceof AuthExpiredError) setSessionExpired(true);
      else toast.error("加载失败，请稍后再试");
    } finally {
      entriesLoadingMoreRef.current = false;
      if (seq === requestSeqRef.current) setEntriesLoadingMore(false);
    }
  }, [entriesLoadingMore, toast]);

  // 日记首屏加载失败后的重试（与测肤列表 testsError 对称处理）
  const retryEntries = useCallback(() => {
    setEntriesError(false);
    setEntriesLoaded(false);
    entriesCursorRef.current = null;
    const seq = requestSeqRef.current;
    fetchBootstrap(ENTRIES_PAGE_SIZE)
      .then((data) => {
        if (seq !== requestSeqRef.current) return;
        applyBootstrap(data);
        setEntriesLoaded(true);
      })
      .catch((e) => {
        if (seq !== requestSeqRef.current) return;
        console.error("Diary fetch error:", e);
        if (e instanceof AuthExpiredError) setSessionExpired(true);
        else setEntriesError(true);
        setEntriesLoaded(true);
      });
  }, [fetchBootstrap, applyBootstrap]);

  // 依赖 userId 而非 user 引用：定时续期（/api/auth/me）返回内容相同的新对象时，
  // 不应触发本 effect 重置面板数据造成"刷新抖动"
  useEffect(() => {
    if (!active || !userId) return;
    let cancelled = false;
    // 每次打开档案都清掉 60s 短缓存：测肤完成后立即打开也能看到刚生成的报告/趋势，
    // 避免"日记有记录但测肤列表/趋势还是旧数据"的不一致。
    bustShortCache();
    // 时间线/趋势：账号切换后/重开弹层时清空进行中请求并重置游标，避免旧请求结果写回
    requestSeqRef.current += 1;

    setEntries([]);
    setEntriesLoaded(false);
    setEntriesError(false);
    setEntriesHasMore(false);
    setEntriesLoadingMore(false);
    entriesCursorRef.current = null;
    // 每次打开刷新"今天"快照：跨午夜后重开弹层，今日打卡/日历描边等口径保持正确
    setTodayStr(localDateStr(new Date()));
    // 切换 tab 回到档案时回到顶部：面板保持挂载（仅隐藏），不同原独立弹层那样每次重挂载复位滚动
    scrollRef.current?.scrollTo({ top: 0 });
    setSummary(null);
    setTrends(null);
    setTrendsLoaded(false);
    setTests([]);
    setTestsLoaded(false);
    setTestsError(false);
    setTestsExhausted(false);
    setTestsTotal(0);
    setTestsLoadingMore(false);
    loadedTestIdsRef.current = new Set();
    onHistoryViewChange(false);
    onFeedbackViewChange(false);
    testsCursorRef.current = null;
    setLastHistoryPage(1);
    setDeletingId(null);
    setSessionExpired(false);
    // 打卡弹层状态一并复位：极端情况下（如弹层内跳转导致档案被关）重开不会残留上次的打卡抽屉
    setCheckIn({ open: false, existing: null, dateStr: null });

    // 聚合首屏（条目 + 里程碑统计一次请求）始终直传回源：测肤完成会在服务端自动生成
    // 当日日记条目，若走 60s 短缓存，测肤后立刻重开弹层会看不到刚生成的记录；
    // 请求扇出已由聚合减半（原来 entries + summary 两次独立请求），无需再靠缓存省流
    fetchBootstrap(ENTRIES_PAGE_SIZE)
      .then((data) => {
        if (cancelled) return;
        applyBootstrap(data);
        setEntriesLoaded(true);
      })
      .catch((e) => {
        if (cancelled) return;
        console.error("Diary fetch error:", e);
        // 区分"加载失败"与"无记录"：失败时展示错误条 + 重试，而非空态引导；401 走登录引导
        if (e instanceof AuthExpiredError) setSessionExpired(true);
        else setEntriesError(true);
        setEntriesLoaded(true);
      });

    loadTests();

    return () => {
      cancelled = true;
    };
  }, [active, userId, fetchBootstrap, applyBootstrap, loadTests, onHistoryViewChange, onFeedbackViewChange]);

  // 趋势加载独立成 effect（带 60s 短缓存，重复开关弹层不重复请求）：
  // 失败可单独重试，不牵连条目/测肤列表；错误态与"测肤不足 2 次"的解锁引导区分开
  useEffect(() => {
    if (!active || !userId) return;
    let cancelled = false;
    setTrendsError(false);
    setTrendsLoaded(false);
    fetchWithShortCache("/api/user/skin-trends", userId)
      .then((raw) => {
        if (cancelled) return;
        const data = raw as { data?: TrendsData | null };
        setTrends(data.data ?? null); // 测肤 < 2 次时后端返回 data: null
        setTrendsLoaded(true);
      })
      .catch((e) => {
        if (cancelled) return;
        console.error("Trends fetch error:", e);
        if (e instanceof AuthExpiredError) setSessionExpired(true);
        else setTrendsError(true);
        setTrendsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [active, userId, trendsRefreshKey]);

  const retryTrends = useCallback(() => {
    bustShortCache();
    setTrendsRefreshKey((k) => k + 1);
  }, []);

  // 时间线「加载更早」：游标分页追加更早的测肤记录（before = 当前最旧一条的完成时间），
  // 分页期间新增测肤不会像 offset 页码推导那样漂移；sessionId 去重兜底，无新增时置 exhausted
  const loadMoreTests = useCallback(async () => {
    const seq = requestSeqRef.current;
    const cursor = testsCursorRef.current;
    if (testsLoadingMoreRef.current || testsLoadingMore) return;
    // 游标为空说明首屏为空（或数据不一致：total>0 但首页无记录）——无法定位"更早"，直接封底避免死按钮
    if (!cursor) {
      setTestsExhausted(true);
      return;
    }
    testsLoadingMoreRef.current = true;
    setTestsLoadingMore(true);
    try {
      const res = await diaryFetch(`/api/advisor/history?limit=${TESTS_PAGE_SIZE}&lite=1&before=${encodeURIComponent(cursor)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (seq !== requestSeqRef.current) return;
      const more: HistorySession[] = data.history ?? [];
      const unique = more.filter((t) => !loadedTestIdsRef.current.has(t.sessionId));
      unique.forEach((t) => loadedTestIdsRef.current.add(t.sessionId));
      setTests((prev) => [...prev, ...unique]);
      if (more.length > 0) testsCursorRef.current = more[more.length - 1].completedAt;
      setTestsTotal(data.pagination?.total ?? 0);
      if (unique.length === 0) setTestsExhausted(true);
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      console.error("Load more tests error:", e);
      if (e instanceof AuthExpiredError) setSessionExpired(true);
    } finally {
      testsLoadingMoreRef.current = false;
      if (seq === requestSeqRef.current) setTestsLoadingMore(false);
    }
  }, [testsLoadingMore]);

  // 删除日记条目（含历史日期）；删除后刷新列表/统计
  const handleDeleteEntry = useCallback(async (entry: DiaryEntry) => {
    if (deletingId) return;
    const seq = requestSeqRef.current;
    setDeletingId(entry.id);
    try {
      const res = await fetchWithCsrf(`/api/user/diary?date=${entry.date.slice(0, 10)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (seq !== requestSeqRef.current) return;
      toast.success("记录已删除");
      refreshEntries();
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      console.error("Diary delete error:", e);
      toast.error("删除未成功，请稍后再试");
    } finally {
      if (seq === requestSeqRef.current) setDeletingId(null);
    }
  }, [deletingId, refreshEntries, toast]);

  // 翻页回到面板顶部：换页后仍停在上一页的滚动位置会让人以为内容没变
  const handleHistoryPageChange = useCallback((p: number) => {
    setLastHistoryPage(p);
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  // 「打卡记录」区是否渲染：有打卡记录，或已有测肤记录（测肤记录不算打卡，
  // 但仍需要给用户一个开始手动打卡的入口）；完全新用户由时间线空态承担引导。
  const showCheckInSection = Boolean(
    summary && (summary.totalCheckins > 0 || summary.testCount > 0)
  );

  // 新用户空态：首屏加载完成、无错误且完全无记录时，用跨列 hero 空态替代双列布局
  // （加载中走骨架屏、错误走各自错误条，都不会被误判为空态）
  const isEmpty =
    entriesLoaded && testsLoaded && !entriesError && !testsError && !sessionExpired &&
    entries.length === 0 && tests.length === 0;

  // 面板级操作区：去测肤（站内测肤流程）+ 今日打卡 CTA。
  // 桌面端由标题行 headerExtra 承载（滚动时常驻可见），移动端在「打卡记录」标题下方单独一行、内容宽度；
  // 仅有过打卡记录时显示（新用户由时间线空态引导，避免同屏重复 CTA）
  const actionPillClass =
    "shrink-0 inline-flex h-8 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98] cursor-pointer";
  const goTestLink = (
    <Link href={testEntryHref} className={actionPillClass}>
      去测肤
      <ChevronRight className="w-3.5 h-3.5 text-brand-ink-soft/70" strokeWidth={1.8} />
    </Link>
  );
  const viewAllRecordsLink = (
    <button
      type="button"
      onClick={() => {
        pendingScrollResetRef.current = true;
        onHistoryViewChange(true);
      }}
      className="group inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-full px-1 text-[12px] font-normal text-brand-charcoal-light transition-colors hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25"
    >
      查看全部记录
      <ChevronRight
        className="h-3.5 w-3.5 text-brand-ink-soft/65 transition-transform group-hover:translate-x-0.5"
        strokeWidth={1.7}
      />
    </button>
  );

  // 今日打卡 CTA 状态机：未打卡 = 浅底胶囊入口；已打卡 = 完成态（点击编辑今日记录）
  const todayCheckInCta = manualTodayEntry ? (
    <button
      type="button"
      onClick={() => setCheckIn({ open: true, existing: manualTodayEntry, dateStr: todayStr })}
      className={actionPillClass}
    >
      <Check className="w-3.5 h-3.5 text-state-great" strokeWidth={1.8} />
      今日已打卡
    </button>
  ) : (
    <button
      type="button"
      onClick={() => setCheckIn({ open: true, existing: null, dateStr: todayStr })}
      className={actionPillClass}
    >
      <Flame className="w-3.5 h-3.5 text-brand-ember" strokeWidth={1.8} />
      打卡
    </button>
  );

  const panelActions = (
    <div className="flex items-center gap-2">
      {goTestLink}
      {todayCheckInCta}
    </div>
  );

  const isDesktop = useIsDesktop();
  const nextCheckinPoints = checkinPointsForStreak((summary?.currentStreak ?? 0) + 1);

  const mobileCheckInButton = !isDesktop && showCheckInSection ? (
    <SpecularButton
      type="button"
      onClick={() => setCheckIn({ open: true, existing: manualTodayEntry, dateStr: todayStr })}
      aria-label={manualTodayEntry ? "编辑今日打卡" : "今日打卡"}
      radius={20}
      lineColor="#FFFFFF"
      baseColor="#FFFFFF"
      intensity={0.9}
      idleIntensity={0.35}
      shineSize={10}
      shineFade={34}
      thickness={1.2}
      glow={0.9}
      speed={0.35}
      followMouse
      autoAnimate
      proximity={250}
      labelClassName="gap-2"
      className={`h-10 w-fit shrink-0 gap-2 rounded-full border border-white/70 bg-[#C8D1DE] px-4 shadow-[0_1px_2px_rgba(23,62,85,0.08)] ${
        manualTodayEntry ? "opacity-90" : ""
      }`}
    >
      <span className="flex items-center gap-1.5 text-brand-primary">
        {manualTodayEntry ? (
          <Check className="h-4 w-4" strokeWidth={2} />
        ) : (
          <CalendarCheck className="h-4 w-4" strokeWidth={1.8} />
        )}
        <span className="text-[13px] font-medium tracking-[0.02em]">
          {manualTodayEntry ? "已打卡" : "今日打卡"}
        </span>
      </span>
      {manualTodayEntry ? (
        <ChevronRight className="h-3.5 w-3.5 text-brand-primary/55" strokeWidth={1.8} />
      ) : (
        <span className="inline-flex h-5 items-center rounded-full bg-white/55 px-2 text-[11px] font-medium tabular-nums text-brand-primary">
          +{nextCheckinPoints}
        </span>
      )}
    </SpecularButton>
  ) : null;

  const rangeTabs = aggregatedTrends ? (
    <div
      className="flex h-8 shrink-0 items-center gap-3"
      role="group"
      aria-label="趋势时间范围"
    >
      {([7, 30, 90] as const).map((r) => {
        const selected = trendRange === r;
        return (
          <button
            key={r}
            type="button"
            onClick={() => switchTrendRange(r)}
            aria-pressed={selected}
            className={`relative inline-flex h-full cursor-pointer items-end gap-0.5 whitespace-nowrap pb-[8px] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 ${
              selected ? "text-brand-charcoal" : "text-brand-ink-soft/80 hover:text-brand-charcoal"
            }`}
          >
            <span
              className={`text-[14px] leading-none tabular-nums ${
                selected ? "font-medium" : "font-normal"
              }`}
            >
              {r}
            </span>
            <span
              className={`text-[11px] leading-none ${
                selected ? "font-medium" : "font-normal"
              }`}
            >
              天
            </span>
            {selected && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-1/2 h-[1.5px] w-3 -translate-x-1/2 rounded-full bg-brand-bronze/70"
              />
            )}
          </button>
        );
      })}
    </div>
  ) : null;

  const metricSelect = aggregatedTrends && trendMetricOptions.length > 1 ? (
    <div className="relative shrink-0">
      <select
        aria-label="趋势指标"
        value={selectedTrendMetric?.key ?? ""}
        onChange={(e) => setTrendMetric(e.target.value)}
        className="h-8 cursor-pointer appearance-none rounded-full border border-brand-border/70 bg-card/60 pl-3.5 pr-8 text-[12px] font-normal text-brand-charcoal outline-none transition-colors hover:bg-brand-surface-warm focus-visible:ring-2 focus-visible:ring-brand-charcoal/15"
      >
        {trendMetricOptions.map((metric) => (
          <option key={metric.key} value={metric.key}>
            {metric.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-brand-ink-soft/70"
        strokeWidth={1.7}
      />
    </div>
  ) : null;

  const sectionTitleClass =
    "flex items-center gap-2 text-[15px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal sm:text-[16px] pc:text-[17px]";

  const checkInStats = summary ? (
    <div className="grid grid-cols-3 divide-x divide-brand-bronze/15 rounded-[14px] bg-brand-selected/70 py-3">
      <div className="flex flex-col items-center gap-1 px-2">
        <p className="flex items-baseline gap-1 font-sans text-[19px] font-normal leading-none tabular-nums text-brand-charcoal">
          {summary.currentStreak}
          <span className="text-[11px] font-light text-brand-ink-soft">天</span>
        </p>
        <p className="flex items-center gap-1 text-[11.5px] font-light text-brand-ink-soft">
          <Flame className="h-3 w-3 text-brand-ember/80" strokeWidth={1.7} />
          连续打卡
        </p>
      </div>
      <div className="flex flex-col items-center gap-1 px-2">
        <p className="flex items-baseline gap-1 font-sans text-[19px] font-normal leading-none tabular-nums text-brand-charcoal">
          {summary.totalCheckins}
          <span className="text-[11px] font-light text-brand-ink-soft">次</span>
        </p>
        <p className="flex items-center gap-1 text-[11.5px] font-light text-brand-ink-soft">
          <CalendarCheck className="h-3 w-3 text-brand-ink-soft/70" strokeWidth={1.7} />
          累计打卡
        </p>
      </div>
      <div className="flex flex-col items-center gap-1 px-2">
        <p className="flex items-baseline gap-1 font-sans text-[19px] font-normal leading-none tabular-nums text-brand-charcoal">
          {summary.longestStreak}
          <span className="text-[11px] font-light text-brand-ink-soft">天</span>
        </p>
        <p className="flex items-center gap-1 text-[11.5px] font-light text-brand-ink-soft">
          <Trophy className="h-3 w-3 text-brand-gold/80" strokeWidth={1.7} />
          最长连续
        </p>
      </div>
    </div>
  ) : null;

  const trendSkeletonBody = (
    <div role="status" aria-live="polite">
      <span className="sr-only">肌肤变化加载中</span>
      <div aria-hidden="true" className="animate-pulse bg-white/45 px-3 pb-3 pt-3.5">
        <div className="relative h-[122px] overflow-hidden rounded-[12px] bg-white/35 px-3 py-3">
          <div className="absolute inset-x-4 top-4 h-px bg-brand-border/40" />
          <div className="absolute inset-x-4 top-1/2 h-px bg-brand-border/30" />
          <div className="absolute inset-x-4 bottom-4 h-px bg-brand-border/40" />
          <svg
            viewBox="0 0 300 100"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full text-brand-charcoal/[0.09]"
          >
            <path
              d="M 14 72 C 52 58, 82 78, 118 63 S 186 38, 218 48 S 266 28, 288 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <circle cx="288" cy="24" r="5" fill="currentColor" />
          </svg>
        </div>
        <div className="mt-2.5 flex h-[46px] items-center justify-between gap-3 rounded-full border border-brand-border/50 bg-brand-surface-warm/45 px-4">
          <div className="h-3 w-20 rounded-full bg-brand-charcoal/[0.06]" />
          <div className="flex items-center gap-2.5">
            <div className="h-4 w-12 rounded-full bg-brand-charcoal/[0.08]" />
            <div className="h-3 w-14 rounded-full bg-brand-charcoal/[0.05]" />
          </div>
        </div>
      </div>
    </div>
  );

  const trendFilterBar =
    metricSelect || rangeTabs ? (
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">{metricSelect}</div>
        {rangeTabs && <div className="shrink-0">{rangeTabs}</div>}
      </div>
    ) : null;

  const trendSection = (
    <section className="mb-7 pc:mb-0">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className={sectionTitleClass}>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-brand-azure/12 text-brand-azure">
            <ChartSpline className="h-3.5 w-3.5" strokeWidth={1.7} />
          </span>
          肌肤变化
        </h3>
      </div>

      {!trendsLoaded ? (
        <div className="overflow-hidden rounded-[24px] bg-brand-surface-warm/65">
          <div aria-hidden="true" className="flex animate-pulse items-center justify-between gap-3 border-b border-brand-border/45 p-4">
            <div className="h-8 w-24 rounded-full bg-white/70" />
            <div className="flex items-center gap-4">
              <div className="h-4 w-6 rounded-full bg-white/65" />
              <div className="h-4 w-7 rounded-full bg-white/65" />
              <div className="h-4 w-7 rounded-full bg-white/65" />
            </div>
          </div>
          {trendSkeletonBody}
        </div>
      ) : trendsError ? (
        <div className="flex items-center justify-between gap-3 rounded-[24px] bg-brand-surface-warm/65 px-4 py-3">
          <span className="text-[13px] font-light leading-relaxed text-brand-ink-soft">
            肌肤变化加载失败，请稍后重试
          </span>
          <button
            type="button"
            onClick={retryTrends}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
          >
            <RefreshCw className="h-3 w-3" strokeWidth={1.8} />
            重试
          </button>
        </div>
      ) : aggregatedTrends ? (
        rangeCutoff === null ? (
          <div className="overflow-hidden rounded-[24px] bg-brand-surface-warm/65">
            {trendFilterBar && (
              <div className="border-b border-brand-border/45 p-4">{trendFilterBar}</div>
            )}
            {trendSkeletonBody}
          </div>
        ) : rangeTrends ? (
          <div
            key={`${trendRange}-${trendMetric}`}
            className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
          >
            <TrendChart
              trends={rangeTrends}
              label={trendMetricLabel}
              filters={trendFilterBar}
            />
          </div>
        ) : (
          <div className="rounded-[24px] bg-brand-surface-warm/65 p-4">
            {trendFilterBar && (
              <div className="mb-3 border-b border-brand-border/45 pb-2.5">{trendFilterBar}</div>
            )}
            <div className="flex min-h-[140px] w-full flex-col items-center justify-center gap-3 text-center">
              <p className="text-[13px] font-light text-brand-ink-soft">
                近 {trendRange} 天内测肤不足 2 次，暂无趋势可看
              </p>
              {trendRange !== 90 && (
                <button
                  type="button"
                  onClick={() => switchTrendRange(90)}
                  className="inline-flex h-8 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
                >
                  查看近 90 天
                </button>
              )}
            </div>
          </div>
        )
      ) : (
        <div className="rounded-[24px] bg-brand-surface-warm/65 p-4 py-8 text-center">
          <p className="mb-1.5 text-[13px] font-light leading-[1.8] tracking-[0.04em] text-brand-charcoal">
            完成两次不同日期的测肤后解锁肌肤变化
          </p>
          <p className="text-[12.5px] font-light leading-[1.8] tracking-[0.04em] text-brand-ink-soft">
            定期测肤，看见肌肤的真实变化
          </p>
        </div>
      )}
    </section>
  );

  const dailyCheckInSection = showCheckInSection && summary ? (
    <section className="mb-6">
      <div className="mb-3 flex items-center justify-between">
        <h3 className={sectionTitleClass}>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-brand-warning/12 text-brand-ember">
            <Flame className="h-3.5 w-3.5" strokeWidth={1.7} />
          </span>
          每日打卡
        </h3>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] bg-brand-surface-warm/65 p-4">
        <button
          type="button"
          onClick={() => setCheckIn({ open: true, existing: manualTodayEntry, dateStr: todayStr })}
          aria-label={manualTodayEntry ? "编辑今日打卡" : "今日打卡"}
          className="inline-flex h-11 min-w-[210px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-charcoal px-5 text-[14px] font-medium tracking-[0.02em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1px_2px_rgba(23,62,85,0.16)] transition-colors hover:bg-brand-primary active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/40 focus-visible:ring-offset-2"
        >
          {manualTodayEntry ? (
            <>
              <Check className="h-4 w-4 text-white" strokeWidth={2} />
              今日已打卡
            </>
          ) : (
            <>
              <CalendarCheck className="h-4 w-4" strokeWidth={1.8} />
              今日打卡
              <span className="tabular-nums">+{nextCheckinPoints}</span>
              <Sparkles className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
            </>
          )}
        </button>
        <p className="flex items-center gap-2 text-[13px] font-light tracking-[0.02em] text-brand-ink-soft">
          <Gift className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
          每日打卡领取积分，使用积分可兑换护肤礼品
        </p>
      </div>

      <div className="mt-3">{checkInStats}</div>
    </section>
  ) : null;

  const checkInRecordsSection = showCheckInSection && summary ? (
    <section className="mb-7">
      <div className="mb-4 flex items-center">
        <h3 className={`${sectionTitleClass} whitespace-nowrap`}>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-brand-warning/12 text-brand-ember">
            <Flame className="h-3.5 w-3.5" strokeWidth={1.7} />
          </span>
          每日打卡
          <span className="inline-flex h-5 items-center rounded-full bg-brand-warning/20 px-2 text-[10.5px] font-medium tracking-[0.04em] text-brand-bronze-dark">
            得积分
          </span>
        </h3>
      </div>
      {mobileCheckInButton && <div className="mb-4 flex justify-center">{mobileCheckInButton}</div>}
      <p className="mb-3 text-center text-[12px] font-light text-brand-ink-soft">
        每日打卡领取积分，使用积分可兑换护肤礼品
      </p>

      {recentCheckInCount > 0 ? (
        <div className="rounded-[24px] bg-brand-surface-warm/65 p-4">
          <CheckInTrend
            entries={entries}
            todayStr={todayStr}
            onCheckIn={(existing, dateStr) => setCheckIn({ open: true, existing, dateStr })}
          />
        </div>
      ) : (
        <div className="flex aspect-[640/92] w-full items-center justify-center rounded-[24px] bg-brand-surface-warm/65 px-4 text-center">
          <p className="text-[12.5px] font-light leading-relaxed text-brand-ink-soft">
            {summary.totalCheckins === 0
              ? "还没有手动打卡记录，测肤记录不计入打卡"
              : "近 7 天暂无手动打卡记录"}
          </p>
        </div>
      )}

      {summary.totalCheckins > 0 && <div className="mt-3">{checkInStats}</div>}
    </section>
  ) : null;

  const timelineSection = (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className={sectionTitleClass}>
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px]"
            style={{
              backgroundColor: `color-mix(in srgb, ${latestTestAccent} 18%, #FBF8F1)`,
              color: `color-mix(in srgb, ${latestTestAccent} 34%, #173E55)`,
            }}
          >
            <ScanFace className="h-3.5 w-3.5" strokeWidth={1.7} />
          </span>
          测肤记录
        </h3>
        {testsLoaded && tests.length > 0 && (
          <div className="flex shrink-0 items-center gap-2.5">
            {testsTotal > 0 && (
              <span className="text-[11.5px] font-light tabular-nums text-brand-ink-soft/75">
                共 {testsTotal} 次
              </span>
            )}
            {viewAllRecordsLink}
          </div>
        )}
      </div>

      {testsError && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-[18px] bg-brand-warning/10 px-4 py-3">
          <span className="text-[13px] font-light leading-relaxed text-brand-ink-soft">
            测肤记录加载失败，可能是网络波动或登录状态过期
          </span>
          <button
            type="button"
            onClick={() => loadTests(true)}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
          >
            <RefreshCw className="h-3 w-3" strokeWidth={1.8} />
            重试
          </button>
        </div>
      )}
      {entriesError ? (
        <div className="flex items-center justify-between gap-3 rounded-[18px] bg-brand-warning/10 px-4 py-3">
          <span className="text-[13px] font-light leading-relaxed text-brand-ink-soft">
            护肤记录加载失败，可能是网络波动或登录状态过期
          </span>
          <button
            type="button"
            onClick={retryEntries}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
          >
            <RefreshCw className="h-3 w-3" strokeWidth={1.8} />
            重试
          </button>
        </div>
      ) : (
        <DiaryTimeline
          testsOnly
          entries={entries}
          tests={tests}
          loading={!entriesLoaded || !testsLoaded}
          todayStr={todayStr}
          hideTodayCta={showCheckInSection}
          onCheckIn={(existing, dateStr) => setCheckIn({ open: true, existing, dateStr })}
          onDeleteEntry={handleDeleteEntry}
          deletingId={deletingId}
          hasMoreTests={!testsExhausted && tests.length < testsTotal}
          testsLoadingMore={testsLoadingMore}
          onLoadMoreTests={loadMoreTests}
          hasMoreEntries={entriesHasMore}
          entriesLoadingMore={entriesLoadingMore}
          onLoadMoreEntries={loadMoreEntries}
          refreshKey={diaryRefreshKey}
        />
      )}
    </section>
  );

  const openFeedbackView = () => {
    pendingScrollResetRef.current = true;
    onFeedbackViewChange(true);
  };

  return (
    <LazyMotion features={domAnimation}>
      {/* 桌面端标题栏（移动端标题由账户弹层头部显示）：视图切换时标题随视图变化；
          标题右侧承载操作区「去测肤 + 打卡」（常驻可见；仅有过打卡记录时显示，新用户由时间线空态引导）。
          「全部测肤记录」入口在趋势图下方（承接图表摘要 → 明细记录的阅读顺序）。
          内容区可滚动：各视图淡出/淡入切换，同一面板内完成 */}
      <PanelShell
        title={historyView ? "测肤记录" : feedbackView ? "产品使用反馈" : "护肤档案"}
        headerExtra={!isDesktop && !historyView && !feedbackView && showCheckInSection ? panelActions : undefined}
        scrollRef={scrollRef}
        scrollClassName="min-h-0"
      >
                {/* 登录过期：GET 401 的统一提示（与各接口的错误条区分，指向重新登录） */}
                {sessionExpired && (
                  <div
                    role="alert"
                    className="mb-5 flex items-center justify-between gap-3 rounded-[18px] bg-brand-warning/10 px-4 py-3 text-[12px] text-brand-bronze-dark"
                  >
                    <span>登录状态已过期，请重新登录后查看护肤档案</span>
                    <button
                      type="button"
                      onClick={onRequestLogin}
                      className="inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full border border-brand-warning/25 bg-card/70 px-3.5 text-[12px] font-normal text-brand-bronze-dark transition-colors hover:bg-brand-surface-warm"
                    >
                      重新登录
                    </button>
                  </div>
                )}

                <AnimatePresence
                  mode="wait"
                  initial={false}
                  onExitComplete={() => {
                    if (pendingScrollResetRef.current) {
                      scrollRef.current?.scrollTo?.({ top: 0 });
                      pendingScrollResetRef.current = false;
                    }
                  }}
                >
                  {historyView ? (
                    <m.div
                      key="history"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1, transition: { duration: 0.18, ease: "easeOut" } }}
                      exit={{ opacity: 0, transition: { duration: 0.1, ease: "easeIn" } }}
                    >
                      {/* 桌面端返回入口（移动端返回按钮与标题由账户弹层头部承载） */}
                      <div className="mb-4 hidden items-center md:flex">
                        <button
                          type="button"
                          onClick={() => {
                            pendingScrollResetRef.current = true;
                            onHistoryViewChange(false);
                          }}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm cursor-pointer"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                          返回护肤档案
                        </button>
                        {testsTotal > 0 && (
                          <span className="ml-auto text-[12px] font-light tabular-nums text-brand-ink-soft">
                            共 {testsTotal} 条
                          </span>
                        )}
                      </div>
                      <TestHistoryList
                        pageSize={TESTS_PAGE_SIZE}
                        initialPage={lastHistoryPage}
                        initialSessions={lastHistoryPage <= 1 ? tests.slice(0, TESTS_PAGE_SIZE) : undefined}
                        initialTotal={testsTotal}
                        onPageChange={handleHistoryPageChange}
                        onRequestLogin={onRequestLogin}
                      />
                    </m.div>
                  ) : feedbackView ? (
                    <m.div
                      key="feedback"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1, transition: { duration: 0.18, ease: "easeOut" } }}
                      exit={{ opacity: 0, transition: { duration: 0.1, ease: "easeIn" } }}
                    >
                      <div className="mb-4 hidden items-center md:flex">
                        <button
                          type="button"
                          onClick={() => {
                            pendingScrollResetRef.current = true;
                            onFeedbackViewChange(false);
                          }}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm cursor-pointer"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                          返回护肤档案
                        </button>
                      </div>
                      <ProductFeedbackSection />
                    </m.div>
                  ) : (
                    <m.div
                      key="main"
                      className="flex min-h-full flex-col"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1, transition: { duration: 0.18, ease: "easeOut" } }}
                      exit={{ opacity: 0, transition: { duration: 0.1, ease: "easeIn" } }}
                    >
                {/* ===== 登录：概览（肌肤变化 + 打卡记录）+ 时间线 ===== */}
                {isEmpty ? (
                  /* 新用户 hero 空态：跨列居中（价值主张 + 步骤化引导 + 平权双 CTA），
                     步骤列表传达递进：一次测肤 → 生成记录，两次 → 解锁趋势，坚持打卡 → 送积分兑产品；
                     有数据后进入双列布局 */
                  <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
                    <div className="w-full max-w-md rounded-[24px] bg-brand-surface-warm/65 px-5 py-8 md:px-8">
                      <p className="mb-6 text-[16px] font-medium tracking-[0.02em] text-brand-charcoal">
                        开始你的护肤档案
                      </p>
                      <ol className="mx-auto mb-7 flex w-fit flex-col items-start gap-3">
                        <li className="flex items-center gap-2.5">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-card/80 text-[11px] font-medium tabular-nums text-brand-charcoal">
                            1
                          </span>
                          <span className="text-[13.5px] font-light tracking-[0.03em] text-brand-charcoal-light">
                            完成一次测肤，自动生成你的护肤记录
                          </span>
                        </li>
                        <li className="flex items-center gap-2.5">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-card/80 text-[11px] font-medium tabular-nums text-brand-charcoal">
                            2
                          </span>
                          <span className="text-[13.5px] font-light tracking-[0.03em] text-brand-charcoal-light">
                            两次不同日期的测肤后，解锁肌肤变化趋势
                          </span>
                        </li>
                        <li className="flex items-center gap-2.5">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-card/80 text-[11px] font-medium tabular-nums text-brand-charcoal">
                            3
                          </span>
                          <span className="text-[13.5px] font-light tracking-[0.03em] text-brand-charcoal-light">
                            坚持打卡送积分，积分可兑产品
                          </span>
                        </li>
                      </ol>
                      <div className="flex items-center justify-center gap-2.5">
                        <Link
                          href={testEntryHref}
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-brand-selected px-5 text-[13px] font-medium tracking-[0.02em] text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98]"
                        >
                          去测肤
                          <ChevronRight className="h-3.5 w-3.5 text-brand-charcoal/70" strokeWidth={1.8} />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setCheckIn({ open: true, existing: null, dateStr: todayStr })}
                          className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-brand-border/70 bg-card/60 px-5 text-[13px] font-normal tracking-[0.02em] text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98]"
                        >
                          <CalendarCheck className="h-3.5 w-3.5 text-brand-bronze-dark" strokeWidth={1.8} />
                          今日打卡
                        </button>
                      </div>
                    </div>
                  </div>
                ) : isDesktop ? (
                  <div className="grid grid-cols-[minmax(0,1.14fr)_minmax(0,0.86fr)] gap-10">
                    <div className="min-w-0">
                      {dailyCheckInSection}
                      {trendSection}
                    </div>
                    <div className="min-w-0">
                      {timelineSection}
                      <div className="mt-6">
                        <ProductFeedbackEntry onClick={openFeedbackView} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 lg:gap-10">
                    <div className="min-w-0">
                      {checkInRecordsSection}
                      {trendSection}
                    </div>
                    <div className="min-w-0">
                      {timelineSection}
                      <div className="mt-7">
                        <ProductFeedbackEntry onClick={openFeedbackView} />
                      </div>
                    </div>
                  </div>
                )}
                  </m.div>
                )}
                </AnimatePresence>
      </PanelShell>

      {/* 二级弹层：打卡/补打卡（DOM 顺序在弹层主体之后，AccountModal Portal 内自然置顶）；全部记录已改为同面板内视图切换 */}
      <CheckInModal
        isOpen={checkIn.open && !!user}
        existing={checkIn.existing}
        dateStr={checkIn.dateStr ?? undefined}
        rewardPoints={checkIn.existing ? undefined : nextCheckinPoints}
        onClose={() => setCheckIn((s) => ({ ...s, open: false }))}
        onSaved={refreshEntries}
        onAuthExpired={onRequestLogin}
      />
    </LazyMotion>
  );
}
