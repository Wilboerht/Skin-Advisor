"use client";

import { useEffect, useState } from "react";
import { Check, CircleHelp, MessageCircleHeart, X } from "lucide-react";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { useToast } from "@/components/ui/Toast";
import { useAdvisorAnalytics } from "@/hooks/useAdvisorAnalytics";
import { FeedbackReasonDialog } from "./FeedbackReasonDialog";
import { Spinner } from "@/components/ui/Spinner";
import { cn } from "@/lib/utils";
import { REPORT_CARD_SHADOW_CLASS } from "./report/ReportPanel";

interface ReportFeedbackProps {
    sessionId?: string;
    /** 报告 Tab 页脚弱化入口：不打断主视觉 */
    compact?: boolean;
}

type Verdict = "accurate" | "inaccurate" | "unsure";

const COMPACT_OPTIONS = [
    { value: "accurate", label: "准确", Icon: Check, iconClass: "text-brand-success/80" },
    { value: "inaccurate", label: "不准确", Icon: X, iconClass: "text-brand-danger/75" },
    { value: "unsure", label: "不确定", Icon: CircleHelp, iconClass: "text-brand-ink-soft" },
] as const;

function readStoredVerdict(sessionId: string): Verdict | null {
    try {
        const value = sessionStorage.getItem(`report-feedback:${sessionId}`);
        return value === "accurate" || value === "inaccurate" || value === "unsure" ? value : null;
    } catch {
        return null;
    }
}

/**
 * 报告纠错（报告级）：记录用户对整份报告准确度的判断。
 * 支持改判；选择「不准确」后会追问具体原因。
 */
export function ReportFeedback({ sessionId, compact = false }: ReportFeedbackProps) {
    const toast = useToast();
    const { trackEvent } = useAdvisorAnalytics();
    const [pending, setPending] = useState<Verdict | null>(null);
    const [submitted, setSubmitted] = useState<Verdict | null>(null);
    const [reasonOpen, setReasonOpen] = useState(false);

    // 挂载后再读 sessionStorage，避免 SSR/水合不一致
    useEffect(() => {
        if (!sessionId) return;
        setSubmitted(readStoredVerdict(sessionId));
    }, [sessionId]);

    useEffect(() => {
        if (!sessionId || !submitted) return;
        try {
            sessionStorage.setItem(`report-feedback:${sessionId}`, submitted);
        } catch { /* ignore */ }
    }, [sessionId, submitted]);

    if (!sessionId) return null;

    const submit = async (verdict: Verdict) => {
        if (pending) return;
        if (submitted === verdict) {
            // 已选「不准确」时再次点击 = 补充原因
            if (verdict === "inaccurate") setReasonOpen(true);
            return;
        }
        setPending(verdict);
        try {
            const res = await fetchWithCsrf(`/api/advisor/reports/${encodeURIComponent(sessionId)}/feedback`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ targetType: "report", targetKey: "report", verdict }),
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error((data as { error?: string }).error || "反馈失败，请稍后重试");
            }
            setSubmitted(verdict);
            trackEvent("feedback_submit", { targetType: "report", verdict });
            toast.success("感谢反馈");
            if (verdict === "inaccurate") setReasonOpen(true);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "反馈失败，请稍后重试");
        } finally {
            setPending(null);
        }
    };

    const baseButton = "inline-flex h-9 items-center gap-1 rounded-full border px-3 text-[12.5px] transition-colors disabled:opacity-50";
    const idleButton = "border-[var(--color-brand-charcoal)]/15 bg-card text-[var(--color-brand-charcoal-light)]";

    if (compact) {
        return (
            <>
                <div
                    role="group"
                    aria-label="报告准确性反馈"
                    className={cn(
                        "w-full rounded-[20px] border border-brand-border/50 bg-card p-3.5 md:flex md:items-center md:justify-between md:gap-6 md:rounded-[24px] md:px-5 md:py-4",
                        REPORT_CARD_SHADOW_CLASS,
                    )}
                >
                    <div className="flex min-w-0 items-start gap-2.5 md:items-center">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-brand-surface-warm/75 text-brand-bronze-dark">
                            <MessageCircleHeart className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                            <p className="text-[13.5px] font-medium leading-[1.5] text-brand-charcoal">这份报告准确吗？</p>
                            {submitted ? (
                                <p role="status" className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] leading-[1.6] text-brand-success">
                                    <Check className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                                    已收到反馈，感谢
                                </p>
                            ) : (
                                <p className="mt-0.5 text-[11.5px] leading-[1.6] text-brand-ink-soft md:whitespace-nowrap">
                                    你的反馈会帮助我们改进分析
                                </p>
                            )}
                        </div>
                    </div>
                    <div className="mt-3 grid w-full grid-cols-3 gap-1 rounded-full bg-brand-selected/45 p-1 md:mt-0 md:w-[300px] md:shrink-0">
                        {COMPACT_OPTIONS.map((option) => {
                            const selected = submitted === option.value;
                            const Icon = option.Icon;
                            const isPending = pending === option.value;
                            return (
                                <button
                                    key={option.value}
                                    type="button"
                                    disabled={pending !== null}
                                    onClick={() => submit(option.value)}
                                    aria-pressed={selected}
                                    className={cn(
                                        "inline-flex h-11 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 text-[12.5px] leading-none tracking-[0.02em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 disabled:cursor-wait disabled:opacity-60 md:h-10",
                                        selected
                                            ? "bg-card font-medium text-brand-charcoal"
                                            : "font-normal text-brand-ink-soft hover:bg-card/60 hover:text-brand-charcoal",
                                    )}
                                >
                                    {isPending ? (
                                        <Spinner size="xs" />
                                    ) : (
                                        <Icon className={cn("h-3.5 w-3.5 shrink-0", option.iconClass)} strokeWidth={2} aria-hidden="true" />
                                    )}
                                    {isPending ? "提交中" : option.label}
                                </button>
                            );
                        })}
                    </div>
                </div>
                <FeedbackReasonDialog
                    open={reasonOpen}
                    sessionId={sessionId}
                    targetType="report"
                    targetKey="report"
                    targetLabel="整份报告"
                    onClose={() => setReasonOpen(false)}
                />
            </>
        );
    }

    return (
        <>
            <section aria-labelledby="report-feedback-title" className="rounded-2xl border border-[var(--color-brand-charcoal)]/12 bg-card/55 px-4 py-3 lg:px-5 lg:py-4">
                <h4 id="report-feedback-title" className="text-sm font-medium text-[var(--color-brand-charcoal)]">
                    这份报告准确吗？
                </h4>
                <p className="mt-1 text-[12px] leading-[1.65] text-[var(--color-brand-ink-soft)]">
                    你的反馈会帮助我们改进分析，让下一次报告更贴近你的实际情况。
                </p>
                {submitted && (
                    <p role="status" className="mt-2 text-[12px] text-[var(--color-brand-success)]">已收到你的反馈，感谢。</p>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                    <button
                        type="button"
                        disabled={pending !== null}
                        onClick={() => submit("accurate")}
                        aria-pressed={submitted === "accurate"}
                        className={`${baseButton} ${
                            submitted === "accurate"
                                ? "border-[var(--color-brand-success)]/50 bg-[var(--color-brand-success)]/10 text-[var(--color-brand-success)]"
                                : `${idleButton} hover:border-[var(--color-brand-success)]/40 hover:text-[var(--color-brand-success)]`
                        }`}
                    >
                        {pending === "accurate" ? <Spinner size="xs" /> : <Check className="h-3.5 w-3.5" strokeWidth={2} />}
                        {pending === "accurate" ? "提交中…" : "准确"}
                    </button>
                    <button
                        type="button"
                        disabled={pending !== null}
                        onClick={() => submit("inaccurate")}
                        aria-pressed={submitted === "inaccurate"}
                        className={`${baseButton} ${
                            submitted === "inaccurate"
                                ? "border-[var(--color-brand-danger)]/50 bg-[var(--color-brand-danger)]/10 text-[var(--color-brand-danger)]"
                                : `${idleButton} hover:border-[var(--color-brand-danger)]/40 hover:text-[var(--color-brand-danger)]`
                        }`}
                    >
                        {pending === "inaccurate" ? <Spinner size="xs" /> : <X className="h-3.5 w-3.5" strokeWidth={2} />}
                        {pending === "inaccurate" ? "提交中…" : "不准确"}
                    </button>
                    <button
                        type="button"
                        disabled={pending !== null}
                        onClick={() => submit("unsure")}
                        aria-pressed={submitted === "unsure"}
                        className={`${baseButton} ${
                            submitted === "unsure"
                                ? "border-[var(--color-brand-ink-soft)]/50 bg-[var(--color-brand-ink-soft)]/10 text-[var(--color-brand-ink-soft)]"
                                : `${idleButton} hover:border-[var(--color-brand-ink-soft)]/40 hover:text-[var(--color-brand-ink-soft)]`
                        }`}
                    >
                        {pending === "unsure" ? <Spinner size="xs" /> : <CircleHelp className="h-3.5 w-3.5" strokeWidth={2} />}
                        {pending === "unsure" ? "提交中…" : "不确定"}
                    </button>
                </div>
            </section>
            <FeedbackReasonDialog
                open={reasonOpen}
                sessionId={sessionId}
                targetType="report"
                targetKey="report"
                targetLabel="整份报告"
                onClose={() => setReasonOpen(false)}
            />
        </>
    );
}
