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
import {
  AlertCircle,
  Camera,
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
import { LoadingImg } from "@/components/ui/LoadingImage";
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
  PENDING: "text-brand-bronze-dark",
  APPROVED: "text-brand-charcoal",
  REJECTED: "text-brand-danger-strong",
} as const;

const STATUS_BG = {
  PENDING: "bg-brand-warning/15",
  APPROVED: "bg-brand-charcoal/[0.07]",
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
    setLoading(true);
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

  const fieldClass =
    "w-full rounded-[14px] border border-brand-border/70 bg-brand-surface-warm/45 px-3.5 text-[14px] font-medium text-brand-charcoal shadow-none outline-none transition-colors placeholder:font-light placeholder:text-brand-ink-soft/60 focus:border-brand-charcoal/35 focus:ring-2 focus:ring-brand-charcoal/10";
  const textareaClass = `${fieldClass} resize-none py-2.5`;
  const fieldLabelClass = "text-[12px] font-light tracking-[0.02em] text-brand-ink-soft";
  const fieldCountClass = "text-[11.5px] font-light tabular-nums text-brand-ink-soft/70";
  const historyApprovedTotal = applications.reduce(
    (sum, item) =>
      sum + (item.status === "APPROVED" && item.reviewAmount != null ? item.reviewAmount : 0),
    0,
  );
  const historyPendingCount = applications.filter((item) => item.status === "PENDING").length;

  return (
    <div className={view === "default" ? "mt-8" : ""}>
      {view === "form" && (
        <div>
          <div className="mb-4 hidden items-center md:flex">
            <button
              type="button"
              onClick={() => onViewChange("default")}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98] cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
              返回会员中心
            </button>
          </div>
          <p className="text-[12px] font-light leading-[1.8] text-brand-ink-soft">
            提交订单号与小票凭证，审核通过后计入历史消费并自动更新会员等级。
          </p>

          {/* 申请表单 */}
          <div className="mt-4 max-w-xl space-y-4">
            {/* 待审核上限提示 */}
            {reachedPendingLimit && (
              <div className="flex items-center gap-2 rounded-[14px] bg-brand-warning/10 px-3.5 py-3 text-[12px] font-light leading-relaxed text-brand-bronze-dark">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                您已有 {pendingCount} 条待审核申请，请等待审核完成后再提交新申请。
              </div>
            )}

            {/* 核心必填：渠道 + 订单号 */}
            <div className="space-y-3.5">
              <div>
                <label htmlFor="spent-channel" className={`mb-1.5 block ${fieldLabelClass}`}>
                  购买渠道 <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <select
                    id="spent-channel"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                    className={`${fieldClass} h-11 cursor-pointer appearance-none pr-10`}
                  >
                    {SPENT_CHANNELS.map((c) => (
                      <option key={c} value={c}>
                        {SPENT_CHANNEL_LABELS[c]}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-ink-soft/70"
                    strokeWidth={1.7}
                  />
                </div>
              </div>

              {/* 经销渠道：必填经销商名称 */}
              {channel === "DEALER" && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="spent-dealer" className={fieldLabelClass}>
                      经销商名称 <span className="text-destructive">*</span>
                    </label>
                    <span className={fieldCountClass}>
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
                    className={`${fieldClass} h-11`}
                  />
                </div>
              )}

              {/* 其它渠道：说明置于第一个（替代底部备注） */}
              {channel === "OTHER" && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="spent-other-note" className={fieldLabelClass}>
                      说明 <span className="font-normal text-brand-ink-soft/70">（选填）</span>
                    </label>
                    <span className={fieldCountClass}>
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
                    className={textareaClass}
                  />
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="spent-order-no" className={fieldLabelClass}>
                    订单号 / 小票号 <span className="text-destructive">*</span>
                  </label>
                  <span className={fieldCountClass}>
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
                  className={`${fieldClass} h-11`}
                />
              </div>
            </div>

            {/* 金额与日期（选填） */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="spent-amount" className={`mb-1.5 block ${fieldLabelClass}`}>
                  消费金额 <span className="font-normal text-brand-ink-soft/70">（选填，以人工核实为准）</span>
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-light text-brand-ink-soft">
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
                    className={`${fieldClass} h-11 pl-8 pr-3.5 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                  />
                </div>
              </div>
              <div className="min-w-0">
                <label htmlFor="spent-date" className={`mb-1.5 block ${fieldLabelClass}`}>
                  消费日期 <span className="font-normal text-brand-ink-soft/70">（选填）</span>
                </label>
                {/* date 输入框在 iOS/WKWebView 有原生最小宽度，会撑破网格列：
                    网格项 min-w-0 + 输入框 appearance-none/min-w-0 让其遵守 w-full */}
                <input
                  id="spent-date"
                  type="date"
                  value={purchasedAt}
                  max={localDateStr(new Date())}
                  onChange={(e) => setPurchasedAt(e.target.value)}
                  className={`${fieldClass} h-11 min-w-0 appearance-none`}
                />
              </div>
            </div>

            {/* 凭证截图（选填） */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <p className={fieldLabelClass}>
                  凭证截图 <span className="font-normal text-brand-ink-soft/70">（选填）</span>
                </p>
                <span className={fieldCountClass}>
                  {images.length}/{MAX_IMAGES}
                </span>
              </div>
              <div className="flex flex-wrap gap-3">
                {images.map((url, i) => (
                  <div
                    key={url}
                    className="group relative h-20 w-20 overflow-hidden rounded-[14px] border border-brand-border/60 bg-white/60"
                  >
                    <LoadingImg
                      src={localPreviews[url] ?? receiptImageSrc(url)}
                      alt={`凭证 ${i + 1}`}
                      wrapperClassName="block h-full w-full"
                      className="object-cover"
                      spinnerSize="xs"
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(url)}
                      aria-label={`删除凭证 ${i + 1}`}
                      className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/50 text-white opacity-100 transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 motion-reduce:transition-none cursor-pointer"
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
                    className="flex h-20 w-40 flex-col items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-brand-border/70 bg-brand-surface-warm/40 text-brand-ink-soft transition-colors hover:border-brand-charcoal/25 hover:bg-brand-surface-warm/70 hover:text-brand-charcoal disabled:opacity-50 cursor-pointer"
                  >
                    {uploading ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <>
                        <ImagePlus className="h-5 w-5" strokeWidth={1.6} />
                        <span className="text-[12px] font-light">上传凭证截图</span>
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
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="spent-note" className={fieldLabelClass}>
                    备注 <span className="font-normal text-brand-ink-soft/70">（选填）</span>
                  </label>
                  <span className={fieldCountClass}>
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
                  className={textareaClass}
                />
              </section>
            )}

            {/* 提交 */}
            <div>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting || uploading || reachedPendingLimit}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-brand-charcoal px-6 text-[14px] font-medium text-white transition-colors hover:bg-brand-primary active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" strokeWidth={1.7} />
                )}
                {submitting ? "提交中..." : "提交申请"}
              </button>
            </div>
          </div>
        </div>
      )}

      {view === "history" && (
        <div>
          <div className="mb-4 hidden items-center md:flex">
            <button
              type="button"
              onClick={() => onViewChange("default")}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98] cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
              返回会员中心
            </button>
          </div>

          {/* 历史记录 */}
          <div className="max-w-2xl space-y-3">
            {applications.length > 0 && !loading && !loadError && (
              <div className="grid grid-cols-3 gap-2">
                <div className="flex flex-col items-center gap-1.5 rounded-[16px] bg-brand-surface-warm/55 py-3.5">
                  <p className="text-[18px] font-medium leading-none tabular-nums text-brand-charcoal">
                    ¥{historyApprovedTotal.toLocaleString()}
                  </p>
                  <p className="text-[11.5px] font-light text-brand-ink-soft">累计入账</p>
                </div>
                <div className="flex flex-col items-center gap-1.5 rounded-[16px] bg-brand-surface-warm/55 py-3.5">
                  <p className="text-[18px] font-medium leading-none tabular-nums text-brand-charcoal">
                    {historyPendingCount}
                    <span className="ml-0.5 text-[12px] font-light text-brand-ink-soft">条</span>
                  </p>
                  <p className="text-[11.5px] font-light text-brand-ink-soft">审核中</p>
                </div>
                <div className="flex flex-col items-center gap-1.5 rounded-[16px] bg-brand-surface-warm/55 py-3.5">
                  <p className="text-[18px] font-medium leading-none tabular-nums text-brand-charcoal">
                    {applications.length}
                    <span className="ml-0.5 text-[12px] font-light text-brand-ink-soft">条</span>
                  </p>
                  <p className="text-[11.5px] font-light text-brand-ink-soft">累计提交</p>
                </div>
              </div>
            )}

            {loading ? (
              <div className="flex min-h-[180px] items-center justify-center rounded-[18px] bg-brand-surface-warm/50">
                <Loader2 className="h-5 w-5 animate-spin text-brand-bronze-dark/70" aria-label="加载申请记录" />
              </div>
            ) : loadError ? (
              <div className="flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-[18px] bg-brand-surface-warm/50 text-[12.5px] font-light text-brand-ink-soft">
                加载申请记录失败
                <button
                  type="button"
                  onClick={() => void loadApplications()}
                  className="inline-flex h-8 items-center rounded-full border border-brand-border/70 bg-white/65 px-4 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-white cursor-pointer"
                >
                  重新加载
                </button>
              </div>
            ) : applications.length === 0 ? (
              <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-[18px] bg-brand-surface-warm/50 px-4 py-8 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/70 text-brand-ink-soft/65">
                  <Clock className="h-[18px] w-[18px]" strokeWidth={1.6} />
                </span>
                <p className="text-[13px] font-medium text-brand-charcoal">暂无录入记录</p>
                <p className="text-[12px] font-light leading-relaxed text-brand-ink-soft">
                  提交订单号与消费凭证后，可在这里查看审核进度与入账结果
                </p>
                <button
                  type="button"
                  onClick={() => onViewChange("form")}
                  className="mt-1.5 inline-flex h-8 items-center gap-1 rounded-full border border-brand-border/70 bg-white/65 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-white active:scale-[0.98] cursor-pointer"
                >
                  <Send className="h-3 w-3 text-brand-ink-soft/75" strokeWidth={1.7} />
                  录入消费
                </button>
              </div>
            ) : (
              applications.map((a) => {
                const StatusIcon = STATUS_ICONS[a.status];
                const expanded = expandedImages === a.id;
                return (
                  <div
                    key={a.id}
                    className="rounded-[18px] bg-brand-surface-warm/55 p-4"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-normal ${STATUS_BG[a.status]} ${STATUS_COLORS[a.status]}`}
                      >
                        <StatusIcon className="h-3 w-3" strokeWidth={1.8} />
                        {SPENT_STATUS_LABELS[a.status]}
                      </span>
                      <span className="shrink-0 text-[11.5px] font-light tabular-nums text-brand-ink-soft">
                        {formatDate(a.createdAt)}
                      </span>
                    </div>

                    <p className="mt-2 truncate text-[15px] font-medium tracking-[0.01em] text-brand-charcoal">
                      {a.orderNo}
                    </p>

                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] font-light text-brand-ink-soft">
                      <span>{SPENT_CHANNEL_LABELS[a.channel] ?? a.channel}</span>
                      {a.amountClaimed != null && (
                        <>
                          <span className="text-brand-ink-soft/35">·</span>
                          <span className="tabular-nums">申报 ¥{a.amountClaimed.toLocaleString()}</span>
                        </>
                      )}
                      {a.purchasedAt && (
                        <>
                          <span className="text-brand-ink-soft/35">·</span>
                          <span className="tabular-nums">{formatCalendarDate(a.purchasedAt)}</span>
                        </>
                      )}
                    </p>
                    {a.dealerName && (
                      <p className="mt-1 truncate text-[11.5px] font-light text-brand-ink-soft">
                        经销商：{a.dealerName}
                      </p>
                    )}

                    {(a.note || a.images.length > 0) && (
                      <div className="mt-2.5 flex items-center justify-between gap-3">
                        <p
                          className="min-w-0 flex-1 truncate text-[11.5px] font-light text-brand-ink-soft"
                          title={a.note ? `备注：${a.note}` : undefined}
                        >
                          {a.note ? `备注：${a.note}` : ""}
                        </p>
                        {a.images.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedImages((prev) => (prev === a.id ? null : a.id))
                            }
                            aria-expanded={expanded}
                            className="inline-flex shrink-0 items-center gap-1 text-[12px] font-normal text-brand-ink-soft transition-colors hover:text-brand-charcoal active:opacity-70 cursor-pointer"
                          >
                            <Camera className="h-3.5 w-3.5 text-brand-ink-soft/70" strokeWidth={1.6} />
                            凭证 {a.images.length}
                            <ChevronDown
                              className={`h-3.5 w-3.5 text-brand-ink-soft/70 transition-transform duration-200 ${
                                expanded ? "rotate-180" : ""
                              }`}
                              strokeWidth={1.7}
                            />
                          </button>
                        )}
                      </div>
                    )}

                    {/* 凭证缩略图（点击展开，可新窗口查看原图） */}
                    {expanded && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {a.images.map((url, i) => (
                          <a
                            key={url}
                            href={receiptImageSrc(url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="relative block h-16 w-16 overflow-hidden rounded-[12px] border border-white/70 bg-white/60 transition-transform hover:scale-[1.03]"
                          >
                            <LoadingImg
                              src={receiptImageSrc(url)}
                              alt={`凭证 ${i + 1}`}
                              wrapperClassName="block h-full w-full"
                              className="object-cover"
                              spinnerSize="xs"
                            />
                          </a>
                        ))}
                      </div>
                    )}

                    {a.status === "APPROVED" && a.reviewAmount != null && (
                      <p className="mt-2.5 text-[12px] font-medium tabular-nums text-brand-charcoal">
                        已入账 ¥{a.reviewAmount.toLocaleString()}
                      </p>
                    )}
                    {a.status === "REJECTED" && a.reviewNote && (
                      <p className="mt-2.5 text-[12px] font-light leading-relaxed text-brand-danger-strong">
                        驳回原因：{a.reviewNote}
                      </p>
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
