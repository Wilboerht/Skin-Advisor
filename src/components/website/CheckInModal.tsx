"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { fetchWithCsrf, POINTS_CHANGED_EVENT } from "@/lib/fetch-client";
import { useToast } from "@/components/ui/Toast";
import { localDateStr } from "@/lib/local-date";
import { STATE_META, type DiaryEntry } from "./DiaryTimeline";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";

const SKIN_TAGS = ["出油", "干燥", "暗沉", "泛红", "痘痘", "闭口", "局部受损"];
const SITUATION_TAGS = ["熬夜", "换季", "姨妈期", "压力", "医美", "醉酒", "暴晒"];
const STATE_KEYS = ["great", "good", "normal", "bad", "terrible"] as const;

interface CheckInModalProps {
    isOpen: boolean;
    onClose: () => void;
    existing: DiaryEntry | null;
    dateStr?: string;
    /** 今日首次打卡可获得的积分（仅用于底部提示） */
    rewardPoints?: number;
    onSaved: () => void;
    onAuthExpired?: () => void;
}

/**
 * CheckInModal — 护肤打卡弹层
 * 统一 ResponsiveDialog / RadioGroup / Button / Textarea
 */
export function CheckInModal({
    isOpen,
    onClose,
    existing,
    dateStr,
    rewardPoints,
    onSaved,
    onAuthExpired,
}: CheckInModalProps) {
    const toast = useToast();
    const [skinState, setSkinState] = useState<string>("good");
    const [tags, setTags] = useState<string[]>([]);
    const [note, setNote] = useState("");
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);

    const [todayOnOpen, setTodayOnOpen] = useState(() => localDateStr(new Date()));
    useEffect(() => {
        if (isOpen) setTodayOnOpen(localDateStr(new Date()));
    }, [isOpen]);

    const targetDate = dateStr ?? todayOnOpen;
    const isToday = targetDate === todayOnOpen;
    const targetLabel = new Date(`${targetDate}T00:00:00.000Z`).toLocaleDateString(
        "zh-CN",
        {
            month: "numeric",
            day: "numeric",
            timeZone: "UTC",
        },
    );

    useEffect(() => {
        if (!isOpen) return;
        setSkinState(
            existing?.skinState && STATE_META[existing.skinState]
                ? existing.skinState
                : "good",
        );
        setTags(existing?.tags?.slice(0, 5) ?? []);
        setNote(existing?.note ?? "");
    }, [isOpen, existing]);

    const toggleTag = (tag: string) => {
        if (tags.includes(tag)) {
            setTags(tags.filter((item) => item !== tag));
            return;
        }
        if (tags.length >= 5) {
            toast.info("最多选择 5 个标签");
            return;
        }
        setTags([...tags, tag]);
    };

    const handleSave = async () => {
        if (saving || savingRef.current) return;
        savingRef.current = true;
        setSaving(true);
        try {
            const submitDate = dateStr ?? localDateStr(new Date());
            const submitIsToday = submitDate === localDateStr(new Date());
            const res = await fetchWithCsrf("/api/user/diary", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    date: submitDate,
                    skinState,
                    tags,
                    note: note.trim() || undefined,
                }),
            });
            if (!res.ok) {
                if (res.status === 401) {
                    onAuthExpired?.();
                    return;
                }
                const errData = (await res.json().catch(() => null)) as {
                    error?: string;
                } | null;
                throw new Error(errData?.error || "保存未成功");
            }
            const resData = (await res.json().catch(() => null)) as {
                points?: { granted?: number };
            } | null;
            const granted = resData?.points?.granted ?? 0;
            const pointsSuffix = granted > 0 ? `，+${granted} 积分` : "";
            if (granted > 0 && typeof window !== "undefined") {
                window.dispatchEvent(new Event(POINTS_CHANGED_EVENT));
            }
            const submitLabel = new Date(
                `${submitDate}T00:00:00.000Z`,
            ).toLocaleDateString("zh-CN", {
                month: "numeric",
                day: "numeric",
                timeZone: "UTC",
            });
            toast.success(
                existing
                    ? submitIsToday
                        ? "今日记录已更新"
                        : "记录已更新"
                    : submitIsToday
                      ? `打卡成功${pointsSuffix}`
                      : `已补打卡 ${submitLabel}${pointsSuffix}`,
            );
            onSaved();
            onClose();
        } catch (err) {
            console.error("Diary check-in error:", err);
            const message =
                err instanceof Error &&
                err.message &&
                err.message !== "保存未成功"
                    ? err.message
                    : "保存未成功，请稍后再试";
            toast.error(message);
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    };

    const noteHint = existing
        ? "编辑已有记录不重复发放积分"
        : !isToday
          ? "补打卡不发放积分"
          : rewardPoints && rewardPoints > 0
            ? `今日打卡可得 +${rewardPoints} 积分`
            : null;
    const noteHintHighlight = !existing && isToday && !!rewardPoints && rewardPoints > 0;

    return (
        <ResponsiveDialog
            open={isOpen}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={
                existing
                    ? isToday
                        ? "编辑今日记录"
                        : `编辑记录 · ${targetLabel}`
                    : isToday
                      ? "今日打卡"
                      : `补打卡 · ${targetLabel}`
            }
            size="md"
            footer={
                <div className="w-full space-y-2">
                    <button
                        type="button"
                        onClick={() => void handleSave()}
                        disabled={saving}
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-brand-charcoal px-6 text-[14px] font-medium tracking-[0.02em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1px_2px_rgba(23,62,85,0.14)] transition-colors hover:bg-brand-primary active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                        {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                        {saving ? "保存中..." : existing ? "保存修改" : "完成打卡"}
                    </button>
                    {noteHint && (
                        <p
                            className={cn(
                                "text-center text-[11.5px] leading-relaxed",
                                noteHintHighlight
                                    ? "font-normal text-brand-bronze-dark"
                                    : "font-light text-brand-ink-soft",
                            )}
                        >
                            {noteHint}
                        </p>
                    )}
                </div>
            }
        >
            <div className="space-y-5">
                <RadioGroup
                    value={skinState}
                    onValueChange={setSkinState}
                    aria-label="肌肤状态"
                    className="grid grid-cols-5 gap-1 rounded-[16px] bg-brand-surface-warm/55 p-1.5"
                >
                    {STATE_KEYS.map((key) => {
                        const meta = STATE_META[key];
                        const Icon = meta.icon;
                        const selected = skinState === key;
                        const id = `checkin-state-${key}`;
                        return (
                            <label
                                key={key}
                                htmlFor={id}
                                className={cn(
                                    "flex h-[64px] cursor-pointer flex-col items-center justify-center gap-1 rounded-[12px] text-center transition-all has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-charcoal/20",
                                    selected
                                        ? "bg-card text-brand-charcoal shadow-[0_1px_4px_rgba(23,62,85,0.10)]"
                                        : "text-brand-ink-soft hover:bg-white/45",
                                )}
                            >
                                <RadioGroupItem
                                    value={key}
                                    id={id}
                                    className="sr-only"
                                />
                                <span
                                    style={{
                                        color: selected ? meta.color : undefined,
                                    }}
                                >
                                    <Icon
                                        className={cn(
                                            "h-[21px] w-[21px]",
                                            !selected && "text-brand-ink-soft/70",
                                        )}
                                        strokeWidth={1.6}
                                    />
                                </span>
                                <span
                                    className={cn(
                                        "text-[11.5px] leading-none tracking-[0.01em] transition-colors",
                                        selected
                                            ? "font-medium text-brand-charcoal"
                                            : "font-light",
                                    )}
                                >
                                    {meta.label}
                                </span>
                            </label>
                        );
                    })}
                </RadioGroup>

                <div className="space-y-4">
                    {[
                        { caption: "肌肤表现", list: SKIN_TAGS },
                        { caption: "今日情况", list: SITUATION_TAGS },
                    ].map((group, groupIndex) => (
                        <div key={group.caption}>
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <p className="text-[12px] font-light tracking-[0.02em] text-brand-ink-soft">
                                    {group.caption}
                                </p>
                                {groupIndex === 0 && (
                                    <span className="text-[11px] font-light tabular-nums text-brand-ink-soft/70">
                                        已选 {tags.length}/5
                                    </span>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {group.list.map((tag) => {
                                    const selected = tags.includes(tag);
                                    return (
                                        <button
                                            key={tag}
                                            type="button"
                                            onClick={() => toggleTag(tag)}
                                            aria-pressed={selected}
                                            className={cn(
                                                "inline-flex h-8 cursor-pointer items-center rounded-full px-3.5 text-[12px] transition-colors active:scale-[0.98]",
                                                selected
                                                    ? "bg-brand-charcoal font-medium text-white shadow-[0_1px_2px_rgba(23,62,85,0.12)]"
                                                    : "bg-brand-surface-warm/55 font-light text-brand-charcoal-light hover:bg-brand-surface-warm/85 hover:text-brand-charcoal",
                                            )}
                                        >
                                            {tag}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>

                <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <label
                            htmlFor="checkin-note"
                            className="text-[12px] font-light tracking-[0.02em] text-brand-ink-soft"
                        >
                            备注（选填）
                        </label>
                        <span className="text-[11px] font-light tabular-nums text-brand-ink-soft/70">
                            {note.length}/200
                        </span>
                    </div>
                    <textarea
                        id="checkin-note"
                        value={note}
                        onChange={(event) =>
                            setNote(event.target.value.slice(0, 200))
                        }
                        rows={3}
                        aria-label="肌肤备注"
                        placeholder="今天用了什么、肌肤有什么变化…"
                        className="w-full resize-none rounded-[14px] border border-brand-border/70 bg-brand-surface-warm/45 px-3.5 py-3 text-[14px] font-light leading-[1.8] text-brand-charcoal outline-none transition-colors placeholder:text-brand-ink-soft/55 focus:border-brand-charcoal/35 focus:ring-2 focus:ring-brand-charcoal/10"
                    />
                </div>
            </div>
        </ResponsiveDialog>
    );
}
