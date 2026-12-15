"use client";

/**
 * 消费补录面板（会员中心内嵌区块）
 * 用户提交全渠道消费凭证（渠道 + 订单号必填，金额/日期/截图/备注选填），
 * 官网管理员人工审核后累加历史消费金额，自动重算会员等级。
 * 申请列表展示审核状态与审核备注。
 *
 * 视图由父组件（VipPanel）控制：录入表单 / 录入历史（default 为隐藏态），
 * 父组件首次进入后常驻挂载（hidden 切换可见性），草稿与已传凭证在视图间保留；
 * 本组件仅按 view 渲染对应区块。
 * 数据经子站 BFF（/api/account/spent-adjustments*）代理官网 OAuth 资源端点，
 * 校验与存储全部在官网侧执行（与官网会员中心同一实现）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { m } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  ImagePlus,
  Loader2,
  Send,
  X,
  XCircle,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { localDateStr } from "@/lib/local-date";
import {
  SPENT_CHANNELS,
  SPENT_CHANNEL_LABELS,
  SPENT_STATUS_LABELS,
  MAX_PENDING_PER_USER,
  MAX_IMAGES,
  MAX_ORDER_NO_LENGTH,
  MAX_DEALER_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  MIN_AMOUNT,
  MAX_AMOUNT,
  validateSpentDraft,
  receiptImageSrc,
} from "@/lib/spent-adjustments";

export type SpentPanelView = "default" | "form" | "history";

interface ApplicationItem {
  id: string;
  channel: string;
  orderNo: string;
  dealerName: string | null;
  amountClaimed: number | null;
  purchasedAt: string | null;
  images: string[];
  note: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewAmount: number | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

const STATUS_ICONS = {
  PENDING: Clock,
  APPROVED: CheckCircle2,
  REJECTED: XCircle,
} as const;

const STATUS_COLORS = {
  PENDING: "text-muted-foreground",
  APPROVED: "text-foreground",
  REJECTED: "text-brand-danger-strong",
} as const;

const STATUS_BG = {
  PENDING: "bg-muted",
  APPROVED: "bg-brand-charcoal/10",
  REJECTED: "bg-brand-danger/10",
} as const;

function createRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

/** 日历日（官网按 UTC 零点存储，如消费日期）格式化：锁 UTC，避免 UTC 以西时区显示前一天 */
function formatCalendarDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

export function SpentAdjustmentPanel({
  view,
  onViewChange,
  onApplicationsLoaded,
  onRequestLogin,
}: {
  view: SpentPanelView;
  onViewChange: (view: SpentPanelView) => void;
  onApplicationsLoaded?: () => void;
  /** 会话过期（BFF 401）时的登录引导：由 VipPanel/AccountModal 统一处理 */
  onRequestLogin: () => void;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // 首次挂载加载跳过回调（父组件同期已在拉取会员卡/积分数据，避免重复请求）
  const loadedOnceRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [channel, setChannel] = useState<string>("TMALL");
  const [orderNo, setOrderNo] = useState("");
  const [dealerName, setDealerName] = useState("");
  const [amountClaimed, setAmountClaimed] = useState("");
  const [purchasedAt, setPurchasedAt] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [note, setNote] = useState("");
  // 新上传但尚未提交的凭证：私有 bucket 下签名端点按"申请归属"校验，key 还没挂到
  // 申请上会 404；预览统一用本地 blob URL，提交成功后清空（历史列表走服务端签名地址）
  const [localPreviews, setLocalPreviews] = useState<Record<string, string>>({});
  const localPreviewsRef = useRef<Record<string, string>>({});
  // 录入历史中展开查看凭证缩略图的申请 id
  const [expandedImages, setExpandedImages] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // 官网按 requestId 幂等去重：网络超时重试时复用同一个键，修改表单后换新键
  const requestIdRef = useRef<string | null>(null);
  const requestIdSignatureRef = useRef<string>("");
  const { error: showError, success: showSuccess } = useToast();

  // 卸载时释放本地预览 blob，避免内存泄漏
  useEffect(() => {
    return () => {
      Object.values(localPreviewsRef.current).forEach((url) => URL.revokeObjectURL(url));
      localPreviewsRef.current = {};
    };
  }, []);

  const clearLocalPreviews = useCallback(() => {
    Object.values(localPreviewsRef.current).forEach((url) => URL.revokeObjectURL(url));
    localPreviewsRef.current = {};
    setLocalPreviews({});
  }, []);

  const removeImage = useCallback((url: string) => {
    setImages((prev) => prev.filter((u) => u !== url));
    setLocalPreviews((prev) => {
      const local = prev[url];
      if (local) URL.revokeObjectURL(local);
      const next = { ...prev };
      delete next[url];
      localPreviewsRef.current = next;
      return next;
    });
  }, []);

  const pendingCount = applications.filter((a) => a.status === "PENDING").length;
  const reachedPendingLimit = pendingCount >= MAX_PENDING_PER_USER;

  /** 会话失效 / scope 缺失（旧 token）统一走登录引导；返回是否已处理 */
  const handleAuthError = useCallback(
    (status: number, code?: string) => {
      if (status === 401 || code === "UNAUTHORIZED" || code === "INSUFFICIENT_SCOPE") {
        showError("登录状态已更新，请重新登录");
        onRequestLogin();
        return true;
      }
      return false;
    },
    [showError, onRequestLogin]
  );

  const loadApplications = useCallback(async () => {
    setLoadError(false);
    try {
      const res = await fetch("/api/account/spent-adjustments", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (handleAuthError(res.status, data?.error?.code)) {
        return;
      }
      if (data?.success) {
        setApplications(data.data.applications);
        // 非首次加载（提交后/展开历史）时通知父组件重拉会员卡与积分
        if (loadedOnceRef.current) {
          onApplicationsLoaded?.();
        }
        loadedOnceRef.current = true;
      } else {
        setLoadError(true);
        showError(data?.error?.message || "加载申请记录失败");
      }
    } catch {
      setLoadError(true);
      showError("加载申请记录失败");
    } finally {
      setLoading(false);
    }
  }, [handleAuthError, onApplicationsLoaded, showError]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const remaining = MAX_IMAGES - images.length;
      const selected = Array.from(files).slice(0, remaining);
      for (const file of selected) {
        if (!file.type.startsWith("image/")) {
          showError("仅支持图片格式");
          continue;
        }
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetchWithCsrf(
          "/api/account/spent-adjustments/upload",
          { method: "POST", body: formData },
          { timeoutMs: 60000 }
        );
        const data = await res.json().catch(() => null);
        if (handleAuthError(res.status, data?.error?.code)) {
          return;
        }
        if (data?.success) {
          setImages((prev) => [...prev, data.data.url]);
          // 本地预览：立即展示且不受私有 bucket 归属校验影响
          const previewUrl = URL.createObjectURL(file);
          localPreviewsRef.current = { ...localPreviewsRef.current, [data.data.url]: previewUrl };
          setLocalPreviews((prev) => ({ ...prev, [data.data.url]: previewUrl }));
        } else {
          showError(data?.error?.message || "图片上传失败");
        }
      }
    } catch {
      showError("图片上传失败");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async () => {
    const validationError = validateSpentDraft({ channel, orderNo, dealerName, amountClaimed });
    if (validationError) {
      showError(validationError);
      return;
    }
    setSubmitting(true);
    try {
      const requestSignature = JSON.stringify({
        channel,
        orderNo: orderNo.trim(),
        dealerName: channel === "DEALER" ? dealerName.trim() : "",
        amountClaimed: amountClaimed ? Number(amountClaimed) : null,
        purchasedAt,
        images,
        note: note.trim(),
      });
      if (
        requestIdRef.current &&
        requestIdSignatureRef.current !== requestSignature
      ) {
        requestIdRef.current = null;
      }
      if (!requestIdRef.current) {
        requestIdRef.current = createRequestId();
      }
      requestIdSignatureRef.current = requestSignature;

      const res = await fetchWithCsrf("/api/account/spent-adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: requestIdRef.current,
          channel,
          orderNo: orderNo.trim(),
          dealerName: channel === "DEALER" ? dealerName.trim() : undefined,
          amountClaimed: amountClaimed ? Number(amountClaimed) : undefined,
          purchasedAt: purchasedAt || undefined,
          images,
          note: note.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (handleAuthError(res.status, data?.error?.code)) {
        return;
      }
      if (data?.success) {
        showSuccess("申请已提交，等待审核");
        requestIdRef.current = null;
        requestIdSignatureRef.current = "";
        onViewChange("default");
        setOrderNo("");
        setDealerName("");
        setAmountClaimed("");
        setPurchasedAt("");
        setImages([]);
        setNote("");
        setChannel("TMALL");
        clearLocalPreviews();
        await loadApplications();
      } else {
        showError(data?.error?.message || "提交失败");
      }
    } catch {
      showError("提交失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={view === "default" ? "mt-8" : ""}>
      {view === "form" && (
        <div>
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-lg font-medium text-foreground">录入消费</h4>
            <button
              type="button"
              onClick={() => onViewChange("default")}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card/40 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-input hover:bg-card/70 hover:text-foreground"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              返回
            </button>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            提交订单号与小票凭证，审核通过后计入历史消费并自动更新会员等级。
          </p>

          {/* 申请表单（外层卡片容器 + 内部分区标题） */}
          <div className="mt-4 space-y-6 rounded-xl border border-border/60 bg-card/40 p-5">
            {/* 待审核上限提示 */}
            {reachedPendingLimit && (
              <div className="flex items-center gap-2 rounded-lg bg-brand-warning/10 px-3 py-2.5 text-xs text-brand-bronze-dark">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                您已有 {pendingCount} 条待审核申请，请等待审核完成后再提交新申请。
              </div>
            )}

            {/* 核心必填：渠道 + 订单号 */}
            <div className="space-y-4">
              <div>
                <p className="mb-2 text-xs text-muted-foreground">
                  购买渠道 <span className="text-foreground">*</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {SPENT_CHANNELS.map((c) => {
                    const selected = channel === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setChannel(c)}
                        aria-pressed={selected}
                        className={`relative inline-flex items-center rounded-full border px-3.5 py-2 text-xs transition-colors active:opacity-70 ${
                          selected
                            ? "border-brand-charcoal/40 font-medium text-foreground"
                            : "border-border text-muted-foreground hover:border-input hover:text-foreground"
                        }`}
                      >
                        {/* 选中底色：淡品牌色 + layoutId 弹簧滑动，避免实心色块过重 */}
                        {selected && (
                          <m.span
                            layoutId="spent-channel-pill"
                            className="absolute inset-0 rounded-full bg-brand-charcoal/10"
                            transition={reduceMotion ? { duration: 0 } : { type: "spring", bounce: 0.2, duration: 0.35 }}
                          />
                        )}
                        <span className="relative flex items-center gap-1">
                          {selected && <Check className="h-3 w-3" />}
                          {SPENT_CHANNEL_LABELS[c]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 经销渠道：必填经销商名称 */}
              {channel === "DEALER" && (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label htmlFor="spent-dealer" className="text-xs text-muted-foreground">
                      经销商名称 <span className="text-foreground">*</span>
                    </label>
                    <span className="text-[12px] text-muted-foreground">
                      {dealerName.length}/{MAX_DEALER_NAME_LENGTH}
                    </span>
                  </div>
                  <input
                    id="spent-dealer"
                    type="text"
                    maxLength={MAX_DEALER_NAME_LENGTH}
                    value={dealerName}
                    onChange={(e) => setDealerName(e.target.value)}
                    placeholder="如：XX 美妆集合店 / XX 贸易有限公司"
                    className="w-full rounded-xl border border-input bg-card/70 px-4 py-2.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand-charcoal md:text-sm"
                  />
                </div>
              )}

              {/* 其它渠道：说明置于第一个（替代底部备注） */}
              {channel === "OTHER" && (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label htmlFor="spent-other-note" className="text-xs text-muted-foreground">
                      说明 <span className="font-normal text-muted-foreground">（选填）</span>
                    </label>
                    <span className="text-[12px] text-muted-foreground">
                      {note.length}/{MAX_NOTE_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="spent-other-note"
                    maxLength={MAX_NOTE_LENGTH}
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="请说明购买渠道与订单信息（如平台名称、购买方式等）"
                    className="w-full resize-none rounded-xl border border-input bg-card/70 px-4 py-2.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand-charcoal md:text-sm"
                  />
                </div>
              )}

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="spent-order-no" className="text-xs text-muted-foreground">
                    订单号 / 小票号 <span className="text-foreground">*</span>
                  </label>
                  <span className="text-[12px] text-muted-foreground">
                    {orderNo.length}/{MAX_ORDER_NO_LENGTH}
                  </span>
                </div>
                <input
                  id="spent-order-no"
                  type="text"
                  maxLength={MAX_ORDER_NO_LENGTH}
                  value={orderNo}
                  onChange={(e) => setOrderNo(e.target.value)}
                  placeholder="如：天猫订单号 / 线下小票号"
                  className="w-full rounded-xl border border-input bg-card/70 px-4 py-2.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand-charcoal md:text-sm"
                />
              </div>
            </div>

            {/* 金额与日期（选填） */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="spent-amount" className="mb-1 block text-xs text-muted-foreground">
                  消费金额 <span className="font-normal text-muted-foreground">（选填，以人工核实为准）</span>
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                    ¥
                  </span>
                  <input
                    id="spent-amount"
                    type="number"
                    min={MIN_AMOUNT}
                    max={MAX_AMOUNT}
                    value={amountClaimed}
                    onChange={(e) => setAmountClaimed(e.target.value)}
                    placeholder="1280"
                    className="w-full rounded-xl border border-input bg-card/70 py-2.5 pl-8 pr-4 text-base text-foreground outline-none transition-colors [appearance:textfield] placeholder:text-muted-foreground focus:border-brand-charcoal md:text-sm [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </div>
              </div>
              <div className="min-w-0">
                <label htmlFor="spent-date" className="mb-1 block text-xs text-muted-foreground">
                  消费日期 <span className="font-normal text-muted-foreground">（选填）</span>
                </label>
                {/* date 输入框在 iOS/WKWebView 有原生最小宽度，会撑破网格列：
                    网格项 min-w-0 + 输入框 appearance-none/min-w-0 让其遵守 w-full */}
                <input
                  id="spent-date"
                  type="date"
                  value={purchasedAt}
                  max={localDateStr(new Date())}
                  onChange={(e) => setPurchasedAt(e.target.value)}
                  className="w-full min-w-0 appearance-none rounded-xl border border-input bg-card/70 px-4 py-2.5 text-base text-foreground outline-none transition-colors focus:border-brand-charcoal md:text-sm"
                />
              </div>
            </div>

            {/* 凭证截图（选填） */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground">
                  凭证截图 <span className="font-normal text-muted-foreground">（选填）</span>
                </p>
                <span className="text-[12px] text-muted-foreground">
                  {images.length}/{MAX_IMAGES}
                </span>
              </div>
              <div className="flex flex-wrap gap-3">
                {images.map((url, i) => (
                  <div
                    key={url}
                    className="group relative h-20 w-20 overflow-hidden rounded-lg border border-border"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={localPreviews[url] ?? receiptImageSrc(url)}
                      alt={`凭证 ${i + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(url)}
                      aria-label={`删除凭证 ${i + 1}`}
                      className="absolute right-0.5 top-0.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white opacity-100 transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 motion-reduce:transition-none"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {images.length < MAX_IMAGES && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="flex h-20 w-40 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-input text-muted-foreground transition-colors hover:border-ring hover:text-muted-foreground disabled:opacity-50"
                  >
                    {uploading ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <>
                        <ImagePlus className="h-5 w-5" />
                        <span className="text-[12px]">上传凭证截图</span>
                      </>
                    )}
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => handleUpload(e.target.files)}
                />
              </div>
            </section>

            {/* 备注（选填；其它渠道已把说明前置，此处不再重复） */}
            {channel !== "OTHER" && (
              <section>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="spent-note" className="text-xs font-medium text-muted-foreground">
                    备注 <span className="font-normal text-muted-foreground">（选填）</span>
                  </label>
                  <span className="text-[12px] text-muted-foreground">
                    {note.length}/{MAX_NOTE_LENGTH}
                  </span>
                </div>
                <textarea
                  id="spent-note"
                  maxLength={MAX_NOTE_LENGTH}
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="补充说明（如订单含多个商品、退款情况等）"
                  className="w-full resize-none rounded-xl border border-input bg-card/70 px-4 py-2.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand-charcoal md:text-sm"
                />
              </section>
            )}

            {/* 提交（常规流式布局） */}
            <div>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting || uploading || reachedPendingLimit}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-brand-charcoal px-6 py-3 text-sm text-white transition-colors hover:bg-brand-primary active:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {submitting ? "提交中..." : "提交申请"}
              </button>
            </div>
          </div>
        </div>
      )}

      {view === "history" && (
        <div>
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-lg font-medium text-foreground">录入历史</h4>
            <button
              type="button"
              onClick={() => onViewChange("default")}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card/40 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-input hover:bg-card/70 hover:text-foreground"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              返回
            </button>
          </div>

          {/* 历史记录 */}
          <div className="mt-4 space-y-3">
            {loading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : loadError ? (
              <div className="flex items-center justify-center gap-3 py-4 text-xs text-muted-foreground">
                加载申请记录失败
                <button
                  type="button"
                  onClick={() => void loadApplications()}
                  className="text-foreground underline underline-offset-2"
                >
                  重试
                </button>
              </div>
            ) : applications.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">暂无录入提交</p>
            ) : (
              applications.map((a) => {
                const StatusIcon = STATUS_ICONS[a.status];
                return (
                  <div
                    key={a.id}
                    className="rounded-xl border border-border/60 bg-card/40 p-4"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[12px] ${STATUS_BG[a.status]} ${STATUS_COLORS[a.status]}`}
                        >
                          <StatusIcon className="h-3 w-3" />
                          {SPENT_STATUS_LABELS[a.status]}
                        </span>
                        <span className="truncate text-sm text-foreground">{a.orderNo}</span>
                      </div>
                      <span className="shrink-0 text-[12px] text-muted-foreground">
                        {formatDate(a.createdAt)}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>{SPENT_CHANNEL_LABELS[a.channel] ?? a.channel}</span>
                      {a.dealerName && <span>经销商 {a.dealerName}</span>}
                      {a.amountClaimed != null && (
                        <span>申报 ¥{a.amountClaimed.toLocaleString()}</span>
                      )}
                      {a.purchasedAt && <span>消费日期 {formatCalendarDate(a.purchasedAt)}</span>}
                      {a.images.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedImages((prev) => (prev === a.id ? null : a.id))
                          }
                          aria-expanded={expandedImages === a.id}
                          className="flex items-center gap-1 transition-colors hover:text-muted-foreground active:opacity-60"
                        >
                          <Camera className="h-3 w-3" /> {a.images.length} 张凭证
                          <ChevronDown
                            className={`h-3 w-3 transition-transform ${
                              expandedImages === a.id ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      )}
                    </div>

                    {/* 凭证缩略图（点击「N 张凭证」展开，可新窗口查看原图） */}
                    {expandedImages === a.id && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {a.images.map((url, i) => (
                          <a
                            key={url}
                            href={receiptImageSrc(url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="relative block h-16 w-16 overflow-hidden rounded-lg border border-border"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={receiptImageSrc(url)}
                              alt={`凭证 ${i + 1}`}
                              className="h-full w-full object-cover"
                            />
                          </a>
                        ))}
                      </div>
                    )}

                    {a.status === "APPROVED" && a.reviewAmount != null && (
                      <p className="mt-1.5 text-xs text-foreground">
                        已入账 ¥{a.reviewAmount.toLocaleString()}，会员等级已更新
                      </p>
                    )}
                    {a.status === "REJECTED" && a.reviewNote && (
                      <p className="mt-1.5 text-xs text-brand-danger-strong">驳回原因：{a.reviewNote}</p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
