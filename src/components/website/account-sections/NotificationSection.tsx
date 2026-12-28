"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, Loader2 } from "lucide-react";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { useToast } from "@/components/ui/Toast";
import {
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

const TOPIC_GROUPS: Array<{ key: string; title: string; hint: string; topics: Topic[] }> = [
    {
        key: "service",
        title: "服务与提醒",
        hint: "默认开启",
        topics: ["report_ready", "lifecycle_day1", "lifecycle_day7", "retest"],
    },
    {
        key: "marketing",
        title: "产品与活动",
        hint: "默认关闭",
        topics: ["lifecycle_day3", "season_change"],
    },
];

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

    useEffect(() => {
        if (!dirty) return;
        const handler = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", handler);
        return () => window.removeEventListener("beforeunload", handler);
    }, [dirty]);

    const togglePreference = (topic: Topic, enabled: boolean) => {
        const target = preferences.find((item) => item.topic === topic);
        if (!target || target.available === false) return;
        setDirty(true);
        setPreferences((current) =>
            current.map((item) => (item.topic === topic ? { ...item, enabled } : item))
        );
    };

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

    const groupedTopicSet = new Set(TOPIC_GROUPS.flatMap((group) => group.topics));
    const groupedPreferences = TOPIC_GROUPS.map((group) => ({
        ...group,
        items: group.topics
            .map((topic) => preferences.find((item) => item.topic === topic))
            .filter((item): item is Preference => Boolean(item)),
    })).filter((group) => group.items.length > 0);
    const otherPreferences = preferences.filter((item) => !groupedTopicSet.has(item.topic));
    if (otherPreferences.length > 0) {
        groupedPreferences.push({
            key: "other",
            title: "其他通知",
            hint: "",
            topics: [],
            items: otherPreferences,
        });
    }

    return (
        <div className="-mx-6 -mt-5 md:mx-0 md:mt-0 md:max-w-xl">
            {/* 全宽说明带：移动端贴边，桌面端保持卡片 */}
            <div className="flex items-start gap-3 border-y border-brand-border/45 bg-brand-surface-warm/65 px-6 py-4 md:rounded-2xl md:border md:px-4 md:py-3.5">
                <BellRing
                    className="mt-0.5 size-[18px] shrink-0 text-brand-bronze-dark"
                    strokeWidth={1.7}
                    aria-hidden="true"
                />
                <p className="text-[12.5px] font-light leading-[1.8] text-brand-ink-soft">
                    <span className="font-normal text-brand-charcoal">
                        服务类通知默认开启，营销推荐默认关闭。
                    </span>
                    关闭后，尚未发送的同类提醒也会停止。微信通知需在小程序内完成订阅授权（一次性授权，用完后可重新授权）。
                </p>
            </div>

            {loading ? (
                <div
                    role="status"
                    className="flex items-center justify-center gap-2 border-b border-brand-border/45 bg-white/35 px-6 py-10 text-[13px] font-light text-brand-ink-soft"
                >
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    正在加载通知偏好…
                </div>
            ) : loadError && preferences.length === 0 ? (
                <div
                    role="alert"
                    className="flex flex-col items-center gap-3 border-b border-brand-border/45 bg-white/35 px-6 py-8 text-center"
                >
                    <p className="text-[13px] font-light text-brand-ink-soft">通知偏好加载失败</p>
                    <button
                        type="button"
                        onClick={() => void load()}
                        className={ACCOUNT_FORM_SECONDARY_BUTTON_CLASS}
                    >
                        重新加载
                    </button>
                </div>
            ) : (
                <>
                    <div className="space-y-5 py-4">
                        {groupedPreferences.map((group) => (
                            <section key={group.key} aria-label={group.title}>
                                <div className="flex items-center justify-between gap-3 px-6 pb-2 md:px-0">
                                    <h3 className="text-[12px] font-normal tracking-[0.04em] text-brand-ink-soft">
                                        {group.title}
                                    </h3>
                                    <span className="text-[11px] font-light text-brand-ink-soft/75">
                                        {group.hint}
                                    </span>
                                </div>
                                <div className="divide-y divide-brand-border/45 border-y border-brand-border/45 bg-white/45 md:overflow-hidden md:rounded-2xl md:border">
                                    {group.items.map((preference) => {
                                        const unavailable = preference.available === false;
                                        const checked = !unavailable && preference.enabled;
                                        const tag =
                                            preference.unavailableReason === "该通知渠道暂未开通"
                                                ? "暂未开通"
                                                : "暂不可用";
                                        return (
                                            <button
                                                key={preference.topic}
                                                type="button"
                                                role="switch"
                                                aria-checked={checked}
                                                aria-label={preference.label}
                                                disabled={saving || unavailable}
                                                onClick={() =>
                                                    togglePreference(preference.topic, !checked)
                                                }
                                                className={`flex w-full items-center justify-between gap-4 px-6 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal/20 md:px-4 ${
                                                    unavailable
                                                        ? "cursor-not-allowed opacity-60"
                                                        : "cursor-pointer hover:bg-brand-surface-warm/30 active:bg-brand-surface-warm/45 disabled:cursor-wait disabled:opacity-60"
                                                }`}
                                            >
                                                <span className="min-w-0">
                                                    <span className="flex flex-wrap items-center gap-2 text-[14px] font-normal leading-[1.5] text-brand-charcoal">
                                                        <span>{preference.label}</span>
                                                        {unavailable && (
                                                            <span className="rounded-full bg-brand-charcoal/5 px-2 py-0.5 text-[11px] font-light leading-[1.4] text-brand-ink-soft">
                                                                {tag}
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="mt-1 block text-[12px] font-light leading-[1.7] text-brand-ink-soft">
                                                        {unavailable
                                                            ? preference.unavailableReason || "该通知渠道暂未开通"
                                                            : DESCRIPTIONS[preference.topic]}
                                                    </span>
                                                </span>
                                                <span
                                                    aria-hidden="true"
                                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 motion-reduce:transition-none ${
                                                        checked
                                                            ? "border-brand-charcoal bg-brand-charcoal"
                                                            : "border-brand-border bg-brand-surface-warm/70"
                                                    }`}
                                                >
                                                    <span
                                                        className={`absolute left-[2px] h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(23,62,85,0.18)] transition-transform duration-200 motion-reduce:transition-none ${
                                                            checked
                                                                ? "translate-x-[22px]"
                                                                : "translate-x-0"
                                                        }`}
                                                    />
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </section>
                        ))}
                    </div>

                    <div className="sticky bottom-0 z-10 flex items-center gap-3 border-t border-brand-border/45 bg-card/95 px-6 py-3 backdrop-blur-sm md:static md:rounded-2xl md:border md:border-brand-border/50 md:px-4">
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
                            aria-busy={saving || undefined}
                            className={ACCOUNT_FORM_PRIMARY_BUTTON_CLASS}
                        >
                            {saving && (
                                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                            )}
                            {saving ? "保存中..." : dirty ? "保存偏好" : "已保存"}
                        </button>
                        <span className="sr-only" role="status" aria-live="polite">
                            {dirty ? "有未保存的更改" : "所有更改已保存"}
                        </span>
                    </div>
                </>
            )}
        </div>
    );
}
