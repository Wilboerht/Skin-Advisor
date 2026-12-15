"use client";

/**
 * 积分商城面板
 * 一级 tab「积分商城」：积分余额概览 + 兑换好礼 + 我的兑换记录。
 *
 * 数据经子站 BFF（/api/account/points*、/api/account/addresses*）代理官网
 * OAuth 资源端点，兑换/地址/物流全部由官网侧执行（与官网会员中心同一实现）。
 * 礼品来自产品库 pointRedeemable 标记，按当前等级兑礼率折算扣分；
 * 普通档仅累积积分、不开放兑换（redeemRate=null 时展示解锁提示）。
 * 兑换幂等：requestId 由客户端生成；履约由管理端发货。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccountBackHandler } from "@/components/website/AccountBackContext";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Gift,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import dynamic from "next/dynamic";
import { AnimatePresence, m } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { useToast } from "@/components/ui/Toast";
import type { ProductData } from "@/components/website/ProductDrawer";
import { officialImageSrc } from "@/lib/official-assets";
import { PanelShell } from "@/components/website/user-center/PanelShell";
import { POINTS_CHANGED_EVENT, SESSION_EXPIRED_EVENT, fetchWithCsrf } from "@/lib/fetch-client";

/** 与官网 api-client 同语义的轻量封装：非 2xx / success=false 抛错（message 取服务端文案） */
function buildUrl(path: string, params?: Record<string, string | number | undefined>): string {
  if (!params) return path;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

/**
 * 会话失效 / scope 缺失（旧 token 未含 membership）统一处理：
 * 广播会话终结事件，由 UserProvider 清态并引导重新登录。
 */
function dispatchIfAuthError(status: number, code?: string): boolean {
  if (
    typeof window !== "undefined" &&
    (status === 401 || code === "UNAUTHORIZED" || code === "INSUFFICIENT_SCOPE")
  ) {
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
    return true;
  }
  return false;
}

async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const { method = "GET", body } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res =
    method === "GET"
      ? await fetch(path, { ...init, cache: "no-store" })
      : await fetchWithCsrf(path, init);
  const data = (await res.json().catch(() => null)) as {
    success?: boolean;
    data?: T;
    error?: { code?: string; message?: string };
  } | null;
  if (!res.ok || !data?.success) {
    const code = data?.error?.code;
    dispatchIfAuthError(res.status, code);
    throw new Error(data?.error?.message || `请求失败 (${res.status})`);
  }
  return data.data as T;
}

const apiGet = <T,>(
  path: string,
  params?: Record<string, string | number | undefined>
): Promise<T> => apiRequest<T>(buildUrl(path, params));
const apiPost = <T,>(path: string, body?: unknown): Promise<T> =>
  apiRequest<T>(path, { method: "POST", body });

/** effect 内以微任务延迟执行回调（避免 react-hooks/set-state-in-effect 级联渲染告警） */
function deferInEffect(fn: () => unknown): void {
  Promise.resolve().then(fn);
}

// 产品详情抽屉体积较大（图片轮播/富文本/购买链接），仅在用户点击礼品时按需加载
const ProductDrawer = dynamic(
  () => import("@/components/website/ProductDrawer").then((m) => m.ProductDrawer),
  { ssr: false }
);

interface GiftItem {
  id: string;
  name: string;
  description: string | null;
  image: string | null;
  priceYuan: number;
  cost: number | null; // 当前等级所需积分（普通档 null）
  affordable: boolean;
  detail: ProductData; // 详情抽屉数据
}

interface RedemptionRecord {
  id: string;
  productName: string;
  priceYuan: number;
  points: number;
  status: "PENDING" | "FULFILLED" | "CANCELLED";
  recipient: string | null;
  phone: string | null;
  address: string | null;
  carrier: string | null;
  waybillNo: string | null;
  fulfilledAt: string | null;
  createdAt: string;
}

interface TrackingData {
  waybillNo: string;
  carrier: string | null;
  supported: boolean;
  routes: { time: string; description: string; location?: string }[] | null;
  error: string | null;
}

interface GiftsData {
  membershipLevel: string;
  redeemRate: number | null;
  available: number;
  gifts: GiftItem[];
}

interface PointsData {
  available: number;
  recent: {
    id: string;
    type: string;
    amount: number;
    remaining: number | null;
    note: string | null;
    expiresAt: string | null;
    createdAt: string;
  }[];
}

/** 即将过期提示窗口（天） */
const EXPIRING_WINDOW_DAYS = 30;

/** 主视图「我的兑换记录」预览条数（更多记录进「查看全部」子视图） */
const RECORDS_PREVIEW_COUNT = 3;

/** 兑换好礼默认展示条数（超出显示「展开更多」） */
const GIFTS_PREVIEW_COUNT = 4;

/** 展开状态在会话内记忆（面板反复开关不重置） */
const SESSION_KEYS = {
  ledger: "nihplod:points:ledger-open",
  gifts: "nihplod:points:gifts-expanded",
} as const;

interface AddressItem {
  id: string;
  recipient: string;
  phone: string;
  region: string;
  detail: string;
  isDefault: boolean;
}

const REDEMPTION_STATUS_LABELS: Record<RedemptionRecord["status"], string> = {
  PENDING: "待履约",
  FULFILLED: "已履约",
  CANCELLED: "已取消",
};

const REDEMPTION_STATUS_ICONS: Record<RedemptionRecord["status"], typeof Clock> = {
  PENDING: Clock,
  FULFILLED: CheckCircle2,
  CANCELLED: XCircle,
};

const REDEMPTION_STATUS_STYLES: Record<RedemptionRecord["status"], string> = {
  PENDING: "bg-brand-warning/10 text-brand-bronze-dark",
  FULFILLED: "bg-brand-charcoal/10 text-foreground",
  CANCELLED: "bg-muted text-muted-foreground",
};

const POINT_TYPE_LABELS: Record<string, string> = {
  CONSUME: "消费获得",
  REFUND: "退款冲正",
  BIRTHDAY: "生日礼遇",
  CHECKIN: "打卡奖励",
  REDEEM: "积分兑礼",
  EXPIRE: "积分过期",
  ADJUST: "人工调整",
};

function formatDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${formatDate(iso)} ${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
}

/** 产品描述由富文本编辑器存为 HTML（如 <p>...</p>），卡片展示时剥离标签取纯文本 */
function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

/**
 * 礼品图片归一化：官网返回的是主站站内相对路径（/uploads/...），
 * 子站直接渲染会 404，统一补全官网 origin 后再进 state
 * （详情抽屉收到的 detail.images 也已是可直接访问的地址）。
 */
function normalizeGiftImages(data: GiftsData): GiftsData {
  return {
    ...data,
    gifts: data.gifts.map((gift) => ({
      ...gift,
      image: officialImageSrc(gift.image),
      detail: {
        ...gift.detail,
        images: gift.detail.images.flatMap((img) => {
          const url = officialImageSrc(img.url);
          return url ? [{ ...img, url }] : [];
        }),
      },
    })),
  };
}

/**
 * 计算 30 天内即将过期的积分（加载时调用，避免渲染期取当前时间）
 * 仅统计仍有剩余（remaining>0）的发放类流水：FIFO 消耗后仍有效的部分才是真实可损失积分。
 */
function computeExpiringSoon(data: PointsData): { points: number; date: number } | null {
  const now = Date.now();
  const deadline = now + EXPIRING_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  let points = 0;
  let earliest: number | null = null;
  for (const r of data.recent) {
    if (r.amount <= 0 || !r.remaining || r.remaining <= 0 || !r.expiresAt) continue;
    const t = new Date(r.expiresAt).getTime();
    if (Number.isNaN(t) || t <= now || t > deadline) continue;
    points += r.remaining;
    if (earliest === null || t < earliest) earliest = t;
  }
  return points > 0 && earliest !== null ? { points, date: earliest } : null;
}

/** 兑换幂等键生成（仅在事件处理器中调用，避免 React render 纯度规则） */
function createRedeemRequestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function PointsMallPanel({
  active = true,
  onNavigateVip,
}: {
  active?: boolean;
  onNavigateVip?: () => void;
}) {
  const [giftsData, setGiftsData] = useState<GiftsData | null>(null);
  const [giftsLoading, setGiftsLoading] = useState(true);
  const [giftsExpanded, setGiftsExpanded] = useState(false);
  const [pointsData, setPointsData] = useState<PointsData | null>(null);
  const [pointsError, setPointsError] = useState(false);
  // 即将过期积分（加载时计算，避免渲染期调用 Date.now 触发 react-hooks/purity）
  const [expiringSoon, setExpiringSoon] = useState<{ points: number; date: number } | null>(null);
  const [showLedger, setShowLedger] = useState(false);
  const reduceMotion = usePrefersReducedMotion();
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
  }, []);
  // 兑换记录：无限滚动加载（初始 10 条，滚动到底自动加载更多）
  const [redemptions, setRedemptions] = useState<RedemptionRecord[]>([]);
  const [redemptionsLoading, setRedemptionsLoading] = useState(true);
  const [redemptionsError, setRedemptionsError] = useState(false);
  const [redemptionTotal, setRedemptionTotal] = useState(0);
  const [loadingMoreRedemptions, setLoadingMoreRedemptions] = useState(false);
  const [hasMoreRedemptions, setHasMoreRedemptions] = useState(false);
  const [confirmGift, setConfirmGift] = useState<GiftItem | null>(null);
  /** 当前打开详情抽屉的礼品（null 表示关闭） */
  const [detailGift, setDetailGift] = useState<GiftItem | null>(null);
  const [redeeming, setRedeeming] = useState(false);
  // 兑换幂等键：每次打开确认视图只生成一次；失败重试复用同一个 requestId，
  // 避免官网已扣分/建单但响应超时后，用户重点导致重复兑换。
  const [redeemRequestId, setRedeemRequestId] = useState<string | null>(null);
  const redeemingRef = useRef(false);
  const [addresses, setAddresses] = useState<AddressItem[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [addressesError, setAddressesError] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [showNewAddress, setShowNewAddress] = useState(false);
  const [newRecipient, setNewRecipient] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newRegion, setNewRegion] = useState("");
  const [newDetail, setNewDetail] = useState("");
  const [creatingAddress, setCreatingAddress] = useState(false);
  // 面板视图：主视图 / 全部兑换记录 / 兑换详情 / 确认兑换（整版淡入淡出）
  const [view, setView] = useState<"main" | "records" | "detail" | "redeem">("main");
  // 兑换详情返回目标（从主视图或全部记录进入）
  const [detailFrom, setDetailFrom] = useState<"main" | "records">("main");
  const handleSubViewBack = useCallback(() => {
    if (view === "main") return false;
    if (view === "detail") {
      setView(detailFrom);
      return true;
    }
    setView("main");
    return true;
  }, [view, detailFrom]);
  useAccountBackHandler(active && view !== "main" ? handleSubViewBack : null, active);
  const [selectedRedemption, setSelectedRedemption] = useState<RedemptionRecord | null>(null);
  const [tracking, setTracking] = useState<TrackingData | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [copiedWaybill, setCopiedWaybill] = useState(false);
  // 兑换成功面板内提示（自动消失）
  const [redeemSuccess, setRedeemSuccess] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { error: showError } = useToast();

  const loadGiftsData = useCallback(async () => {
    try {
      const res = await fetchWithCsrf("/api/account/points/gifts");
      const data = await res.json();
      if (data.success) {
        setGiftsData(normalizeGiftImages(data.data as GiftsData));
      }
    } catch {
      // 加载失败静默（面板展示失败态，可刷新重试）
    } finally {
      setGiftsLoading(false);
    }
  }, []);

  const loadPointsData = useCallback(async () => {
    setPointsError(false);
    try {
      const res = await fetchWithCsrf("/api/account/points/overview");
      const data = await res.json();
      if (data.success) {
        const points = data.data as PointsData;
        setPointsData(points);
        setExpiringSoon(computeExpiringSoon(points));
      } else if (!dispatchIfAuthError(res.status, data?.error?.code)) {
        setPointsError(true);
      }
    } catch {
      // 失败态由 UI 呈现（可重试）
      setPointsError(true);
    }
  }, []);

  /** 重置加载兑换记录（offset=0） */
  const loadRedemptions = useCallback(async () => {
    setRedemptionsLoading(true);
    setRedemptionsError(false);
    try {
      const data = await apiGet<{ redemptions: RedemptionRecord[]; hasMore: boolean; total: number }>(
        "/api/account/points/redemptions",
        { offset: "0" }
      );
      setRedemptions(data.redemptions);
      setHasMoreRedemptions(data.hasMore);
      setRedemptionTotal(data.total);
    } catch {
      // 失败态由 UI 呈现（可重试）
      setRedemptionsError(true);
    } finally {
      setRedemptionsLoading(false);
    }
  }, []);

  /** 滚动到底加载更多兑换记录（追加） */
  const loadMoreRedemptions = useCallback(async () => {
    if (loadingMoreRedemptions || !hasMoreRedemptions) return;
    setLoadingMoreRedemptions(true);
    try {
      const data = await apiGet<{ redemptions: RedemptionRecord[]; hasMore: boolean }>(
        "/api/account/points/redemptions",
        { offset: String(redemptions.length) }
      );
      setRedemptions((prev) => [...prev, ...data.redemptions]);
      setHasMoreRedemptions(data.hasMore);
    } catch {
      // 静默失败，滚动可重试
    } finally {
      setLoadingMoreRedemptions(false);
    }
  }, [loadingMoreRedemptions, hasMoreRedemptions, redemptions.length]);

  /** 滚动到底部附近时自动加载更多记录（仅在「全部记录」子视图触发） */
  const handleScroll = () => {
    if (view !== "records") return;
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 200) {
      void loadMoreRedemptions();
    }
  };

  const loadAddresses = useCallback(async () => {
    setAddressesLoading(true);
    setAddressesError(false);
    try {
      const data = await apiGet<{ addresses: AddressItem[] }>("/api/account/addresses");
      setAddresses(data.addresses);
      // 默认选中默认地址（无默认则选第一条）
      setSelectedAddressId((prev) => {
        if (prev && data.addresses.some((a) => a.id === prev)) return prev;
        return data.addresses.find((a) => a.isDefault)?.id ?? data.addresses[0]?.id ?? null;
      });
    } catch {
      setAddressesError(true);
    } finally {
      setAddressesLoading(false);
    }
  }, []);

  /** 打开兑换详情：有运单号时拉取物流轨迹（记录来源视图，返回时回到原处） */
  const openRedemptionDetail = (r: RedemptionRecord, from: "main" | "records" = "main") => {
    setSelectedRedemption(r);
    setDetailFrom(from);
    setView("detail");
    setTracking(null);
    setCopiedWaybill(false);
    if (r.waybillNo) {
      void loadTracking(r.id);
    }
  };

  /** 一键复制快递单号 */
  const copyWaybill = async () => {
    if (!selectedRedemption?.waybillNo) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(selectedRedemption.waybillNo);
      } else {
        // 非安全上下文降级：选中文本让用户手动复制
        showError("当前环境不支持一键复制，请长按运单号手动复制");
        return;
      }
      setCopiedWaybill(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => {
        copiedTimerRef.current = null;
        setCopiedWaybill(false);
      }, 1500);
    } catch {
      showError("复制失败，请手动复制");
    }
  };

  /** 拉取物流轨迹（顺丰丰桥） */
  const loadTracking = useCallback(async (redemptionId: string) => {
    setTrackingLoading(true);
    try {
      const res = await fetchWithCsrf(`/api/account/points/redemptions/${redemptionId}/tracking`);
      const data = await res.json();
      if (data.success) {
        setTracking(data.data);
      } else {
        setTracking(null);
      }
    } catch {
      setTracking(null);
    } finally {
      setTrackingLoading(false);
    }
  }, []);

  /** 打开兑换确认视图：加载地址并预选默认地址 */
  const openRedeem = (g: GiftItem) => {
    setConfirmGift(g);
    // 幂等键在打开确认视图时生成一次：失败后重试复用，避免重复扣分/发货
    setRedeemRequestId(createRedeemRequestId());
    setShowNewAddress(false);
    setNewRecipient("");
    setNewPhone("");
    setNewRegion("");
    setNewDetail("");
    setView("redeem");
    void loadAddresses();
  };

  const handleRedeem = async () => {
    if (!confirmGift || redeemingRef.current) return;
    // 极端双击/重入保护：同一确认视图只允许一个在途请求
    redeemingRef.current = true;
    // 复用打开确认视图时生成的幂等键；兜底理论上不会走到
    const requestId = redeemRequestId ?? createRedeemRequestId();

    setRedeeming(true);
    try {
      let addressId = selectedAddressId;

      // 内联新增地址：先创建地址再兑换
      if (showNewAddress) {
        if (!newRecipient.trim()) {
          showError("请填写收货人姓名");
          setRedeeming(false);
          return;
        }
        if (!/^1[3-9]\d{9}$/.test(newPhone)) {
          showError("请输入正确的手机号");
          setRedeeming(false);
          return;
        }
        if (!newRegion.trim()) {
          showError("请填写省市区");
          setRedeeming(false);
          return;
        }
        if (!newDetail.trim()) {
          showError("请填写详细地址");
          setRedeeming(false);
          return;
        }
        setCreatingAddress(true);
        try {
          const created = await apiPost<{ address: AddressItem }>("/api/account/addresses", {
            recipient: newRecipient.trim(),
            phone: newPhone,
            region: newRegion.trim(),
            detail: newDetail.trim(),
            // 地址簿为空时后端自动设为默认
          });
          addressId = created.address.id;
          setSelectedAddressId(created.address.id);
          setShowNewAddress(false);
          await loadAddresses();
        } finally {
          setCreatingAddress(false);
        }
      }

      if (!addressId) {
        showError("请选择收货地址");
        setRedeeming(false);
        return;
      }

      await apiPost("/api/account/points/redeem", {
        productId: confirmGift.id,
        addressId,
        requestId,
      });
      setConfirmGift(null);
      setRedeemRequestId(null);
      setShowNewAddress(false);
      setView("main");
      // 成功提示：5 秒后自动消失
      setRedeemSuccess(true);
      await loadPointsData();
      await loadGiftsData();
      await loadRedemptions();
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      // 官网超时/不可达时结果可能已成功：不要鼓励直接重试，先让用户查兑换记录
      if (/官网服务|UPSTREAM|超时|timeout/i.test(message)) {
        showError("兑换结果未知，请先在「我的兑换记录」中确认，避免重复兑换");
      } else {
        showError(message || "兑换失败，请稍后重试");
      }
    } finally {
      redeemingRef.current = false;
      setRedeeming(false);
    }
  };

  useEffect(() => {
    deferInEffect(loadGiftsData);
    deferInEffect(loadPointsData);
    deferInEffect(loadRedemptions);
  }, [loadGiftsData, loadPointsData, loadRedemptions]);

  // 打卡到账积分后（POINTS_CHANGED_EVENT）静默刷新余额，商城与账本保持一致
  useEffect(() => {
    const onPointsChanged = () => {
      // 余额同时出现在积分明细与礼品快照（available/affordable）中，两者都刷新，
      // 否则打卡到账后大号余额和"可兑换"状态仍是旧值。
      void loadPointsData();
      void loadGiftsData();
    };
    window.addEventListener(POINTS_CHANGED_EVENT, onPointsChanged);
    return () => window.removeEventListener(POINTS_CHANGED_EVENT, onPointsChanged);
  }, [loadPointsData, loadGiftsData]);

  // 视图切换时回到顶部：整版内容淡入淡出后高度变化，避免停留在旧滚动位置
  useEffect(() => {
    scrollRef.current?.scrollTo?.({ top: 0 });
  }, [view]);

  // 兑换成功提示 5 秒后自动消失
  useEffect(() => {
    if (!redeemSuccess) return;
    const timer = setTimeout(() => setRedeemSuccess(false), 5000);
    return () => clearTimeout(timer);
  }, [redeemSuccess]);

  // 会话内记忆展开状态（明细 / 礼品展开），面板反复开关不重置。
  // 用 deferInEffect 延迟一个微任务，满足 react-hooks/set-state-in-effect 规则。
  useEffect(() => {
    deferInEffect(() => {
      try {
        if (sessionStorage.getItem(SESSION_KEYS.ledger) === "1") setShowLedger(true);
        if (sessionStorage.getItem(SESSION_KEYS.gifts) === "1") setGiftsExpanded(true);
      } catch {
        // 隐私模式等场景忽略
      }
    });
  }, []);

  const toggleLedger = () => {
    const next = !showLedger;
    setShowLedger(next);
    try {
      sessionStorage.setItem(SESSION_KEYS.ledger, next ? "1" : "0");
    } catch {
      // 忽略存储失败
    }
  };

  const toggleGiftsExpanded = () => {
    const next = !giftsExpanded;
    setGiftsExpanded(next);
    try {
      sessionStorage.setItem(SESSION_KEYS.gifts, next ? "1" : "0");
    } catch {
      // 忽略存储失败
    }
  };

  /** 主视图预览：兑换记录仅展示最近 N 条 */
  const previewRedemptions = redemptions.slice(0, RECORDS_PREVIEW_COUNT);
  /** 兑换好礼：默认展示 N 条，可展开更多 */
  const visibleGifts = giftsData
    ? giftsExpanded
      ? giftsData.gifts
      : giftsData.gifts.slice(0, GIFTS_PREVIEW_COUNT)
    : [];
  const hiddenGiftsCount = giftsData
    ? Math.max(0, giftsData.gifts.length - GIFTS_PREVIEW_COUNT)
    : 0;
  /** 兑换记录列表（主视图预览与全部记录子视图复用） */
  const renderRedemptionList = (items: RedemptionRecord[], from: "main" | "records") => (
    <div className="space-y-2">
      {items.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-3 text-xs">
          <span className="min-w-0 truncate text-muted-foreground">
            {r.productName}
            <span className="ml-2 text-muted-foreground">{r.points.toLocaleString()} 积分</span>
          </span>
          <span className="flex shrink-0 items-center gap-3">
            <span className="text-muted-foreground">{formatDate(r.createdAt)}</span>
            <button
              type="button"
              onClick={() => openRedemptionDetail(r, from)}
              className="py-1 text-foreground transition-opacity hover:opacity-70 active:opacity-60"
            >
              查看
            </button>
          </span>
        </div>
      ))}
    </div>
  );

  return (
    <>
      <PanelShell
        title="积分商城"
        testId="panel-mall"
        scrollRef={scrollRef}
        onScroll={handleScroll}
      >
        <AnimatePresence mode="wait" initial={false}>
          {view === "main" ? (
            <m.div
              key="main"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
        {/* 兑换成功提示（面板内，可手动关闭，5 秒自动消失） */}
        {redeemSuccess && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-brand-charcoal/5 px-4 py-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-foreground" />
              <p className="text-xs text-foreground">
                兑换成功，礼品将尽快为您寄出，可在「我的兑换记录」中查看发货进度
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRedeemSuccess(false)}
              aria-label="关闭提示"
              className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* 积分余额概览：右下角渐隐水印（Sparkles，向卡片内部淡出，纯装饰） */}
        <div className="relative overflow-hidden rounded-xl border border-border/60 bg-card/40 p-5">
          <Sparkles
            aria-hidden
            strokeWidth={1}
            className="pointer-events-none absolute -bottom-6 -right-6 h-28 w-28 text-foreground/[0.05] [-webkit-mask-image:linear-gradient(to_top_left,black,transparent_75%)] [mask-image:linear-gradient(to_top_left,black,transparent_75%)]"
          />
          <div className="relative flex items-center justify-between">
            <h4 className="text-[15px] font-medium leading-[1.6] text-foreground">积分余额</h4>
            <button
              type="button"
              onClick={toggleLedger}
              aria-expanded={showLedger}
              className="flex items-center gap-0.5 rounded-full border border-border px-3 py-1.5 text-xs font-light text-muted-foreground transition-colors hover:border-input hover:text-foreground active:opacity-70"
            >
              明细
              <ChevronRight
                className={`h-3 w-3 transition-transform duration-200 ${showLedger ? "rotate-90" : ""}`}
              />
            </button>
          </div>
          <div className="relative mt-4 flex items-baseline gap-1.5">
            <p className="text-3xl font-light text-foreground">
              {giftsData ? giftsData.available.toLocaleString() : "—"}
            </p>
            <span className="text-xs text-muted-foreground">积分</span>
          </div>

          {/* 即将过期提醒（常显，不依赖明细展开） */}
          {expiringSoon && (
            <p className="relative mt-3 flex items-center gap-1.5 rounded-lg bg-brand-warning/10 px-3 py-2 text-xs text-brand-bronze-dark">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              {expiringSoon.points.toLocaleString()} 积分将于{" "}
              {formatDate(new Date(expiringSoon.date).toISOString())} 过期，请尽快使用
            </p>
          )}

          {/* 积分明细（可折叠，高度过渡动画） */}
          <AnimatePresence initial={false}>
            {showLedger && (
              <m.div
                key="ledger"
                initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { height: 0, opacity: 0, pointerEvents: "none" }}
                transition={{ duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="relative overflow-hidden"
              >
            <div className="relative mt-4 border-t border-border/60 pt-3">
              {pointsError ? (
                <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                  明细加载失败
                  <button
                    type="button"
                    onClick={() => void loadPointsData()}
                    className="text-foreground transition-opacity hover:opacity-70"
                  >
                    重试
                  </button>
                </div>
              ) : !pointsData ? (
                <div className="flex items-center justify-center gap-1.5 py-4 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> 明细加载中...
                </div>
              ) : pointsData.recent.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">暂无积分明细</p>
              ) : (
                <div className="space-y-2">
                  {pointsData.recent.map((r) => (
                    <div key={r.id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="min-w-0 truncate text-muted-foreground">
                        {POINT_TYPE_LABELS[r.type] ?? r.type}
                        {r.note && (r.type === "CONSUME" || r.type === "CHECKIN" || r.type === "ADJUST")
                          ? `（${r.note.slice(0, 20)}）`
                          : ""}
                      </span>
                      <span className="flex shrink-0 items-center gap-3">
                        <span className="text-muted-foreground">{formatDate(r.createdAt)}</span>
                        <span
                          className={`font-medium ${r.amount >= 0 ? "text-foreground" : "text-muted-foreground"}`}
                        >
                          {r.amount >= 0 ? "+" : ""}
                          {r.amount.toLocaleString()}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
              </m.div>
            )}
          </AnimatePresence>
        </div>

        {/* 兑换好礼 */}
        <div className="mt-6 rounded-xl border border-border/60 bg-card/40 p-5">
          <div className="flex items-center justify-between">
            <h4 className="flex items-center gap-1.5 text-[15px] font-medium leading-[1.6] text-foreground">
              <Gift className="h-4 w-4" />
              兑换好礼
            </h4>
            {giftsData && giftsData.redeemRate !== null && (
              <p className="text-xs text-muted-foreground">按当前会员等级折算所需积分</p>
            )}
          </div>

          {giftsLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : !giftsData ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <p className="text-xs text-muted-foreground">礼品加载失败，请稍后重试</p>
              <button
                type="button"
                onClick={() => void loadGiftsData()}
                className="text-xs text-foreground underline underline-offset-2"
              >
                重新加载
              </button>
            </div>
          ) : giftsData.redeemRate === null ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Lock className="h-3.5 w-3.5" />
                升级银卡会员解锁积分兑换
              </p>
              {onNavigateVip && (
                <button
                  type="button"
                  onClick={onNavigateVip}
                  className="rounded-full border border-border px-4 py-1.5 text-xs text-foreground/75 transition-colors hover:border-brand-charcoal/40 hover:text-foreground"
                >
                  去会员中心
                </button>
              )}
            </div>
          ) : giftsData.gifts.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">暂无上架礼品</p>
          ) : (
            <>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {visibleGifts.map((g) => (
                <div
                  key={g.id}
                  className="flex flex-col justify-between rounded-xl border border-border/60 bg-card/60 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setDetailGift(g)}
                      aria-label={`查看「${g.name}」详情`}
                      className="group flex min-w-0 items-center gap-3 text-left"
                    >
                      {g.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={g.image}
                          alt=""
                          className="h-12 w-12 shrink-0 rounded-lg border border-border/60 object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-medium leading-[1.6] text-foreground transition-colors group-hover:text-foreground">
                          {g.name}
                        </p>
                        {g.description && (
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                            {stripHtml(g.description)}
                          </p>
                        )}
                      </div>
                    </button>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      价格 ¥{g.priceYuan.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-sm font-medium text-foreground">
                      {g.cost?.toLocaleString()} 积分
                    </span>
                    <button
                      type="button"
                      disabled={!g.affordable}
                      onClick={() => openRedeem(g)}
                      className="rounded-full bg-brand-charcoal px-4 py-2 text-xs text-white transition-colors hover:bg-brand-primary active:opacity-80 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                    >
                      {g.affordable ? "兑换" : "积分不足"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {giftsData.gifts.length > GIFTS_PREVIEW_COUNT && (
              <button
                type="button"
                onClick={toggleGiftsExpanded}
                aria-expanded={giftsExpanded}
                className="mx-auto mt-3 flex items-center gap-1 rounded-full border border-border px-4 py-1.5 text-xs text-muted-foreground transition-colors hover:border-input hover:text-foreground active:opacity-70"
              >
                {giftsExpanded ? "收起" : `展开更多（还有 ${hiddenGiftsCount} 件）`}
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${giftsExpanded ? "rotate-180" : ""}`}
                />
              </button>
            )}
            </>
          )}

          {/* 我的兑换记录：主视图仅预览最近 N 条，更多记录进「查看全部」 */}
          <div className="mt-4 border-t border-border/60 pt-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">
                我的兑换记录
                {redemptionTotal > 0 && (
                  <span className="ml-1 font-normal text-muted-foreground">（{redemptionTotal}）</span>
                )}
              </p>
              {redemptionTotal > RECORDS_PREVIEW_COUNT && (
                <button
                  type="button"
                  onClick={() => setView("records")}
                  className="inline-flex items-center gap-0.5 rounded-full border border-border bg-card/40 px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-input hover:bg-card/70 hover:text-foreground active:opacity-70"
                >
                  查看全部
                  <ChevronRight className="h-3 w-3" />
                </button>
              )}
            </div>
            {redemptionsLoading && redemptions.length === 0 ? (
              <div className="flex items-center gap-1.5 py-3 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> 记录加载中...
              </div>
            ) : redemptionsError && redemptions.length === 0 ? (
              <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                记录加载失败
                <button
                  type="button"
                  onClick={() => void loadRedemptions()}
                  className="text-foreground transition-opacity hover:opacity-70"
                >
                  重试
                </button>
              </div>
            ) : redemptions.length === 0 ? (
              <p className="py-2 text-xs text-muted-foreground">暂无兑换记录</p>
            ) : (
              renderRedemptionList(previewRedemptions, "main")
            )}
          </div>
        </div>
            </m.div>
          ) : view === "detail" ? (
            selectedRedemption && (
              <m.div
                key="redemption-detail"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[17px] font-medium leading-[1.6] text-foreground">兑换详情</h4>
                  <button
                    type="button"
                    onClick={() => setView(detailFrom)}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-card/40 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-input hover:bg-card/70 hover:text-foreground"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    返回
                  </button>
                </div>

                <div className="mt-4 rounded-xl border border-border/60 bg-card/40 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-lg font-medium text-foreground">
                      {selectedRedemption.productName}
                    </p>
                    {(() => {
                      const StatusIcon = REDEMPTION_STATUS_ICONS[selectedRedemption.status];
                      return (
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[12px] ${REDEMPTION_STATUS_STYLES[selectedRedemption.status]}`}
                        >
                          <StatusIcon className="h-3 w-3" />
                          {REDEMPTION_STATUS_LABELS[selectedRedemption.status]}
                        </span>
                      );
                    })()}
                  </div>

                  <div className="mt-4 space-y-2.5 border-t border-border/60 pt-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">消耗积分</span>
                      <span className="font-medium text-foreground">
                        {selectedRedemption.points.toLocaleString()} 积分
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">参考价格</span>
                      <span className="text-foreground">
                        ¥{selectedRedemption.priceYuan.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">兑换时间</span>
                      <span className="text-foreground">{formatDate(selectedRedemption.createdAt)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">发货状态</span>
                      {selectedRedemption.status === "FULFILLED" ? (
                        <span className="text-foreground">
                          已发货
                          {selectedRedemption.fulfilledAt
                            ? ` · ${formatDateTime(selectedRedemption.fulfilledAt)}`
                            : ""}
                        </span>
                      ) : selectedRedemption.status === "PENDING" ? (
                        <span className="text-brand-bronze-dark">待发货</span>
                      ) : (
                        <span className="text-muted-foreground">已取消</span>
                      )}
                    </div>
                    {selectedRedemption.address && (
                      <div className="flex items-start justify-between gap-4">
                        <span className="shrink-0 text-muted-foreground">收货信息</span>
                        <span className="text-right text-foreground">
                          {selectedRedemption.recipient}
                          {selectedRedemption.phone && (
                            <span className="ml-2 text-muted-foreground">{selectedRedemption.phone}</span>
                          )}
                          <span className="mt-0.5 block text-muted-foreground">
                            {selectedRedemption.address}
                          </span>
                        </span>
                      </div>
                    )}

                    {/* 物流轨迹（有运单号时查询丰桥轨迹） */}
                    {selectedRedemption.waybillNo && (
                      <div className="border-t border-border/60 pt-4">
                        <p className="mb-3 flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground">
                          物流轨迹
                          <span className="font-normal text-muted-foreground">
                            {selectedRedemption.carrier === "SF" ? "顺丰速运" : "快递"} ·{" "}
                            {selectedRedemption.waybillNo}
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyWaybill()}
                            className="inline-flex items-center gap-0.5 rounded-full border border-border px-2 py-0.5 text-[12px] text-muted-foreground transition-colors hover:border-input hover:text-foreground"
                          >
                            {copiedWaybill ? (
                              <Check className="h-3 w-3 text-foreground" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedWaybill ? "已复制" : "复制"}
                          </button>
                        </p>

                        {trackingLoading ? (
                          <div className="flex items-center gap-1.5 py-3 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> 轨迹查询中...
                          </div>
                        ) : tracking && tracking.supported && tracking.routes && tracking.routes.length > 0 ? (
                          <div>
                            {[...tracking.routes].reverse().map((r, i) => (
                              <div key={i} className="relative flex gap-3 pb-4 last:pb-0">
                                {i < tracking.routes!.length - 1 && (
                                  <span className="absolute left-[5px] top-4 h-full w-px bg-muted" />
                                )}
                                <span
                                  className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                                    i === 0 ? "bg-brand-charcoal" : "bg-muted-foreground/30"
                                  }`}
                                />
                                <div className="min-w-0">
                                  <p className="text-[14px] leading-[1.8] text-foreground">
                                    {r.description}
                                  </p>
                                  <p className="mt-0.5 text-[12px] text-muted-foreground">
                                    {r.location ? `${r.location} · ` : ""}
                                    {formatDateTime(r.time)}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : tracking && tracking.error ? (
                          <div className="flex items-center gap-3 py-2">
                            <p className="text-xs text-muted-foreground">{tracking.error}</p>
                            <button
                              type="button"
                              onClick={() => void loadTracking(selectedRedemption.id)}
                              className="text-xs text-foreground transition-opacity hover:opacity-70"
                            >
                              重试
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-3 py-2">
                            <p className="text-xs text-muted-foreground">物流轨迹暂不可用</p>
                            <button
                              type="button"
                              onClick={() => void loadTracking(selectedRedemption.id)}
                              className="text-xs text-foreground transition-opacity hover:opacity-70"
                            >
                              重新查询
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </m.div>
            )
          ) : view === "records" ? (
            <m.div
              key="records"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[17px] font-medium leading-[1.6] text-foreground">
                  我的兑换记录
                  {redemptionTotal > 0 && (
                    <span className="ml-1.5 text-sm font-normal text-muted-foreground">
                      （{redemptionTotal}）
                    </span>
                  )}
                </h4>
                <button
                  type="button"
                  onClick={() => setView("main")}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-card/40 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-input hover:bg-card/70 hover:text-foreground"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  返回
                </button>
              </div>

              <div className="mt-4 rounded-xl border border-border/60 bg-card/40 p-5">
                {redemptionsLoading && redemptions.length === 0 ? (
                  <div className="flex items-center justify-center gap-1.5 py-6 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> 记录加载中...
                  </div>
                ) : redemptionsError && redemptions.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
                    记录加载失败
                    <button
                      type="button"
                      onClick={() => void loadRedemptions()}
                      className="text-foreground transition-opacity hover:opacity-70"
                    >
                      重试
                    </button>
                  </div>
                ) : redemptions.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">暂无兑换记录</p>
                ) : (
                  <>
                    {renderRedemptionList(redemptions, "records")}
                    {/* 记录不足一屏时滚动事件不触发，提供按钮兜底 */}
                    {hasMoreRedemptions && !loadingMoreRedemptions && (
                      <button
                        type="button"
                        onClick={() => void loadMoreRedemptions()}
                        className="mt-3 w-full rounded-full border border-border py-2 text-xs text-muted-foreground transition-colors hover:border-input hover:text-foreground active:opacity-70"
                      >
                        加载更多
                      </button>
                    )}
                    {loadingMoreRedemptions && (
                      <div className="flex items-center justify-center gap-1.5 py-3 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> 加载中...
                      </div>
                    )}
                    {!hasMoreRedemptions && (
                      <p className="pt-3 text-center text-[12px] text-muted-foreground">已加载全部记录</p>
                    )}
                  </>
                )}
              </div>
            </m.div>
          ) : (
            confirmGift && (
              <m.div
                key="redeem"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[17px] font-medium leading-[1.6] text-foreground">确认兑换</h4>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmGift(null);
                      setRedeemRequestId(null);
                      setShowNewAddress(false);
                      setView("main");
                    }}
                    disabled={redeeming || creatingAddress}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-card/40 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-input hover:bg-card/70 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    返回
                  </button>
                </div>

                {/* 礼品信息卡 */}
                <div className="mt-4 flex items-center gap-3 rounded-xl border border-border/60 bg-card/60 p-4">
                  {confirmGift.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={confirmGift.image}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-lg border border-border/60 object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium leading-[1.6] text-foreground">
                      {confirmGift.name}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      消耗{" "}
                      <span className="font-medium text-foreground">
                        {confirmGift.cost?.toLocaleString()}
                      </span>{" "}
                      积分
                      <span className="mx-1.5 text-muted-foreground">·</span>
                      参考价 ¥{confirmGift.priceYuan.toLocaleString()}
                    </p>
                  </div>
                </div>

                {/* 收货地址 */}
                <div className="mt-4">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5 text-foreground" />
                    收货地址
                    <span className="font-normal text-muted-foreground">
                      （礼品将寄送至所选地址）
                    </span>
                  </p>

                  {addressesLoading ? (
                    <div className="flex items-center gap-1.5 py-4 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> 地址加载中...
                    </div>
                  ) : addressesError ? (
                    <div className="flex items-center justify-between gap-3 border-b border-border py-3">
                      <p className="text-xs text-muted-foreground">地址加载失败，请重试</p>
                      <button
                        type="button"
                        onClick={() => void loadAddresses()}
                        className="text-xs text-foreground underline underline-offset-2"
                      >
                        重试
                      </button>
                    </div>
                  ) : !showNewAddress && addresses.length > 0 ? (
                    <div className="mt-2 space-y-2">
                      {addresses.map((a) => {
                        const isSelected = selectedAddressId === a.id;
                        return (
                          <label
                            key={a.id}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-4 transition-colors ${
                              isSelected
                                ? "border-brand-charcoal bg-brand-charcoal/5"
                                : "border-border hover:border-input"
                            }`}
                          >
                            <input
                              type="radio"
                              name="redeem-address"
                              checked={isSelected}
                              onChange={() => setSelectedAddressId(a.id)}
                              className="mt-0.5 h-3.5 w-3.5 accent-primary"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-foreground">
                                {a.recipient}
                                <span className="ml-2 font-normal text-muted-foreground">
                                  {a.phone}
                                </span>
                                {a.isDefault && (
                                  <span className="ml-2 rounded-full bg-brand-charcoal/10 px-1.5 py-0.5 text-[12px] text-foreground">
                                    默认
                                  </span>
                                )}
                              </p>
                              <p className="mt-0.5 text-[14px] leading-[1.8] text-muted-foreground">
                                {a.region} {a.detail}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  ) : showNewAddress ? null : (
                    <p className="mt-2 py-2 text-xs text-muted-foreground">
                      暂无收货地址，请先填写寄送地址
                    </p>
                  )}

                  {/* 内联新增地址：触发器常驻并暴露 aria-expanded，与「明细」交互语义一致 */}
                  <button
                    type="button"
                    onClick={() => setShowNewAddress((v) => !v)}
                    aria-expanded={showNewAddress}
                    aria-controls="new-redeem-address"
                    className="mt-2 flex items-center gap-1 py-1 text-xs text-foreground transition-colors hover:opacity-70 active:opacity-60"
                  >
                    {showNewAddress ? (
                      <>
                        <ChevronDown className="h-3.5 w-3.5 rotate-180 transition-transform duration-200" />
                        取消新增
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        使用新地址
                      </>
                    )}
                  </button>
                  {showNewAddress && (
                    <div
                      id="new-redeem-address"
                      className="mt-2 space-y-3 rounded-xl border border-border bg-card/50 p-4"
                    >
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <input
                          type="text"
                          maxLength={20}
                          value={newRecipient}
                          onChange={(e) => setNewRecipient(e.target.value)}
                          placeholder="收货人姓名"
                          className="w-full rounded-xl border border-input bg-card/70 px-3 py-2.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand-charcoal md:text-sm"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={11}
                          value={newPhone}
                          onChange={(e) => setNewPhone(e.target.value.replace(/\D/g, ""))}
                          placeholder="收货手机号"
                          className="w-full rounded-xl border border-input bg-card/70 px-3 py-2.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand-charcoal md:text-sm"
                        />
                      </div>
                      <input
                        type="text"
                        maxLength={50}
                        value={newRegion}
                        onChange={(e) => setNewRegion(e.target.value)}
                        placeholder="省市区（如：上海市 浦东新区）"
                        className="w-full rounded-xl border border-input bg-card/70 px-3 py-2.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand-charcoal md:text-sm"
                      />
                      <input
                        type="text"
                        maxLength={120}
                        value={newDetail}
                        onChange={(e) => setNewDetail(e.target.value)}
                        placeholder="详细地址（街道、门牌号等）"
                        className="w-full rounded-xl border border-input bg-card/70 px-3 py-2.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand-charcoal md:text-sm"
                      />
                    </div>
                  )}
                </div>

                {/* 提交 */}
                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    onClick={handleRedeem}
                    disabled={
                      redeeming ||
                      creatingAddress ||
                      (!showNewAddress && !selectedAddressId)
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-brand-charcoal px-8 py-2.5 text-sm text-white transition-colors hover:bg-brand-primary active:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {redeeming || creatingAddress ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Gift className="h-4 w-4" />
                    )}
                    {redeeming || creatingAddress ? "提交中..." : "确认兑换"}
                  </button>
                </div>
              </m.div>
            )
          )}
        </AnimatePresence>
      </PanelShell>

      {/* 产品详情抽屉：Portal 到 body；层级必须高于账户弹层（--z-modal 100100），
          与 LegalDocModal 同层（100110），否则会被用户中心盖住；
          商城场景不展示三方购买入口，底部操作区改为「兑换」 */}
      <ProductDrawer
        isOpen={detailGift !== null}
        onClose={() => setDetailGift(null)}
        product={detailGift?.detail ?? null}
        zIndexClassName="z-[var(--z-modal-nested)]"
        brandLinkEnabled={false}
        actionArea={
          detailGift ? (
            <div>
              <div className="mb-4 text-[17px] font-medium leading-[1.6] text-foreground">积分兑换</div>
              <div className="flex items-baseline justify-between gap-3">
                <p className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-light leading-none text-foreground">
                    {detailGift.cost?.toLocaleString()}
                  </span>
                  <span className="text-xs text-muted-foreground">积分</span>
                </p>
                <span className="shrink-0 text-xs text-muted-foreground">
                  参考价 ¥{detailGift.priceYuan.toLocaleString()}
                </span>
              </div>
              <button
                type="button"
                disabled={!detailGift.affordable}
                onClick={() => {
                  const gift = detailGift;
                  setDetailGift(null);
                  openRedeem(gift);
                }}
                className="mt-5 w-full rounded-full bg-brand-charcoal py-3 text-[14px] tracking-[0.06em] text-white transition-opacity hover:opacity-90 active:opacity-80 disabled:cursor-not-allowed disabled:bg-brand-charcoal/10 disabled:text-muted-foreground"
              >
                {detailGift.affordable ? "立即兑换" : "积分不足"}
              </button>
              <p className="mt-3 text-center text-[12px] leading-relaxed text-muted-foreground">
                兑换后可在「我的兑换记录」中查看发货进度
              </p>
            </div>
          ) : null
        }
      />
    </>
  );
}
