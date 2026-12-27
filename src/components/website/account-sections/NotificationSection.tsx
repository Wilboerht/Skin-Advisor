"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, Loader2 } from "lucide-react";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { useToast } from "@/components/ui/Toast";
import {
    ACCOUNT_FORM_HINT_CLASS,
    ACCOUNT_FORM_PRIMARY_BUTTON_CLASS,
    ACCOUNT_FORM_SECONDARY_BUTTON_CLASS,
} from "@/components/website/account-styles";

interface NotificationSectionProps {
    onSessionExpired: () => void;
    onCancel: () => void;
}

type Topic =
    | "report_ready"
    | "lifecycle_day1"
    | "lifecycle_day3"
    | "lifecycle_day7"
    | "season_change"
    | "retest";

interface Preference {
    topic: Topic;
    label: string;
    enabled: boolean;
    customized: boolean;
    available?: boolean;
    unavailableReason?: string;
}

const DESCRIPTIONS: Record<Topic, string> = {
    report_ready: "测肤报告生成后，通过微信通知你及时查看。",
    lifecycle_day1: "报告生成次日，回顾报告与护理建议。",
    lifecycle_day3: "接收产品与护肤建议，默认关闭。",
    lifecycle_day7: "测肤一周后，邀请你反馈使用感受。",
    season_change: "接收换季护肤与活动推荐，默认关闭。",
    retest: "建议复测周期到达时，提醒你关注肌肤变化。",
};

export function NotificationSection({ onSessionExpired, onCancel }: NotificationSectionProps) {
    const toast = useToast();
    const [preferences, setPreferences] = useState<Preference[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        setLoadError(false);
        setLoading(true);
        try {
            const res = await fetchWithCsrf("/api/account/notifications", { cache: "no-store" });
            if (res.status === 401) {
                onSessionExpired();
                return;
            }
            const data = await res.json().catch(() => null) as {
                success?: boolean;
                preferences?: Preference[];
            } | null;
            if (!res.ok || !data?.success || !Array.isArray(data.preferences)) {
                throw new Error("通知偏好加载失败");
            }
            setPreferences(data.preferences);
            setDirty(false);
        } catch {
            setLoadError(true);
            toast.error("通知偏好加载失败，请稍后重试");
        } finally {
            setLoading(false);
        }
    }, [onSessionExpired, toast]);

    useEffect(() => {
        void load();
    }, [load]);

    const save = async () => {
        if (saving || !dirty) return;
        setSaving(true);
        try {
            const res = await fetchWithCsrf("/api/account/notifications", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    preferences: preferences.map(({ topic, enabled }) => ({ topic, enabled })),
                }),
            });
            if (res.status === 401) {
                onSessionExpired();
                return;
            }
            const data = await res.json().catch(() => null) as {
                success?: boolean;
                preferences?: Preference[];
                error?: string;
            } | null;
            if (!res.ok || !data?.success || !Array.isArray(data.preferences)) {
                throw new Error(data?.error || "通知偏好保存失败");
            }
            setPreferences(data.preferences);
            setDirty(false);
            toast.success("通知偏好已保存");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "通知偏好保存失败");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="max-w-xl space-y-4">
            <div className="flex items-start gap-3">
                <BellRing className="mt-0.5 size-5 shrink-0 text-brand-bronze-dark" aria-hidden="true" />
                <p className={ACCOUNT_FORM_HINT_CLASS}>
                    服务类通知默认开启，营销推荐默认关闭。关闭后，已排队但尚未发送的同类消息也会停止。
                </p>
            </div>
            {loading ? (
                <div className="flex items-center gap-2 py-6 text-sm text-brand-ink-soft" role="status">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    正在加载通知偏好
                </div>
            ) : loadError && preferences.length === 0 ? (
                <div className="rounded-2xl border border-brand-border/60 bg-card px-4 py-6 text-center" role="alert">
                    <p className="text-sm text-brand-ink-soft">通知偏好加载失败</p>
                    <button
                        type="button"
                        onClick={() => void load()}
                        className="mt-3 rounded-full border border-brand-border px-4 py-2 text-sm text-brand-charcoal"
                    >
                        重新加载
                    </button>
                </div>
            ) : (
                <div className="space-y-2">
                    {preferences.map((preference) => {
                        const unavailable = preference.available === false;
                        return (
                        <label
                            key={preference.topic}
                            className={`flex items-center justify-between gap-4 rounded-2xl border border-brand-border/60 bg-card px-4 py-3 ${
                                unavailable ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                            }`}
                        >
                            <span className="min-w-0">
                                <span className="block text-sm font-medium text-brand-charcoal">
                                    {preference.label}
                                    {unavailable && (
                                        <span className="ml-2 rounded-full bg-brand-surface-warm px-2 py-0.5 text-[11px] text-brand-ink-soft">
                                            暂未开通
                                        </span>
                                    )}
                                </span>
                                <span className="mt-1 block text-xs leading-relaxed text-brand-ink-soft">
                                    {unavailable
                                        ? (preference.unavailableReason || "该通知渠道暂未开通")
                                        : DESCRIPTIONS[preference.topic]}
                                </span>
                            </span>
                            <input
                                type="checkbox"
                                role="switch"
                                checked={unavailable ? false : preference.enabled}
                                disabled={saving || unavailable}
                                onChange={(event) => {
                                    if (unavailable) return;
                                    const enabled = event.target.checked;
                                    setDirty(true);
                                    setPreferences((current) => current.map((item) => (
                                        item.topic === preference.topic ? { ...item, enabled } : item
                                    )));
                                }}
                                aria-label={preference.label}
                                className="size-5 shrink-0 accent-brand-primary disabled:cursor-not-allowed"
                            />
                        </label>
                        );
                    })}
                </div>
            )}
            <div className="flex items-center gap-3 pt-2">
                <button
                    type="button"
                    onClick={onCancel}
                    disabled={saving}
                    className={ACCOUNT_FORM_SECONDARY_BUTTON_CLASS}
                >
                    返回
                </button>
                <button
                    type="button"
                    onClick={() => void save()}
                    disabled={loading || saving || !dirty || preferences.length === 0}
                    className={ACCOUNT_FORM_PRIMARY_BUTTON_CLASS}
                >
                    {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                    {saving ? "保存中..." : "保存偏好"}
                </button>
            </div>
        </div>
    );
}
