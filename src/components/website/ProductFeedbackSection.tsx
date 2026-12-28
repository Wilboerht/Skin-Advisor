"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { ChevronRight, Loader2, Star } from "lucide-react";
import { fetchWithCsrf, fetchWithTimeout } from "@/lib/fetch-client";
import { useToast } from "@/components/ui/Toast";
import { useAdvisorAnalytics } from "@/hooks/useAdvisorAnalytics";
import { DialogActionButton } from "@/components/ui/DialogActionButton";
import { SpecularButton } from "@/components/ui/SpecularButton";
import { Textarea } from "@/components/ui/Textarea";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { LoadingImg } from "@/components/ui/LoadingImage";
import { Spinner } from "@/components/ui/Spinner";
import { cn } from "@/lib/utils";

interface PendingItem {
    sessionId: string;
    completedAt: string;
    daysSince: number;
    productId: string;
    productName: string;
    category?: string;
    image?: string;
    reason?: string;
}

const EFFECT_OPTIONS = [
    { value: "improved", label: "改善明显" },
    { value: "slight", label: "略有改善" },
    { value: "none", label: "没有变化" },
    { value: "worse", label: "变差" },
];

const SKIN_FEEL_OPTIONS = [
    { value: "light", label: "清爽" },
    { value: "moist", label: "滋润" },
    { value: "sticky", label: "略黏" },
    { value: "irritating", label: "有刺激" },
];

/** 首页入口卡：默认收起，仅展示待反馈数量，点击进入独立反馈页 */
export function ProductFeedbackEntry({
    onClick,
    className,
}: {
    onClick: () => void;
    className?: string;
}) {
    const [count, setCount] = useState<number | null>(null);
    const [countLoading, setCountLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const res = await fetchWithTimeout(
                    "/api/user/product-feedback/pending",
                    {},
                    8000,
                );
                if (!res.ok) throw new Error("load failed");
                const data = (await res.json()) as { items?: PendingItem[] };
                if (!cancelled) {
                    setCount(Array.isArray(data.items) ? data.items.length : 0);
                }
            } catch {
                if (!cancelled) setCount(null);
            } finally {
                if (!cancelled) setCountLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const subtitle = countLoading ? (
        <span className="inline-flex items-center gap-1">
            <Spinner size="xs" className="text-[#48617A]" />
            加载中...
        </span>
    ) : count === null ? (
        "查看待反馈产品"
    ) : count > 0 ? (
        `${count} 款产品待反馈`
    ) : (
        "暂无待反馈产品"
    );

    return (
        <SpecularButton
            type="button"
            onClick={onClick}
            radius={18}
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
      labelClassName="flex w-full items-center justify-between gap-3"
      className={cn(
        "w-full rounded-[18px] border border-white/70 bg-gradient-to-br from-[#E1EBF5] to-[#CFDFED] px-3.5 py-3 text-left shadow-[0_1px_3px_rgba(23,62,85,0.08)] transition-[filter] hover:brightness-[1.02]",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-[72px] shrink-0 items-center justify-center rounded-[12px] bg-white/80 px-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
          <Image
            src="/NIHPLOD-logo.svg"
            alt="NIHPLOD"
            width={128}
            height={36}
            className="h-auto w-full object-contain"
          />
        </span>
        <span className="min-w-0">
          <span className="block text-[14px] font-medium tracking-[0.01em] text-brand-primary">
            产品使用反馈
          </span>
          <span className="mt-0.5 block text-[11.5px] font-light text-[#48617A]">
            {subtitle}
          </span>
        </span>
      </span>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/70 text-brand-primary/65 transition-colors">
        <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
      </span>
    </SpecularButton>
    );
}

/**
 * 站内产品反馈：进入护肤档案后加载「已完成 28 天以上、尚未反馈」的推荐产品
 */
export function ProductFeedbackSection({ className }: { className?: string }) {
    const toast = useToast();
    const { trackEvent } = useAdvisorAnalytics();
    const [items, setItems] = useState<PendingItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [selected, setSelected] = useState<PendingItem | null>(null);
    // 退出动画期间保留最后一次选中的产品信息，避免标题/说明先消失
    const [lastSelected, setLastSelected] = useState<PendingItem | null>(null);
    useEffect(() => {
        if (selected) setLastSelected(selected);
    }, [selected]);
    const renderedSelected = selected ?? lastSelected;
    const [rating, setRating] = useState(0);
    const [skinFeel, setSkinFeel] = useState("");
    const [effect, setEffect] = useState("");
    const [repurchase, setRepurchase] = useState<boolean | null>(null);
    const [note, setNote] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        setError(false);
        try {
            const res = await fetchWithTimeout(
                "/api/user/product-feedback/pending",
                {},
                8000,
            );
            if (!res.ok) throw new Error("load failed");
            const data = (await res.json()) as { items?: PendingItem[] };
            setItems(Array.isArray(data.items) ? data.items : []);
        } catch {
            setError(true);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const openForm = (item: PendingItem) => {
        setSelected(item);
        setRating(0);
        setSkinFeel("");
        setEffect("");
        setRepurchase(null);
        setNote("");
    };

    const closeForm = () => {
        if (submitting) return;
        setSelected(null);
    };

    const submit = async () => {
        if (!selected || submitting) return;
        if (rating < 1) {
            toast.warning("请先给产品打分");
            return;
        }
        setSubmitting(true);
        try {
            const res = await fetchWithCsrf("/api/user/product-feedback", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    productId: selected.productId,
                    sessionId: selected.sessionId,
                    rating,
                    skinFeel: skinFeel || null,
                    effect: effect || null,
                    repurchase,
                    note: note.trim() || null,
                }),
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(
                    (data as { error?: string }).error ||
                        "提交失败，请稍后重试",
                );
            }
            trackEvent("feedback_submit", {
                targetType: "product",
                productId: selected.productId,
                rating,
            });
            setItems((previous) =>
                previous.filter(
                    (item) =>
                        !(
                            item.productId === selected.productId &&
                            item.sessionId === selected.sessionId
                        ),
                ),
            );
            setSelected(null);
            toast.success("感谢反馈，已记录你的使用感受");
        } catch (err) {
            toast.error(
                err instanceof Error ? err.message : "提交失败，请稍后重试",
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <section className={cn("mb-0", className)} aria-label="产品使用反馈">
            {loading ? (
                <div className="flex min-h-[180px] items-center justify-center gap-2 rounded-[24px] bg-brand-surface-warm/65 text-[12.5px] font-light text-brand-ink-soft">
                    <Loader2 className="h-4 w-4 animate-spin text-brand-bronze-dark/70" />
                    正在查询待反馈产品...
                </div>
            ) : error ? (
                <div className="flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-[24px] bg-brand-surface-warm/65 px-4 text-center text-[12.5px] font-light text-brand-ink-soft">
                    待反馈产品加载失败，请稍后重试
                    <button
                        type="button"
                        onClick={() => void load()}
                        className="inline-flex h-8 cursor-pointer items-center rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm"
                    >
                        重新加载
                    </button>
                </div>
            ) : items.length === 0 ? (
                <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-[24px] bg-brand-surface-warm/65 px-4 py-8 text-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-card/75 text-brand-ink-soft/65">
                        <Star className="h-[18px] w-[18px]" strokeWidth={1.6} />
                    </span>
                    <p className="text-[13px] font-medium text-brand-charcoal">暂无待反馈产品</p>
                    <p className="text-[12.5px] font-light leading-relaxed text-brand-ink-soft">
                        使用满 28 天的推荐产品会出现在这里
                    </p>
                </div>
            ) : (
                <>
                    <p className="mb-3 px-1 text-[12.5px] font-light leading-relaxed text-brand-ink-soft">
                        共 {items.length} 款产品已完成 28 天使用，等待你的真实反馈
                    </p>
                    <div className="space-y-3">
                        {items.map((item) => (
                            <div
                                key={`${item.sessionId}-${item.productId}`}
                                className="flex items-center gap-3 rounded-[24px] bg-brand-surface-warm/65 p-4"
                            >
                                {item.image ? (
                                    <LoadingImg
                                        src={item.image}
                                        alt=""
                                        wrapperClassName="h-14 w-14 shrink-0 rounded-[16px] border border-white/70"
                                        className="object-cover"
                                        spinnerSize="sm"
                                        fallback={
                                            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[16px] border border-white/70 bg-card/70 text-brand-ink-soft/55">
                                                <Star className="h-5 w-5" strokeWidth={1.5} />
                                            </span>
                                        }
                                    />
                                ) : (
                                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[16px] border border-white/70 bg-card/70 text-brand-ink-soft/55">
                                        <Star className="h-5 w-5" strokeWidth={1.5} />
                                    </span>
                                )}
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-[14.5px] font-medium tracking-[0.01em] text-brand-charcoal">
                                        {item.productName}
                                    </p>
                                    <p className="mt-0.5 text-[12.5px] font-light text-brand-ink-soft/90">
                                        已使用 {item.daysSince} 天
                                        {item.category ? ` · ${item.category}` : ""}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => openForm(item)}
                                    className="inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full bg-brand-selected px-3.5 text-[12px] font-medium text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98]"
                                >
                                    填写反馈
                                </button>
                            </div>
                        ))}
                    </div>
                </>
            )}

            <ResponsiveDialog
                open={!!selected}
                onOpenChange={(open) => {
                    if (!open) closeForm();
                }}
                title={renderedSelected?.productName}
                description={
                    renderedSelected
                        ? `使用 ${renderedSelected.daysSince} 天后的真实感受`
                        : undefined
                }
                size="md"
                dismissible={!submitting}
                footerClassName="grid grid-cols-2 gap-2.5"
                footer={
                    <>
                        <DialogActionButton
                            variant="secondary"
                            onClick={closeForm}
                            disabled={submitting}
                        >
                            取消
                        </DialogActionButton>
                        <DialogActionButton
                            onClick={submit}
                            loading={submitting}
                        >
                            提交反馈
                        </DialogActionButton>
                    </>
                }
            >
                <div className="space-y-5">
                    <div>
                        <p className="mb-2 text-[13.5px] font-medium tracking-[0.01em] text-brand-charcoal">整体评分</p>
                        <div className="flex gap-1">
                            {[1, 2, 3, 4, 5].map((value) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => setRating(value)}
                                    aria-label={`${value} 星`}
                                    aria-pressed={rating === value}
                                    className="flex size-11 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-brand-surface-warm active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <Star
                                        className={cn(
                                            "size-6 transition-colors",
                                            value <= rating
                                                ? "fill-brand-gold text-brand-gold"
                                                : "text-brand-ink-soft/25",
                                        )}
                                    />
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <p className="mb-2 text-[13.5px] font-medium tracking-[0.01em] text-brand-charcoal">肤感</p>
                        <div className="flex flex-wrap gap-2">
                            {SKIN_FEEL_OPTIONS.map((option) => {
                                const active = skinFeel === option.value;
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() =>
                                            setSkinFeel(
                                                active ? "" : option.value,
                                            )
                                        }
                                        className={cn(
                                            "inline-flex h-9 cursor-pointer items-center justify-center rounded-full border px-3.5 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]",
                                            active
                                                ? "border-brand-bronze/25 bg-brand-selected font-medium text-brand-charcoal"
                                                : "border-brand-border/70 bg-card/60 font-normal text-brand-charcoal-light hover:bg-brand-surface-warm",
                                        )}
                                    >
                                        {option.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div>
                        <p className="mb-2 text-[13.5px] font-medium tracking-[0.01em] text-brand-charcoal">效果变化</p>
                        <div className="flex flex-wrap gap-2">
                            {EFFECT_OPTIONS.map((option) => {
                                const active = effect === option.value;
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() =>
                                            setEffect(
                                                active ? "" : option.value,
                                            )
                                        }
                                        className={cn(
                                            "inline-flex h-9 cursor-pointer items-center justify-center rounded-full border px-3.5 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]",
                                            active
                                                ? "border-brand-bronze/25 bg-brand-selected font-medium text-brand-charcoal"
                                                : "border-brand-border/70 bg-card/60 font-normal text-brand-charcoal-light hover:bg-brand-surface-warm",
                                        )}
                                    >
                                        {option.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div>
                        <p className="mb-2 text-[13.5px] font-medium tracking-[0.01em] text-brand-charcoal">是否愿意回购</p>
                        <div className="flex gap-2">
                            {[
                                { value: true, label: "愿意" },
                                { value: false, label: "暂不" },
                            ].map((option) => {
                                const active = repurchase === option.value;
                                return (
                                    <button
                                        key={option.label}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() =>
                                            setRepurchase(option.value)
                                        }
                                        className={cn(
                                            "inline-flex h-9 cursor-pointer items-center justify-center rounded-full border px-3.5 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]",
                                            active
                                                ? "border-brand-bronze/25 bg-brand-selected font-medium text-brand-charcoal"
                                                : "border-brand-border/70 bg-card/60 font-normal text-brand-charcoal-light hover:bg-brand-surface-warm",
                                        )}
                                    >
                                        {option.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <Textarea
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        maxLength={200}
                        rows={3}
                        placeholder="补充说明（可选）"
                        className="resize-none rounded-[16px] border-brand-border/60 bg-brand-surface-warm/45 focus-visible:border-brand-charcoal/30 focus-visible:ring-brand-charcoal/10"
                    />
                </div>
            </ResponsiveDialog>
        </section>
    );
}
