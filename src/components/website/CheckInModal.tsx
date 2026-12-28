"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarCheck, Check, Coins } from "lucide-react";
import { fetchWithCsrf, POINTS_CHANGED_EVENT } from "@/lib/fetch-client";
import { useToast } from "@/components/ui/Toast";
import { shanghaiDateStr } from "@/lib/local-date";
import { STATE_META, type DiaryEntry } from "./DiaryTimeline";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { DialogActionButton } from "@/components/ui/DialogActionButton";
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

    const [todayOnOpen, setTodayOnOpen] = useState(() => shanghaiDateStr(new Date()));
    useEffect(() => {
        if (isOpen) setTodayOnOpen(shanghaiDateStr(new Date()));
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
        const nextSkinState =
            existing?.skinState && STATE_META[existing.skinState]
                ? existing.skinState
                : "good";
        const nextTags = existing?.tags?.slice(0, 5) ?? [];
        const nextNote = existing?.note ?? "";
        setSkinState(nextSkinState);
        setTags(nextTags);
        setNote(nextNote);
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
            const submitDate = dateStr ?? shanghaiDateStr(new Date());
            const submitIsToday = submitDate === shanghaiDateStr(new Date());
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

    const rewardAmount =
        !existing && isToday && rewardPoints && rewardPoints > 0 ? rewardPoints : null;
    const noteHint = existing
        ? "编辑已有记录不重复发放积分"
        : !isToday
          ? "补打卡不发放积分"
          : null;
    const initialSkinState =
        existing?.skinState && STATE_META[existing.skinState]
            ? existing.skinState
            : "good";
    const initialTags = existing?.tags?.slice(0, 5) ?? [];
    const initialNote = existing?.note ?? "";
    const hasChanges = !existing
        ? true
        : skinState !== initialSkinState ||
          note.trim() !== initialNote.trim() ||
          tags.length !== initialTags.length ||
          tags.some((tag) => !initialTags.includes(tag));
    const saveDisabled = saving || !hasChanges;

    return (
        <ResponsiveDialog
            open={isOpen}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={
                <span className="inline-flex items-center gap-2.5 text-[18px] font-medium tracking-[0.02em]">
                    <CalendarCheck
                        className="size-5 shrink-0 text-brand-bronze-dark"
                        strokeWidth={1.6}
                        aria-hidden="true"
                    />
                    {existing
                        ? isToday
                            ? "编辑今日记录"
                            : `编辑记录 · ${targetLabel}`
                        : isToday
                          ? "今日打卡"
                          : `补打卡 · ${targetLabel}`}
                </span>
            }
            size="md"
            dismissible={!saving}
            headerClassName="border-b-0 pb-1 pt-5"
            bodyClassName="px-6 pb-4 pt-3.5"
            footerClassName="border-t-0 px-6 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-1.5"
            footer={
                <div className="w-full">
                    <DialogActionButton
                        variant="primary"
                        loading={saving}
                        disabled={saveDisabled}
                        onClick={() => void handleSave()}
                        className="w-full"
                    >
                        {saving ? (
                            "保存中..."
                        ) : (
                            <>
                                <span>{existing ? "保存修改" : "完成打卡"}</span>
                                {rewardAmount != null && (
                                    <span className="inline-flex h-6 items-center gap-1 rounded-full bg-white/55 px-2.5 text-[11.5px] font-medium tabular-nums text-brand-primary">
                                        <Coins
                                            className="h-3 w-3 shrink-0 text-brand-bronze-dark"
                                            strokeWidth={1.8}
                                            aria-hidden="true"
                                        />
                                        +{rewardAmount} 积分
                                    </span>
                                )}
                            </>
                        )}
                    </DialogActionButton>
                    {noteHint && (
                        <p className="mt-2 text-center text-[11.5px] font-light leading-relaxed text-brand-ink-soft">
                            {noteHint}
                        </p>
                    )}
                </div>
            }
        >
            <div className="space-y-4">
                <section className="space-y-2">
                    <h3 className="text-[13.5px] font-medium tracking-[0.01em] text-brand-charcoal">
                        肌肤状态
                    </h3>
                    <RadioGroup
                        value={skinState}
                        onValueChange={setSkinState}
                        aria-label="肌肤状态"
                        className="grid grid-cols-5 gap-1 rounded-[18px] bg-brand-surface-warm/65 p-1 focus-within:ring-2 focus-within:ring-ring"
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
                                        "flex h-[60px] cursor-pointer flex-col items-center justify-center gap-1 rounded-[14px] text-center transition-all has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-charcoal/20",
                                        selected
                                            ? "bg-card text-brand-charcoal shadow-[0_1px_3px_rgba(23,62,85,0.08)]"
                                            : "text-brand-ink-soft hover:bg-card/50",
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
                                                "h-[22px] w-[22px]",
                                                !selected && "text-brand-ink-soft/70",
                                            )}
                                            strokeWidth={1.6}
                                        />
                                    </span>
                                    <span
                                        className={cn(
                                            "text-[12px] leading-none tracking-[0.01em] transition-colors",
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
                </section>

                <div className="space-y-3.5">
                    {[
                        { caption: "肌肤表现", list: SKIN_TAGS },
                        { caption: "今日情况", list: SITUATION_TAGS },
                    ].map((group, groupIndex) => (
                        <section key={group.caption}>
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <h3 className="text-[13.5px] font-medium tracking-[0.01em] text-brand-charcoal">
                                    {group.caption}
                                </h3>
                                {groupIndex === 0 && (
                                    <div className="flex items-center gap-1.5">
                                        {tags.length > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setTags([])}
                                                className="inline-flex h-6 cursor-pointer items-center rounded-full px-2 text-[11px] font-light text-brand-ink-soft transition-colors hover:bg-brand-surface-warm/70 hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/20"
                                            >
                                                清空
                                            </button>
                                        )}
                                        <span className="text-[11px] font-light tabular-nums text-brand-ink-soft">
                                            已选 {tags.length}/5
                                        </span>
                                    </div>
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
                                                "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-[12.5px] transition-colors duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                                selected
                                                    ? "border-brand-bronze/25 bg-brand-selected font-medium text-brand-charcoal"
                                                    : "border-brand-border/70 bg-card/55 font-light text-brand-charcoal-light hover:bg-brand-surface-warm hover:text-brand-charcoal",
                                            )}
                                        >
                                            {selected && (
                                                <Check
                                                    className="h-3 w-3 shrink-0 text-brand-bronze-dark"
                                                    strokeWidth={2.2}
                                                    aria-hidden="true"
                                                />
                                            )}
                                            {tag}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                    ))}
                </div>

                <section className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <label
                            htmlFor="checkin-note"
                            className="text-[13.5px] font-medium tracking-[0.01em] text-brand-charcoal"
                        >
                            备注（选填）
                        </label>
                        <span className="text-[11px] font-light tabular-nums text-brand-ink-soft">
                            {note.length}/200
                        </span>
                    </div>
                    <textarea
                        id="checkin-note"
                        value={note}
                        onChange={(event) =>
                            setNote(event.target.value.slice(0, 200))
                        }
                        rows={2}
                        maxLength={200}
                        aria-label="肌肤备注"
                        placeholder="记录今天的护肤或肌肤变化…"
                        className="w-full min-h-[82px] resize-none rounded-[16px] border border-brand-border/60 bg-card/55 px-3.5 py-2.5 text-[16px] font-light leading-[1.75] text-brand-charcoal outline-none transition-colors placeholder:text-brand-ink-soft/60 focus:border-brand-charcoal/30 focus:bg-card focus:ring-2 focus:ring-brand-charcoal/10 md:text-[14px]"
                    />
                </section>
            </div>
        </ResponsiveDialog>
    );
}
