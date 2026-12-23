"use client";

/**
 * AddressSection — 收货地址簿（移植自主站 ProfilePanel 的地址区块）
 * 数据走 BFF `/api/account/addresses`（代理官网 OAuth 端点，Bearer 转发，单一数据源）；
 * 地址仅用于积分兑礼寄送。纯区块组件，由「个人信息」面板以行内展开方式承载。
 */
import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Loader2, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { Input } from "@/components/ui/Input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  ACCOUNT_FORM_INPUT_CLASS,
  ACCOUNT_FORM_LABEL_CLASS,
  ACCOUNT_FORM_PRIMARY_BUTTON_CLASS,
  ACCOUNT_FORM_SECONDARY_BUTTON_CLASS,
} from "@/components/website/account-styles";

export interface UserAddressItem {
  id: string;
  recipient: string;
  phone: string;
  region: string;
  detail: string;
  isDefault: boolean;
}

interface AddressSectionProps {
  /** 会话过期（401）：交给账户弹层统一走登录引导 */
  onSessionExpired: () => void;
  /** 地址数量变化上报（父级「收货地址」行展示 已设置/未设置 用） */
  onCountChange?: (count: number) => void;
  /** 仅新增模式（积分兑换「使用新地址」复用）：直接展示新增表单，不加载地址簿 */
  createOnly?: boolean;
  /** createOnly 保存成功回调（新建地址） */
  onCreated?: (address: UserAddressItem) => void | Promise<void>;
  /** createOnly 取消回调 */
  onCancel?: () => void;
}

const MAX_ADDRESSES = 20;

type AddressListResponse = {
  success?: boolean;
  data?: { addresses?: UserAddressItem[]; address?: UserAddressItem };
  error?: { code?: string; message?: string };
};

export function AddressSection({
  onSessionExpired,
  onCountChange,
  createOnly = false,
  onCreated,
  onCancel,
}: AddressSectionProps) {
  const toast = useToast();
  const reduceMotion = useReducedMotion();
  const fadeEnter = reduceMotion ? { duration: 0 } : { duration: 0.16, ease: "easeOut" as const };
  const fadeExit = reduceMotion ? { duration: 0 } : { duration: 0.1, ease: "easeIn" as const };
  const [addresses, setAddresses] = useState<UserAddressItem[]>([]);
  const [loading, setLoading] = useState(!createOnly);
  const [loadError, setLoadError] = useState(false);

  // 表单（新增/编辑共用）
  const [showForm, setShowForm] = useState(createOnly);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [recipient, setRecipient] = useState("");
  const [phone, setPhone] = useState("");
  const [region, setRegion] = useState("");
  const [detail, setDetail] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  // 删除两步确认：第一次点击进入确认态（行内「确认删除/取消」，避免再叠一层弹窗）
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const request = useCallback(
    async (input: string, init?: RequestInit): Promise<{ res: Response; data: AddressListResponse | null }> => {
      const res = init ? await fetchWithCsrf(input, init) : await fetch(input, { cache: "no-store" });
      if (res.status === 401) {
        onSessionExpired();
        return { res, data: null };
      }
      return { res, data: (await res.json().catch(() => null)) as AddressListResponse | null };
    },
    [onSessionExpired]
  );

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const { res, data } = await request("/api/account/addresses");
      if (!res.ok || !data?.success) {
        // 401 已交给登录引导；网络异常/5xx 走 loadError + 重试按钮
        if (data) setLoadError(true);
        return;
      }
      const list = data.data?.addresses ?? [];
      setAddresses(list);
      onCountChange?.(list.length);
    } catch {
      setLoadError(true);
    } finally {
      // 无论 401、网络异常还是成功，都必须结束 loading，否则面板会永久停在"地址加载中"
      setLoading(false);
    }
  }, [request, onCountChange]);

  useEffect(() => {
    if (createOnly) return;
    void load();
  }, [load, createOnly]);

  const resetForm = () => {
    setEditingId(null);
    setRecipient("");
    setPhone("");
    setRegion("");
    setDetail("");
    setIsDefault(false);
  };

  const closeForm = () => {
    setShowForm(false);
    resetForm();
  };

  const cancelForm = () => {
    if (saving) return;
    if (createOnly) {
      resetForm();
      onCancel?.();
      return;
    }
    closeForm();
  };

  const startEdit = (a: UserAddressItem) => {
    setEditingId(a.id);
    setRecipient(a.recipient);
    setPhone(a.phone);
    setRegion(a.region);
    setDetail(a.detail);
    setIsDefault(a.isDefault);
    setShowForm(true);
  };

  const saveAddress = async () => {
    if (!recipient.trim()) {
      toast.warning("请填写收货人姓名");
      return;
    }
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      toast.warning("请输入正确的手机号");
      return;
    }
    if (!region.trim()) {
      toast.warning("请填写省市区");
      return;
    }
    if (!detail.trim()) {
      toast.warning("请填写详细地址");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        recipient: recipient.trim(),
        phone,
        region: region.trim(),
        detail: detail.trim(),
        isDefault,
      };
      const { data } = await request(
        editingId ? `/api/account/addresses/${editingId}` : "/api/account/addresses",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (!data) return; // 401 已处理
      if (!data.success) {
        toast.error(data.error?.message || "保存失败，请稍后重试");
        return;
      }
      const created = data.data?.address;
      if (createOnly) {
        toast.success("地址已添加");
        await onCreated?.(
          created ?? {
            id: "",
            recipient: payload.recipient,
            phone: payload.phone,
            region: payload.region,
            detail: payload.detail,
            isDefault: payload.isDefault,
          }
        );
        resetForm();
        return;
      }
      setShowForm(false);
      resetForm();
      toast.success(editingId ? "地址已更新" : "地址已添加");
      // 默认地址顺延/新旧默认切换由官网侧事务处理，重新拉取保证列表与默认态一致
      await load();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeleting(true);
    try {
      const { data } = await request(`/api/account/addresses/${id}`, { method: "DELETE" });
      if (!data) return; // 401 已处理
      if (!data.success) {
        toast.error(data.error?.message || "删除失败，请稍后重试");
        return;
      }
      setConfirmingDeleteId(null);
      toast.success("地址已删除");
      await load();
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[calc(100dvh-15rem)] flex-col items-center justify-center gap-2.5 md:min-h-[440px]">
        <Loader2 className="h-5 w-5 animate-spin text-brand-bronze-dark/70" strokeWidth={1.8} />
        <p className="text-[13px] font-light tracking-[0.04em] text-brand-ink-soft">
          地址加载中...
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-[calc(100dvh-15rem)] flex-col items-center justify-center gap-3 md:min-h-[440px]">
        <p className="text-[13px] font-light tracking-[0.03em] text-brand-ink-soft">
          地址加载失败，请稍后重试
        </p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void load();
          }}
          className="inline-flex h-9 items-center justify-center rounded-full bg-brand-surface-warm/70 px-5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98] cursor-pointer"
        >
          重新加载
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <AnimatePresence mode="wait" initial={false}>
        {showForm ? (
          <motion.div
            key="address-form"
            initial={reduceMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0, transition: fadeEnter }}
            exit={{ opacity: 0, y: -4, transition: fadeExit }}
            className="max-w-md space-y-3.5"
          >
            <div className="space-y-3.5">
              <label htmlFor="addr-recipient" className="block">
                <span className={ACCOUNT_FORM_LABEL_CLASS}>
                  收货人<span className="ml-0.5 text-destructive">*</span>
                </span>
                <Input
                  id="addr-recipient"
                  required
                  type="text"
                  maxLength={20}
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value)}
                  placeholder="收货人姓名"
                  className={ACCOUNT_FORM_INPUT_CLASS}
                />
              </label>

              <label htmlFor="addr-phone" className="block">
                <span className={ACCOUNT_FORM_LABEL_CLASS}>
                  手机号<span className="ml-0.5 text-destructive">*</span>
                </span>
                <Input
                  id="addr-phone"
                  required
                  type="text"
                  inputMode="numeric"
                  maxLength={11}
                  value={phone}
                  onChange={(event) =>
                    setPhone(event.target.value.replace(/\D/g, ""))
                  }
                  placeholder="收货手机号"
                  className={ACCOUNT_FORM_INPUT_CLASS}
                />
              </label>

              <label htmlFor="addr-region" className="block">
                <span className={ACCOUNT_FORM_LABEL_CLASS}>
                  省市区<span className="ml-0.5 text-destructive">*</span>
                </span>
                <Input
                  id="addr-region"
                  required
                  type="text"
                  maxLength={50}
                  value={region}
                  onChange={(event) => setRegion(event.target.value)}
                  placeholder="如：上海市 浦东新区"
                  className={ACCOUNT_FORM_INPUT_CLASS}
                />
              </label>

              <label htmlFor="addr-detail" className="block">
                <span className={ACCOUNT_FORM_LABEL_CLASS}>
                  详细地址<span className="ml-0.5 text-destructive">*</span>
                </span>
                <Input
                  id="addr-detail"
                  required
                  type="text"
                  maxLength={120}
                  value={detail}
                  onChange={(event) => setDetail(event.target.value)}
                  placeholder="街道、门牌号等"
                  className={ACCOUNT_FORM_INPUT_CLASS}
                />
              </label>
            </div>

            <div className="flex items-center gap-2.5">
              <Checkbox
                id="addr-default"
                checked={isDefault}
                onCheckedChange={(checked) => setIsDefault(checked === true)}
                className="size-[18px] rounded-[6px] border-brand-border/70 bg-brand-surface-warm/45 data-[state=checked]:border-brand-charcoal data-[state=checked]:bg-brand-charcoal data-[state=checked]:text-white"
              />
              <Label htmlFor="addr-default" className="text-[13px] font-normal text-brand-charcoal">
                设为默认地址
              </Label>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={cancelForm}
                disabled={saving}
                className={ACCOUNT_FORM_SECONDARY_BUTTON_CLASS}
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void saveAddress()}
                disabled={saving}
                className={ACCOUNT_FORM_PRIMARY_BUTTON_CLASS}
              >
                {saving && <Loader2 className="size-4 animate-spin" />}
                {saving ? "保存中..." : createOnly ? "保存并使用" : editingId ? "保存修改" : "保存地址"}
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="address-list"
            initial={reduceMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0, transition: fadeEnter }}
            exit={{ opacity: 0, y: -4, transition: fadeExit }}
            className="space-y-2.5"
          >
            {addresses.length === 0 ? (
              <div className="flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-[24px] bg-brand-surface-warm/65 px-4 py-7 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-card/75 text-brand-ink-soft/65">
                  <MapPin className="h-[18px] w-[18px]" strokeWidth={1.6} />
                </span>
                <p className="text-[13px] font-medium text-brand-charcoal">暂无收货地址</p>
                <p className="text-[12px] font-light leading-relaxed text-brand-ink-soft">
                  添加地址后，积分兑礼时可快速选择寄送地址
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
                {addresses.map((address) => (
                  <div
                    key={address.id}
                    className="rounded-[24px] bg-brand-surface-warm/70 px-4 py-4"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[15px] font-medium tracking-[0.01em] text-brand-charcoal">
                        {address.recipient}
                      </span>
                      {address.isDefault && (
                        <span className="inline-flex items-center rounded-full bg-card/75 px-2 py-0.5 text-[10.5px] font-normal tracking-[0.02em] text-brand-bronze-dark ring-1 ring-brand-bronze/15">
                          默认
                        </span>
                      )}
                      <span className="ml-auto text-[12.5px] font-light tabular-nums text-brand-ink-soft">
                        {address.phone}
                      </span>
                    </div>
                    <p className="mt-2 text-[13px] font-light leading-[1.8] text-brand-charcoal-light">
                      {address.region} {address.detail}
                    </p>

                    {confirmingDeleteId === address.id ? (
                      <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
                        <span className="mr-auto text-[12px] font-light text-brand-ink-soft">删除该地址？</span>
                        <button
                          type="button"
                          onClick={() => void handleDelete(address.id)}
                          disabled={deleting}
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-destructive/10 px-3 text-[12px] font-normal text-destructive transition-colors hover:bg-destructive/15 disabled:opacity-50 cursor-pointer"
                        >
                          {deleting && <Loader2 className="size-3.5 animate-spin" />}
                          确认删除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingDeleteId(null)}
                          disabled={deleting}
                          className="inline-flex h-8 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/60 px-3 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <div className="mt-3 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmingDeleteId(null);
                            startEdit(address);
                          }}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-brand-border/70 bg-card/60 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98]"
                        >
                          <Pencil className="size-3.5" strokeWidth={1.6} />
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingDeleteId(address.id)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-brand-border/70 bg-card/60 px-3.5 text-[12px] font-normal text-brand-ink-soft transition-colors hover:bg-destructive/10 hover:text-destructive active:scale-[0.98]"
                        >
                          <Trash2 className="size-3.5" strokeWidth={1.6} />
                          删除
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (addresses.length >= MAX_ADDRESSES) {
                  toast.warning(`最多保存 ${MAX_ADDRESSES} 个收货地址`);
                  return;
                }
                setConfirmingDeleteId(null);
                resetForm();
                setShowForm(true);
              }}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-brand-selected px-6 text-[13px] font-medium tracking-[0.02em] text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2 md:w-auto"
            >
              <Plus className="size-4" strokeWidth={1.8} />
              新增地址
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
