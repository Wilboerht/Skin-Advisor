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
  Coins,
  Copy,
  Gift,
  Loader2,
  Lock,
  MapPin,
  Plus,
  X,
  XCircle,
} from "lucide-react";
import dynamic from "next/dynamic";
import { AnimatePresence, m } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { useToast } from "@/components/ui/Toast";
import type { ProductData } from "@/components/website/ProductDrawer";
import { officialImageSrc } from "@/lib/official-assets";
import { MEMBERSHIP_CARD_BG_IMAGES, getMembershipCardBgImage, getMembershipCardBorderClass } from "@/lib/membership-card-bg";
import { PanelShell } from "@/components/website/user-center/PanelShell";
import { AddressSection } from "@/components/website/account-sections/AddressSection";
import { POINTS_CHANGED_EVENT, SESSION_EXPIRED_EVENT, fetchWithCsrf } from "@/lib/fetch-client";
import { ModalLoadingOverlay, Spinner } from "@/components/ui/Spinner";
import { LoadingImg, useBackgroundImageLoad } from "@/components/ui/LoadingImage";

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
    const err = new Error(data?.error?.message || `请求失败 (${res.status})`) as Error & {
      code?: string;
    };
    err.code = code;
    throw err;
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
  {
    ssr: false,
    loading: () => (
      <ModalLoadingOverlay
        label="正在加载礼品详情..."
        zIndexClassName="z-[var(--z-modal-nested)]"
      />
    ),
  }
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
  /** 官网全量统计的即将过期批次（取最早到期批次），旧接口或开发预览无此字段时按 recent 兜底 */
  expiringSoon?: { points: number; date: string } | null;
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
  PENDING: "bg-brand-warning/15 text-brand-bronze-dark",
  FULFILLED: "bg-brand-charcoal/[0.07] text-brand-charcoal",
  CANCELLED: "bg-white/65 text-brand-ink-soft",
};

const POINT_TYPE_LABELS: Record<string, string> = {
  CONSUME: "消费获得",
  REFUND: "退款冲正",
  BIRTHDAY: "生日礼遇",
  CHECKIN: "打卡奖励",
  REDEEM: "积分兑礼",
  REDEEM_REFUND: "兑换撤销退分",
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

/** 读取当前时间（独立函数，避免在组件作用域内直接调用 Date 触发纯度检查） */
function currentIsoTimestamp(): string {
  return new Date().toISOString();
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
function resolveGiftImage(value?: string | null): string | null {
  if (!value) return null;
  // 本地演示 / 站内自带素材保持原路径，其余按官网资源补全 origin
  if (value.startsWith("/images/")) return value;
  return officialImageSrc(value);
}

type GiftApiRecord = GiftItem & {
  imageUrl?: string | null;
  coverImage?: string | null;
  cover?: string | null;
  images?: Array<{ url?: string | null } | string> | null;
};

function normalizeGiftImages(data: GiftsData): GiftsData {
  return {
    ...data,
    gifts: data.gifts.map((rawGift) => {
      const gift = rawGift as GiftApiRecord;
      const detailImages = (Array.isArray(gift.detail?.images) ? gift.detail.images : []).flatMap(
        (img) => {
          const url = resolveGiftImage(img.url);
          return url ? [{ ...img, url }] : [];
        },
      );
      const firstListImage = Array.isArray(gift.images)
        ? gift.images
            .map((img) => (typeof img === "string" ? img : img?.url))
            .find((value): value is string => Boolean(value))
        : null;
      const image =
        resolveGiftImage(
          gift.image ?? gift.imageUrl ?? gift.coverImage ?? gift.cover ?? firstListImage,
        ) ??
        detailImages[0]?.url ??
        null;
      return {
        ...gift,
        image,
        detail: {
          ...gift.detail,
          images:
            detailImages.length > 0
              ? detailImages
              : image
                ? [{ url: image, alt: gift.name }]
                : [],
        },
      };
    }),
  };
}

/**
 * 计算 30 天内即将过期的积分（加载时调用，避免渲染期取当前时间）
 * 优先使用官网返回的全量统计（expiringSoon，仅最早到期批次且按可用余额封顶）；
 * 仅当旧接口/开发预览无该字段时，按 recent 统计仍有剩余（remaining>0）的发放流水兜底。
 */
function computeExpiringSoon(data: PointsData): { points: number; date: number } | null {
  const now = Date.now();
  if (data.expiringSoon) {
    const date = new Date(data.expiringSoon.date).getTime();
    if (data.expiringSoon.points > 0 && !Number.isNaN(date)) {
      return { points: data.expiringSoon.points, date };
    }
  }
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

/** 礼品缩略图：有图显示图片（加载中显示骨架+转圈），缺图或加载失败时回退为暖色礼盒占位 */
function GiftThumb({
  src,
  alt,
  className,
}: {
  src?: string | null;
  alt: string;
  className: string;
}) {
  return (
    <LoadingImg
      src={src}
      alt={alt}
      wrapperClassName={className}
      className="object-cover"
      spinnerSize="sm"
      fallback={
        <span
          aria-hidden="true"
          className={`flex items-center justify-center bg-brand-surface-warm/80 text-brand-ink-soft/50 ${className}`}
        >
          <Gift className="h-5 w-5" strokeWidth={1.6} />
        </span>
      }
    />
  );
}

/** 兑换幂等键生成（仅在事件处理器中调用，避免 React render 纯度规则） */
function createRedeemRequestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

type MallView = "main" | "records" | "detail" | "redeem" | "redeem-address";

function mallViewTitle(view: MallView): string | null {
  if (view === "records") return "我的兑换记录";
  if (view === "detail") return "兑换详情";
  if (view === "redeem") return "确认兑换";
  if (view === "redeem-address") return "新增收货地址";
  return null;
}

export function PointsMallPanel({
  active = true,
  onTitleChange,
  onNavigateVip,
}: {
  active?: boolean;
  onTitleChange?: (title: string | null) => void;
  onNavigateVip?: () => void;
}) {
  const [giftsData, setGiftsData] = useState<GiftsData | null>(null);
  const [giftsLoading, setGiftsLoading] = useState(true);
  const [giftsExpanded, setGiftsExpanded] = useState(false);
  const [pointsData, setPointsData] = useState<PointsData | null>(null);
  const [pointsError, setPointsError] = useState(false);
  const [pointsLoading, setPointsLoading] = useState(true);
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
  const [loadMoreRedemptionsError, setLoadMoreRedemptionsError] = useState(false);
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
  // 面板视图：主视图 / 全部兑换记录 / 兑换详情 / 确认兑换（整版淡入淡出）
  const [view, setView] = useState<MallView>("main");
  const [pendingScrollReset, setPendingScrollReset] = useState(false);
  const changeView = useCallback(
    (next: MallView) => {
      if (next !== view) setPendingScrollReset(true);
      setView(next);
      onTitleChange?.(mallViewTitle(next));
    },
    [view, onTitleChange],
  );
  // 兑换详情返回目标（从主视图或全部记录进入）
  const [detailFrom, setDetailFrom] = useState<"main" | "records">("main");
  const handleSubViewBack = useCallback(() => {
    if (view === "main") return false;
    if (view === "detail") {
      changeView(detailFrom);
      return true;
    }
    if (view === "redeem-address") {
      changeView("redeem");
      return true;
    }
    if (view === "redeem") {
      if (!redeeming) {
        setConfirmGift(null);
        setRedeemRequestId(null);
        changeView("main");
      }
      return true;
    }
    changeView("main");
    return true;
  }, [view, detailFrom, changeView, redeeming]);
  useAccountBackHandler(active && view !== "main" ? handleSubViewBack : null, active);
  const [selectedRedemption, setSelectedRedemption] = useState<RedemptionRecord | null>(null);
  const [tracking, setTracking] = useState<TrackingData | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [copiedWaybill, setCopiedWaybill] = useState(false);
  // 兑换成功面板内提示（自动消失）
  const [redeemSuccess, setRedeemSuccess] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { error: showError } = useToast();

  const loadGiftsData = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (!silent) setGiftsLoading(true);
    try {
      const res = await fetchWithCsrf("/api/account/points/gifts");
      const data = await res.json();
      if (data.success) {
        setGiftsData(normalizeGiftImages(data.data as GiftsData));
      }
    } catch {
      // 加载失败静默（面板展示失败态，可刷新重试）
    } finally {
      if (!silent) setGiftsLoading(false);
    }
  }, []);

  const loadPointsData = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    setPointsError(false);
    if (!silent) setPointsLoading(true);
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
    } finally {
      if (!silent) setPointsLoading(false);
    }
  }, []);

  /** 重置加载兑换记录（offset=0） */
  const loadRedemptions = useCallback(async () => {
    setRedemptionsLoading(true);
    setRedemptionsError(false);
    setLoadMoreRedemptionsError(false);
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
    setLoadMoreRedemptionsError(false);
    try {
      const data = await apiGet<{ redemptions: RedemptionRecord[]; hasMore: boolean }>(
        "/api/account/points/redemptions",
        { offset: String(redemptions.length) }
      );
      setRedemptions((prev) => [...prev, ...data.redemptions]);
      setHasMoreRedemptions(data.hasMore);
    } catch {
      // 滚动触发的加载失败不弹 toast（避免反复滚动刷屏），按钮区展示失败态可重试
      setLoadMoreRedemptionsError(true);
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
    changeView("detail");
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
    changeView("redeem");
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
      const addressId = selectedAddressId;
      if (!addressId) {
        showError("请选择收货地址");
        setRedeeming(false);
        return;
      }

      const redeemedGift = confirmGift;
      const redeemedAddress = addresses.find((a) => a.id === addressId) ?? null;
      const existingRedemptionIds = new Set(redemptions.map((r) => r.id));
      const redeemResult = await apiPost<{
        id?: unknown;
        redemptionId?: unknown;
        redemption?: { id?: unknown };
      }>("/api/account/points/redeem", {
        productId: redeemedGift.id,
        addressId,
        requestId,
        expectedPoints: redeemedGift.cost,
      });
      const newRedemptionId =
        typeof redeemResult?.id === "string"
          ? redeemResult.id
          : typeof redeemResult?.redemptionId === "string"
            ? redeemResult.redemptionId
            : typeof redeemResult?.redemption?.id === "string"
              ? redeemResult.redemption.id
              : undefined;
      setConfirmGift(null);
      setRedeemRequestId(null);
      // 成功提示：5 秒后自动消失
      setRedeemSuccess(true);
      await loadPointsData({ silent: true });
      await loadGiftsData({ silent: true });

      // 刷新兑换记录并直接打开本次新建的记录详情
      let latestRedemptions: RedemptionRecord[] = [];
      try {
        const data = await apiGet<{ redemptions: RedemptionRecord[]; hasMore: boolean; total: number }>(
          "/api/account/points/redemptions",
          { offset: "0" }
        );
        latestRedemptions = data.redemptions ?? [];
        setRedemptions(latestRedemptions);
        setHasMoreRedemptions(Boolean(data.hasMore));
        setRedemptionTotal(data.total ?? latestRedemptions.length);
      } catch {
        // 记录拉取失败时仍用本地信息构造详情，避免兑换成功后无处可看
      }
      const newestFirst = [...latestRedemptions].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      const newlyAppeared = newestFirst.filter((r) => !existingRedemptionIds.has(r.id));
      const createdFromList =
        (newRedemptionId ? newestFirst.find((r) => r.id === newRedemptionId) : undefined) ??
        newlyAppeared.find((r) => r.productName === redeemedGift.name) ??
        newlyAppeared[0];
      // 官网记录存在写入延迟（或本地预览不落库）：用本次兑换信息先打开详情，避免退回商城首页
      const createdRedemption: RedemptionRecord = createdFromList ?? {
        id: newRedemptionId ?? `local-${requestId}`,
        productName: redeemedGift.name,
        priceYuan: redeemedGift.priceYuan,
        points: redeemedGift.cost ?? 0,
        status: "PENDING",
        recipient: redeemedAddress?.recipient ?? null,
        phone: redeemedAddress?.phone ?? null,
        address: redeemedAddress
          ? `${redeemedAddress.region ?? ""} ${redeemedAddress.detail ?? ""}`.trim() || null
          : null,
        carrier: null,
        waybillNo: null,
        fulfilledAt: null,
        createdAt: currentIsoTimestamp(),
      };
      if (!createdFromList) {
        setRedemptions((prev) => [createdRedemption, ...prev.filter((r) => r.id !== createdRedemption.id)]);
        setRedemptionTotal((prev) => prev + 1);
      }
      openRedemptionDetail(createdRedemption, "main");
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      const code = e && typeof e === "object" ? (e as { code?: string }).code : undefined;
      if (code === "PRICE_CHANGED") {
        showError("礼品所需积分已变化，已刷新礼品列表，请重新确认后兑换");
        setConfirmGift(null);
        setRedeemRequestId(null);
        await Promise.all([loadGiftsData(), loadPointsData()]);
      } else if (/官网服务|UPSTREAM|超时|timeout/i.test(message)) {
        // 官网超时/不可达时结果可能已成功：不要鼓励直接重试，先让用户查兑换记录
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
      void loadPointsData({ silent: true });
      void loadGiftsData({ silent: true });
    };
    window.addEventListener(POINTS_CHANGED_EVENT, onPointsChanged);
    return () => window.removeEventListener(POINTS_CHANGED_EVENT, onPointsChanged);
  }, [loadPointsData, loadGiftsData]);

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
    <div className="space-y-2.5">
      {items.map((r) => (
        <div
          key={r.id}
          className="flex items-center justify-between gap-3 rounded-[16px] bg-card/65 px-3.5 py-3"
        >
          <span className="min-w-0 truncate">
            <span className="text-[13.5px] font-medium text-brand-charcoal">{r.productName}</span>
            <span className="ml-2 text-[11.5px] font-light tabular-nums text-brand-ink-soft">
              {r.points.toLocaleString()} 积分
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="text-[11.5px] font-light tabular-nums text-brand-ink-soft">
              {formatDate(r.createdAt)}
            </span>
            <button
              type="button"
              onClick={() => openRedemptionDetail(r, from)}
              className="inline-flex h-7 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/70 px-2.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98]"
            >
              查看
            </button>
          </span>
        </div>
      ))}
    </div>
  );

  const balanceBgImage =
    getMembershipCardBgImage(giftsData?.membershipLevel) ??
    MEMBERSHIP_CARD_BG_IMAGES.REGULAR;
  const balanceBgLoaded = useBackgroundImageLoad(balanceBgImage);
  const balanceTierBorderClass = getMembershipCardBorderClass(giftsData?.membershipLevel);

  return (
    <>
      <PanelShell
        title={mallViewTitle(view) ?? "积分商城"}
        testId="panel-mall"
        scrollRef={scrollRef}
        onScroll={handleScroll}
      >
        <AnimatePresence
          mode="wait"
          initial={false}
          onExitComplete={() => {
            if (pendingScrollReset) {
              scrollRef.current?.scrollTo?.({ top: 0 });
              setPendingScrollReset(false);
            }
          }}
        >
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
          <div role="status" aria-live="polite" className="mb-4 flex items-center justify-between gap-3 rounded-[18px] bg-brand-surface-warm/70 px-4 py-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-charcoal" strokeWidth={1.7} />
              <p className="text-[12px] font-light leading-relaxed text-brand-charcoal">
                兑换成功，礼品将尽快为您寄出，可在「我的兑换记录」中查看发货进度
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRedeemSuccess(false)}
              aria-label="关闭提示"
              className="shrink-0 text-brand-ink-soft transition-colors hover:text-brand-charcoal cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* 积分余额概览：余额 + 明细入口；展开后显示流水 */}
        <div className={`group relative isolate overflow-hidden rounded-[24px] border bg-brand-surface-warm/55 p-4 ${balanceTierBorderClass}`}>
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 -z-10 bg-cover bg-center transition-[opacity,transform] duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none ${balanceBgLoaded ? "opacity-80" : "opacity-0"}`}
            style={{ backgroundImage: `url(${balanceBgImage})` }}
          />
          {!balanceBgLoaded && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -z-10 animate-pulse bg-brand-surface-warm/60 motion-reduce:animate-none"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-br from-[#FBF8F1]/85 via-[#FBF8F1]/50 to-[#FBF8F1]/15"
          />
          <div className="flex items-start justify-between gap-2 min-[360px]:gap-3">
            <div className="flex min-w-0 items-start gap-2.5 min-[360px]:gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card/85 text-brand-bronze-dark min-[360px]:h-10 min-[360px]:w-10">
                <Coins className="h-[18px] w-[18px]" strokeWidth={1.65} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[12px] font-light tracking-[0.03em] text-brand-ink-soft">
                  积分余额
                </p>
                <p className="mt-1.5 flex items-center gap-1.5">
                  <span className="inline-flex h-[28px] items-center text-[clamp(23px,6.5vw,28px)] font-medium leading-none tabular-nums tracking-[-0.01em] text-brand-charcoal">
                    {giftsData ? (
                      giftsData.available.toLocaleString()
                    ) : giftsLoading ? (
                      <Spinner size="md" className="text-brand-bronze-dark/60" />
                    ) : (
                      "—"
                    )}
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-[12px] font-light text-brand-ink-soft">
                    积分
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleLedger}
              aria-expanded={showLedger}
              aria-controls="points-mall-ledger"
              className="inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full bg-card/75 px-2.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-card active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[360px]:px-3.5"
            >
              {showLedger ? "收起" : "明细"}
            </button>
          </div>

          {/* 即将过期提醒（常显，不依赖明细展开） */}
          {expiringSoon && (
            <p role="status" className="relative mt-3 flex items-start gap-1.5 text-[11.5px] font-light leading-relaxed text-brand-bronze-dark">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                {expiringSoon.points.toLocaleString()} 积分将于{" "}
                {formatDate(new Date(expiringSoon.date).toISOString())} 过期，
                <br className="min-[360px]:hidden" aria-hidden="true" />
                请尽快使用
              </span>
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
                id="points-mall-ledger"
                className="relative overflow-hidden"
              >
                <div className="mt-3 overflow-hidden rounded-[18px] bg-card/70 px-3.5 py-1">
                  {pointsError ? (
                    <div className="flex min-h-[80px] flex-col items-center justify-center gap-2.5 text-[12px] font-light text-brand-ink-soft">
                      明细加载失败
                      <button
                        type="button"
                        onClick={() => void loadPointsData()}
                        disabled={pointsLoading}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-brand-border/70 bg-card/70 px-3 text-[11.5px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm disabled:cursor-wait disabled:opacity-60"
                      >
                        {pointsLoading && <Spinner size="xs" />}
                        {pointsLoading ? "重试中..." : "重试"}
                      </button>
                    </div>
                  ) : !pointsData ? (
                    <div className="flex min-h-[80px] items-center justify-center gap-2 text-[12px] font-light text-brand-ink-soft">
                      <Spinner size="sm" /> 明细加载中...
                    </div>
                  ) : pointsData.recent.length === 0 ? (
                    <div className="flex flex-col items-center gap-1.5 py-5 text-center">
                      <Clock className="h-4 w-4 text-brand-ink-soft/45" strokeWidth={1.6} />
                      <p className="text-[12px] font-light text-brand-ink-soft">
                        暂无积分明细
                      </p>
                    </div>
                  ) : (
                    pointsData.recent.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-3 border-b border-brand-charcoal/[0.06] py-2.5 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-light leading-[1.5] text-brand-charcoal">
                            {POINT_TYPE_LABELS[r.type] ?? r.type}
                            {r.note && (r.type === "CONSUME" || r.type === "CHECKIN" || r.type === "ADJUST")
                              ? `（${r.note.slice(0, 20)}）`
                              : ""}
                          </p>
                          <p className="mt-0.5 text-[11px] font-light leading-none tabular-nums text-brand-ink-soft">
                            {formatDate(r.createdAt)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 text-[13px] font-medium tabular-nums ${
                            r.amount >= 0 ? "text-brand-charcoal" : "text-brand-ink-soft"
                          }`}
                        >
                          {r.amount >= 0 ? "+" : ""}
                          {r.amount.toLocaleString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </m.div>
            )}
          </AnimatePresence>
        </div>

        {/* 兑换好礼 */}
        <div className="mt-6">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h4 className="text-[14.5px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
              兑换好礼
            </h4>
            {giftsData && giftsData.redeemRate !== null && (
              <p className="text-right text-[11.5px] font-light text-brand-ink-soft">
                按当前会员等级折算所需积分
              </p>
            )}
          </div>

          {giftsLoading ? (
            <div className="flex min-h-[160px] items-center justify-center rounded-[24px] bg-brand-surface-warm/60">
              <Spinner size="lg" className="h-5 w-5 text-brand-bronze-dark/70" label="礼品加载中" />
            </div>
          ) : !giftsData ? (
            <div className="flex min-h-[150px] flex-col items-center justify-center gap-3 rounded-[24px] bg-brand-surface-warm/60 text-[12.5px] font-light text-brand-ink-soft">
              礼品加载失败，请稍后重试
              <button
                type="button"
                onClick={() => void loadGiftsData()}
                className="inline-flex h-8 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
              >
                重新加载
              </button>
            </div>
          ) : giftsData.redeemRate === null ? (
            <div className="flex min-h-[170px] flex-col items-center justify-center gap-2 rounded-[24px] bg-brand-surface-warm/60 px-4 py-7 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-card/75 text-brand-ink-soft/65">
                <Lock className="h-[18px] w-[18px]" strokeWidth={1.6} />
              </span>
              <p className="text-[13px] font-medium text-brand-charcoal">升级银卡会员解锁积分兑换</p>
              <p className="text-[12px] font-light leading-relaxed text-brand-ink-soft">
                银卡及以上会员可使用积分兑换好礼
              </p>
              {onNavigateVip && (
                <button
                  type="button"
                  onClick={onNavigateVip}
                  className="mt-1.5 inline-flex h-9 cursor-pointer items-center rounded-full bg-brand-selected px-4 text-[12.5px] font-medium text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98]"
                >
                  去会员中心
                </button>
              )}
            </div>
          ) : giftsData.gifts.length === 0 ? (
            <div className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-[24px] bg-brand-surface-warm/60 px-4 py-7 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-card/75 text-brand-ink-soft/65">
                <Gift className="h-[18px] w-[18px]" strokeWidth={1.6} />
              </span>
              <p className="text-[13px] font-medium text-brand-charcoal">暂无上架礼品</p>
              <p className="text-[12px] font-light text-brand-ink-soft">礼品正在准备中，敬请期待</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {visibleGifts.map((g) => (
                  <div
                    key={g.id}
                    className="group flex items-center gap-3 rounded-[24px] bg-brand-surface-warm/65 p-4"
                  >
                    <button
                      type="button"
                      onClick={() => setDetailGift(g)}
                      aria-label={`查看「${g.name}」详情`}
                      className="shrink-0 cursor-pointer"
                    >
                      <GiftThumb
                        src={g.image}
                        alt={g.name}
                        className="h-16 w-16 rounded-[14px] border border-white/70"
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setDetailGift(g)}
                        className="block w-full text-left cursor-pointer"
                      >
                        <p className="truncate text-[14.5px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
                          {g.name}
                        </p>
                        {g.description && (
                          <p className="mt-0.5 line-clamp-1 text-[12.5px] font-light leading-[1.7] text-brand-ink-soft/90">
                            {stripHtml(g.description)}
                          </p>
                        )}
                      </button>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <p className="flex items-baseline gap-1">
                          <span className="text-[16px] font-medium leading-none tabular-nums text-brand-charcoal">
                            {g.cost?.toLocaleString() ?? "—"}
                          </span>
                          <span className="text-[11.5px] font-light text-brand-ink-soft">积分</span>
                        </p>
                        <button
                          type="button"
                          disabled={!g.affordable}
                          onClick={() => openRedeem(g)}
                          className={`inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-[12px] transition-colors active:scale-[0.98] ${
                            g.affordable
                              ? "cursor-pointer bg-brand-selected font-medium text-brand-charcoal hover:bg-brand-selected/85"
                              : "cursor-not-allowed bg-card/50 font-normal text-brand-ink-soft/70"
                          }`}
                        >
                          {g.affordable ? "兑换" : "积分不足"}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {giftsData.gifts.length > GIFTS_PREVIEW_COUNT && (
                <button
                  type="button"
                  onClick={toggleGiftsExpanded}
                  aria-expanded={giftsExpanded}
                  className="mt-3 flex h-10 w-full cursor-pointer items-center justify-center gap-1 rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12.5px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98]"
                >
                  {giftsExpanded ? "收起" : `展开更多（还有 ${hiddenGiftsCount} 件）`}
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-brand-ink-soft/70 transition-transform duration-200 ${
                      giftsExpanded ? "rotate-180" : ""
                    }`}
                    strokeWidth={1.7}
                  />
                </button>
              )}
            </>
          )}
        </div>

        {/* 我的兑换记录：主视图仅预览最近 N 条，更多记录进「查看全部」 */}
        <div className="mt-6">
          <h4 className="mb-3 text-[14.5px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
            我的兑换记录
            {redemptionTotal > 0 && (
              <span className="ml-1.5 text-[11.5px] font-light text-brand-ink-soft">
                （{redemptionTotal}）
              </span>
            )}
          </h4>
          <div className="rounded-[24px] bg-brand-surface-warm/65 p-4">
            {redemptionsLoading && redemptions.length === 0 ? (
              <div className="flex min-h-[88px] items-center justify-center gap-2 text-[12px] font-light text-brand-ink-soft">
                <Spinner size="sm" /> 记录加载中...
              </div>
            ) : redemptionsError && redemptions.length === 0 ? (
              <div className="flex min-h-[88px] flex-col items-center justify-center gap-2.5 text-[12px] font-light text-brand-ink-soft">
                记录加载失败
                <button
                  type="button"
                  onClick={() => void loadRedemptions()}
                  className="inline-flex h-7 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/70 px-3 text-[11.5px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
                >
                  重新加载
                </button>
              </div>
            ) : redemptions.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 py-5 text-center">
                <Clock className="h-4 w-4 text-brand-ink-soft/45" strokeWidth={1.6} />
                <p className="text-[12px] font-light text-brand-ink-soft">暂无兑换记录</p>
              </div>
            ) : (
              renderRedemptionList(previewRedemptions, "main")
            )}
          </div>
          {redemptionTotal > RECORDS_PREVIEW_COUNT && (
            <button
              type="button"
              onClick={() => changeView("records")}
              className="mt-3 flex h-10 w-full cursor-pointer items-center justify-center gap-1 rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12.5px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98]"
            >
              查看全部
              <ChevronRight className="h-3.5 w-3.5 text-brand-ink-soft/70" strokeWidth={1.7} />
            </button>
          )}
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
                className="max-w-xl"
              >
                <div className="mb-4 hidden items-center md:flex">
                  <button
                    type="button"
                    onClick={handleSubViewBack}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-brand-border/70 bg-card/60 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                    返回{detailFrom === "records" ? "兑换记录" : "积分商城"}
                  </button>
                </div>

                <div className="rounded-[24px] bg-brand-surface-warm/65 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-light tracking-[0.04em] text-brand-ink-soft">
                        兑换礼品
                      </p>
                      <p className="mt-1 text-[16px] font-medium leading-snug tracking-[0.01em] text-brand-charcoal">
                        {selectedRedemption.productName}
                      </p>
                    </div>
                    {(() => {
                      const StatusIcon = REDEMPTION_STATUS_ICONS[selectedRedemption.status];
                      return (
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-normal ${REDEMPTION_STATUS_STYLES[selectedRedemption.status]}`}
                        >
                          <StatusIcon className="h-3 w-3" strokeWidth={1.8} />
                          {REDEMPTION_STATUS_LABELS[selectedRedemption.status]}
                        </span>
                      );
                    })()}
                  </div>

                  <div className="mt-3.5 flex items-baseline justify-between gap-3 rounded-[18px] bg-card/70 px-4 py-3">
                    <p className="flex items-baseline gap-1.5">
                      <span className="text-[20px] font-medium leading-none tabular-nums text-brand-charcoal">
                        {selectedRedemption.points.toLocaleString()}
                      </span>
                      <span className="text-[12px] font-light text-brand-ink-soft">积分</span>
                    </p>
                    <span className="text-[12px] font-light text-brand-ink-soft">
                      参考价 ¥{selectedRedemption.priceYuan.toLocaleString()}
                    </span>
                  </div>

                  <div className="mt-4 space-y-3 text-[12.5px]">
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-light text-brand-ink-soft">兑换时间</span>
                      <span className="text-brand-charcoal">{formatDate(selectedRedemption.createdAt)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-light text-brand-ink-soft">发货状态</span>
                      {selectedRedemption.status === "FULFILLED" ? (
                        <span className="text-brand-charcoal">
                          已发货
                          {selectedRedemption.fulfilledAt
                            ? ` · ${formatDateTime(selectedRedemption.fulfilledAt)}`
                            : ""}
                        </span>
                      ) : selectedRedemption.status === "PENDING" ? (
                        <span className="font-medium text-brand-bronze-dark">待发货</span>
                      ) : (
                        <span className="text-brand-ink-soft">已取消</span>
                      )}
                    </div>
                    {selectedRedemption.address && (
                      <div className="rounded-[18px] bg-card/70 px-4 py-3.5">
                        <p className="text-[11.5px] font-light tracking-[0.03em] text-brand-ink-soft">
                          收货信息
                        </p>
                        <p className="mt-1.5 text-[13.5px] font-medium tracking-[0.01em] text-brand-charcoal">
                          {selectedRedemption.recipient}
                          {selectedRedemption.phone && (
                            <span className="ml-2 text-[12px] font-light tabular-nums text-brand-ink-soft">
                              {selectedRedemption.phone}
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-[12.5px] font-light leading-[1.8] text-brand-ink-soft/90">
                          {selectedRedemption.address}
                        </p>
                      </div>
                    )}
                    {selectedRedemption.status === "PENDING" && !selectedRedemption.waybillNo && (
                      <p className="rounded-[18px] bg-card/60 px-4 py-3 text-[12px] font-light leading-relaxed text-brand-ink-soft">
                        礼品备货中，发货后将在此更新物流信息
                      </p>
                    )}
                  </div>
                </div>

                {selectedRedemption.waybillNo && (
                  <section className="mt-3 rounded-[24px] bg-brand-surface-warm/65 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium leading-[1.5] text-brand-charcoal">
                          物流轨迹
                        </p>
                        <p className="mt-0.5 truncate text-[12px] font-light text-brand-ink-soft">
                          {selectedRedemption.carrier === "SF" ? "顺丰速运" : "快递"} ·{" "}
                          {selectedRedemption.waybillNo}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyWaybill()}
                        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-brand-border/70 bg-card/70 px-3 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98]"
                      >
                        {copiedWaybill ? (
                          <Check className="h-3 w-3" strokeWidth={2} />
                        ) : (
                          <Copy className="h-3 w-3" strokeWidth={1.7} />
                        )}
                        {copiedWaybill ? "已复制" : "复制"}
                      </button>
                    </div>

                    <div className="mt-3.5">
                      {trackingLoading ? (
                        <div className="flex min-h-[88px] items-center justify-center gap-2 rounded-[18px] bg-card/65 text-[12px] font-light text-brand-ink-soft">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> 轨迹查询中...
                        </div>
                      ) : tracking && tracking.supported && tracking.routes && tracking.routes.length > 0 ? (
                        <div className="rounded-[18px] bg-card/65 px-4 py-4">
                          {[...tracking.routes].reverse().map((r, i) => (
                            <div key={i} className="relative flex gap-3 pb-4 last:pb-0">
                              {i < tracking.routes!.length - 1 && (
                                <span className="absolute left-[5px] top-4 h-full w-px bg-brand-charcoal/10" />
                              )}
                              <span
                                className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                                  i === 0 ? "bg-brand-charcoal" : "bg-brand-charcoal/20"
                                }`}
                              />
                              <div className="min-w-0">
                                <p className="text-[13px] leading-[1.8] text-brand-charcoal">
                                  {r.description}
                                </p>
                                <p className="mt-0.5 text-[11.5px] font-light text-brand-ink-soft">
                                  {r.location ? `${r.location} · ` : ""}
                                  {formatDateTime(r.time)}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : tracking && tracking.error ? (
                        <div className="flex min-h-[72px] flex-wrap items-center justify-center gap-3 rounded-[18px] bg-card/65 px-4 text-center">
                          <p className="text-[12px] font-light text-brand-ink-soft">{tracking.error}</p>
                          <button
                            type="button"
                            onClick={() => void loadTracking(selectedRedemption.id)}
                            className="inline-flex h-8 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/70 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
                          >
                            重试
                          </button>
                        </div>
                      ) : (
                        <div className="flex min-h-[72px] flex-wrap items-center justify-center gap-3 rounded-[18px] bg-card/65 px-4 text-center">
                          <p className="text-[12px] font-light text-brand-ink-soft">物流轨迹暂不可用</p>
                          <button
                            type="button"
                            onClick={() => void loadTracking(selectedRedemption.id)}
                            className="inline-flex h-8 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/70 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
                          >
                            重新查询
                          </button>
                        </div>
                      )}
                    </div>
                  </section>
                )}
              </m.div>
            )
          ) : view === "records" ? (
            <m.div
              key="records"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="max-w-2xl"
            >
              <div className="mb-4 hidden items-center justify-between gap-3 md:flex">
                <button
                  type="button"
                  onClick={() => changeView("main")}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98] cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                  返回积分商城
                </button>
                {redemptionTotal > 0 && (
                  <span className="text-[12px] font-light tabular-nums text-brand-ink-soft">
                    共 {redemptionTotal} 条
                  </span>
                )}
              </div>

              <div className="rounded-[24px] bg-brand-surface-warm/65 p-4">
                {redemptionsLoading && redemptions.length === 0 ? (
                  <div className="flex min-h-[140px] items-center justify-center gap-2 text-[12.5px] font-light text-brand-ink-soft">
                    <Loader2 className="h-4 w-4 animate-spin text-brand-bronze-dark/70" /> 记录加载中...
                  </div>
                ) : redemptionsError && redemptions.length === 0 ? (
                  <div className="flex min-h-[140px] flex-col items-center justify-center gap-3 text-[12.5px] font-light text-brand-ink-soft">
                    记录加载失败
                    <button
                      type="button"
                      onClick={() => void loadRedemptions()}
                      className="inline-flex h-8 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
                    >
                      重新加载
                    </button>
                  </div>
                ) : redemptions.length === 0 ? (
                  <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 px-4 py-7 text-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-card/75 text-brand-ink-soft/65">
                      <Clock className="h-[18px] w-[18px]" strokeWidth={1.6} />
                    </span>
                    <p className="text-[13px] font-medium text-brand-charcoal">暂无兑换记录</p>
                    <p className="text-[12px] font-light leading-relaxed text-brand-ink-soft">
                      还没有兑换过礼品，去兑换好礼看看吧
                    </p>
                    <button
                      type="button"
                      onClick={() => changeView("main")}
                      className="mt-1.5 inline-flex h-9 cursor-pointer items-center gap-1 rounded-full bg-brand-selected px-4 text-[12.5px] font-medium text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98]"
                    >
                      <Gift className="h-3.5 w-3.5 text-brand-bronze-dark" strokeWidth={1.7} />
                      去兑换好礼
                    </button>
                  </div>
                ) : (
                  <>
                    {renderRedemptionList(redemptions, "records")}
                    {/* 记录不足一屏时滚动事件不触发，提供按钮兜底 */}
                    {hasMoreRedemptions && !loadingMoreRedemptions && (
                      <button
                        type="button"
                        onClick={() => void loadMoreRedemptions()}
                        className="mt-3 inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-full border border-brand-border/70 bg-card/60 text-[12.5px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
                      >
                        {loadMoreRedemptionsError ? "加载失败，点击重试" : "加载更多"}
                      </button>
                    )}
                    {loadingMoreRedemptions && (
                      <div className="flex items-center justify-center gap-2 py-3 text-[12px] font-light text-brand-ink-soft">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> 加载中...
                      </div>
                    )}
                    {!hasMoreRedemptions && (
                      <p className="pt-3 text-center text-[11.5px] font-light text-brand-ink-soft/80">
                        已加载全部记录
                      </p>
                    )}
                  </>
                )}
              </div>
            </m.div>
          ) : view === "redeem-address" ? (
            <m.div
              key="redeem-address"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="max-w-xl"
            >
              <div className="mb-4 hidden items-center md:flex">
                <button
                  type="button"
                  onClick={() => changeView("redeem")}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-brand-border/70 bg-card/60 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98]"
                >
                  <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                  返回确认兑换
                </button>
              </div>

              <AddressSection
                createOnly
                onSessionExpired={() => {
                  window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
                }}
                onCancel={() => changeView("redeem")}
                onCreated={async (address) => {
                  setSelectedAddressId(address.id || null);
                  await loadAddresses();
                  changeView("redeem");
                }}
              />
            </m.div>
          ) : (
            confirmGift && (
              <m.div
                key="redeem"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="max-w-xl"
              >
                <div className="mb-4 hidden items-center md:flex">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmGift(null);
                      setRedeemRequestId(null);
                      changeView("main");
                    }}
                    disabled={redeeming}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-brand-border/70 bg-card/60 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                    返回积分商城
                  </button>
                </div>

                {/* 礼品信息卡 */}
                <div className="flex items-center gap-3.5 rounded-[24px] bg-brand-surface-warm/65 p-4">
                  <GiftThumb
                    src={confirmGift.image}
                    alt={confirmGift.name}
                    className="h-14 w-14 shrink-0 rounded-[16px] border border-white/70 bg-card/70"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
                      {confirmGift.name}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] font-light text-brand-ink-soft">
                      <span>
                        消耗{" "}
                        <span className="font-medium tabular-nums text-brand-charcoal">
                          {confirmGift.cost?.toLocaleString()}
                        </span>{" "}
                        积分
                      </span>
                      <span className="text-brand-ink-soft/40">·</span>
                      <span>参考价 ¥{confirmGift.priceYuan.toLocaleString()}</span>
                    </p>
                  </div>
                </div>

                {/* 收货地址 */}
                <div className="mt-5">
                  <p className="mb-2.5 flex flex-wrap items-baseline gap-x-2 px-1">
                    <span className="text-[14.5px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
                      收货地址
                    </span>
                    <span className="text-[11.5px] font-light text-brand-ink-soft">
                      礼品将寄送至所选地址
                    </span>
                  </p>

                  {addressesLoading ? (
                    <div className="flex min-h-[88px] items-center justify-center gap-2 rounded-[24px] bg-brand-surface-warm/65 text-[12.5px] font-light text-brand-ink-soft">
                      <Loader2 className="h-4 w-4 animate-spin text-brand-bronze-dark/70" /> 地址加载中...
                    </div>
                  ) : addressesError ? (
                    <div className="flex items-center justify-between gap-3 rounded-[18px] bg-brand-warning/10 px-4 py-3">
                      <p className="text-[12.5px] font-light text-brand-ink-soft">地址加载失败，请重试</p>
                      <button
                        type="button"
                        onClick={() => void loadAddresses()}
                        className="inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/60 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
                      >
                        重试
                      </button>
                    </div>
                  ) : addresses.length > 0 ? (
                    <div className="space-y-2.5">
                      {addresses.map((a) => {
                        const isSelected = selectedAddressId === a.id;
                        return (
                          <label
                            key={a.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-[18px] px-4 py-3.5 transition-colors focus-within:ring-2 focus-within:ring-ring ${
                              isSelected
                                ? "bg-brand-selected"
                                : "bg-brand-surface-warm/60 hover:bg-brand-surface-warm/85"
                            }`}
                          >
                            <input
                              type="radio"
                              name="redeem-address"
                              checked={isSelected}
                              onChange={() => setSelectedAddressId(a.id)}
                              className="sr-only"
                            />
                            <span
                              aria-hidden="true"
                              className={`mt-0.5 flex size-[22px] shrink-0 items-center justify-center rounded-full border transition-colors ${
                                isSelected
                                  ? "border-transparent bg-brand-bronze-light text-white"
                                  : "border-control bg-transparent text-transparent"
                              }`}
                            >
                              <Check className="size-3.5" strokeWidth={2.2} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="text-[14px] font-medium tracking-[0.01em] text-brand-charcoal">
                                  {a.recipient}
                                </span>
                                {a.isDefault && (
                                  <span className="inline-flex items-center rounded-full bg-card/75 px-2 py-0.5 text-[10.5px] font-normal tracking-[0.02em] text-brand-bronze-dark ring-1 ring-brand-bronze/15">
                                    默认
                                  </span>
                                )}
                                <span className="ml-auto text-[12px] font-light tabular-nums text-brand-ink-soft">
                                  {a.phone}
                                </span>
                              </div>
                              <p className="mt-1.5 text-[12.5px] font-light leading-[1.75] text-brand-ink-soft/90">
                                {a.region} {a.detail}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="rounded-[24px] bg-brand-surface-warm/65 px-4 py-6 text-center text-[12.5px] font-light text-brand-ink-soft">
                      暂无收货地址，请先新增收货地址
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => changeView("redeem-address")}
                    className="mt-3 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12.5px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98]"
                  >
                    <Plus className="h-3.5 w-3.5 text-brand-bronze-dark" strokeWidth={1.7} />
                    {addresses.length > 0 ? "使用新地址" : "新增收货地址"}
                    <ChevronRight className="h-3 w-3 text-brand-ink-soft/50" strokeWidth={1.8} />
                  </button>
                </div>

                {/* 提交 */}
                <div className="mt-5">
                  {(() => {
                    const busy = redeeming;
                    const missingAddress = !busy && !selectedAddressId;
                    return (
                      <>
                        <button
                          type="button"
                          onClick={handleRedeem}
                          disabled={busy || missingAddress}
                          aria-busy={busy}
                          className={`inline-flex h-12 w-full items-center justify-center gap-2 rounded-full px-6 text-[14.5px] font-medium tracking-[0.02em] transition-colors active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2 ${
                            missingAddress
                              ? "cursor-not-allowed bg-brand-surface-warm/60 text-brand-ink-soft/80"
                              : "cursor-pointer bg-brand-selected text-brand-charcoal hover:bg-brand-selected/85 disabled:cursor-wait disabled:opacity-75"
                          }`}
                        >
                          {busy ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              提交中...
                            </>
                          ) : missingAddress ? (
                            <>
                              <MapPin className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                              请先选择收货地址
                            </>
                          ) : (
                            <>
                              <span>确认兑换</span>
                              {confirmGift.cost != null && (
                                <span className="inline-flex h-6 items-center gap-1 rounded-full bg-card/70 px-2.5 text-[11.5px] font-normal leading-none tabular-nums text-brand-bronze-dark ring-1 ring-brand-bronze/15">
                                  <Coins className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
                                  {confirmGift.cost.toLocaleString()} 积分
                                </span>
                              )}
                            </>
                          )}
                        </button>
                        <p className="mt-2.5 text-center text-[11.5px] font-light leading-relaxed text-brand-ink-soft">
                          {missingAddress
                            ? "请先选择收货地址，或点击下方新增地址"
                            : busy
                              ? "正在提交兑换申请，请稍候"
                              : "兑换成功后可在「我的兑换记录」查看物流进度"}
                        </p>
                      </>
                    );
                  })()}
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
        hidePrice
        actionArea={
          detailGift ? (
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="flex items-baseline gap-1">
                  <span className="text-[24px] font-medium leading-none tabular-nums tracking-[-0.01em] text-brand-charcoal">
                    {detailGift.cost?.toLocaleString()}
                  </span>
                  <span className="text-[12px] font-light text-brand-ink-soft">积分</span>
                </p>
                <p className="mt-1 text-[11.5px] font-light tabular-nums text-brand-ink-soft">
                  参考价 ¥{detailGift.priceYuan.toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                disabled={!detailGift.affordable}
                onClick={() => {
                  const gift = detailGift;
                  setDetailGift(null);
                  openRedeem(gift);
                }}
                className={`inline-flex h-12 shrink-0 items-center justify-center rounded-full px-6 text-[14.5px] font-medium tracking-[0.02em] transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2 ${
                  detailGift.affordable
                    ? "cursor-pointer bg-brand-selected text-brand-charcoal hover:bg-brand-selected/85"
                    : "cursor-not-allowed bg-brand-surface-warm/60 text-brand-ink-soft/75"
                }`}
              >
                {detailGift.affordable ? "立即兑换" : "积分不足"}
              </button>
            </div>
          ) : null
        }
      />
    </>
  );
}
