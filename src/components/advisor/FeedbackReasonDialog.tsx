"use client";

import { useEffect, useState } from "react";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { useToast } from "@/components/ui/Toast";
import { useAdvisorAnalytics } from "@/hooks/useAdvisorAnalytics";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { DialogActionButton } from "@/components/ui/DialogActionButton";
import { Textarea } from "@/components/ui/Textarea";
import { cn } from "@/lib/utils";

interface FeedbackReasonDialogProps {
    open: boolean;
    sessionId: string;
    targetType: "dimension" | "finding" | "report";
    targetKey: string;
    targetLabel?: string;
    onClose: () => void;
}

const REASON_OPTIONS = [
    "判断和实际不符",
    "描述看不懂",
    "建议不适合我",
    "其他",
];

/**
 * 「哪里不准」追问弹层：统一 ResponsiveDialog + Button + Textarea
 */
export function FeedbackReasonDialog({
    open,
    sessionId,
    targetType,
    targetKey,
    targetLabel,
    onClose,
}: FeedbackReasonDialogProps) {
    const toast = useToast();
    const { trackEvent } = useAdvisorAnalytics();
    const [reason, setReason] = useState("");
    const [note, setNote] = useState("");
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!open) return;
        setReason("");
        setNote("");
    }, [open]);

    const handleClose = () => {
        if (submitting) return;
        onClose();
    };

    const composed = [reason, note.trim()].filter(Boolean).join("：");

    const submit = async () => {
        if (submitting || !composed) return;
        setSubmitting(true);
        try {
            const res = await fetchWithCsrf(
                `/api/advisor/reports/${encodeURIComponent(sessionId)}/feedback`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        targetType,
                        targetKey,
                        verdict: "inaccurate",
                        note: composed,
                    }),
                },
            );
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(
                    (data as { error?: string }).error ||
                        "提交失败，请稍后重试",
                );
            }
            trackEvent("feedback_submit", {
                targetType,
                targetKey,
                verdict: "inaccurate",
                action: "reason",
            });
            toast.success("已记录原因，感谢反馈");
            onClose();
        } catch (error) {
            toast.error(
                error instanceof Error ? error.message : "提交失败，请稍后重试",
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <ResponsiveDialog
            open={open}
            onOpenChange={(next) => {
                if (!next) handleClose();
            }}
            title="哪里不准？"
            description={
                targetLabel
                    ? `关于「${targetLabel}」：补充原因能帮我们更快定位问题，不选也可以直接关闭。`
                    : "补充原因能帮我们更快定位问题，不选也可以直接关闭。"
            }
            size="md"
            dismissible={!submitting}
            footerClassName="grid grid-cols-2 gap-2.5"
            footer={
                <>
                    <DialogActionButton
                        variant="secondary"
                        onClick={handleClose}
                        disabled={submitting}
                    >
                        暂不反馈
                    </DialogActionButton>
                    <DialogActionButton
                        onClick={submit}
                        loading={submitting}
                        disabled={!composed}
                    >
                        提交原因
                    </DialogActionButton>
                </>
            }
        >
            <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                    {REASON_OPTIONS.map((option) => {
                        const selected = reason === option;
                        return (
                            <button
                                key={option}
                                type="button"
                                aria-pressed={selected}
                                onClick={() =>
                                    setReason(selected ? "" : option)
                                }
                                className={cn(
                                    "inline-flex h-9 cursor-pointer items-center justify-center rounded-full border px-3.5 text-[12.5px] tracking-[0.02em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                                    selected
                                        ? "border-brand-bronze/25 bg-brand-selected font-medium text-brand-charcoal"
                                        : "border-brand-border/70 bg-card/60 font-normal text-brand-charcoal-light hover:bg-brand-surface-warm",
                                )}
                            >
                                {option}
                            </button>
                        );
                    })}
                </div>

                <Textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={200}
                    rows={3}
                    placeholder="补充说明（可选）"
                    aria-label="补充说明"
                    className="resize-none"
                />
            </div>
        </ResponsiveDialog>
    );
}
