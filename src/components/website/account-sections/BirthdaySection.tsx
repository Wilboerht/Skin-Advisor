"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Loader2, Lock } from "lucide-react";
import { useReducedMotion } from "framer-motion";
import { useToast } from "@/components/ui/Toast";
import { localDateStr } from "@/lib/local-date";
import {
    ACCOUNT_FORM_HINT_CLASS,
    ACCOUNT_FORM_PRIMARY_BUTTON_CLASS,
    ACCOUNT_FORM_SECONDARY_BUTTON_CLASS,
} from "@/components/website/account-styles";

const ITEM_HEIGHT = 40;
const WHEEL_HEIGHT = 200;
const WHEEL_PADDING = 80;
const START_YEAR = 1920;
const WHEEL_MASK =
    "linear-gradient(to bottom, transparent 0%, black 22%, black 78%, transparent 100%)";

interface WheelItem {
    value: number;
    label: string;
}

interface WheelColumnProps {
    items: WheelItem[];
    value: number;
    onChange: (value: number) => void;
    ariaLabel: string;
    className?: string;
    reduceMotion: boolean | null;
}

function WheelColumn({
    items,
    value,
    onChange,
    ariaLabel,
    className,
    reduceMotion,
}: WheelColumnProps) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const rafRef = useRef<number | null>(null);
    const timerRef = useRef<number | null>(null);
    const programmaticRef = useRef(false);
    const index = Math.max(
        0,
        items.findIndex((item) => item.value === value),
    );

    useEffect(() => {
        const el = scrollRef.current;
        if (!el || programmaticRef.current) return;
        const target = index * ITEM_HEIGHT;
        if (Math.abs(el.scrollTop - target) > ITEM_HEIGHT * 0.75) {
            el.scrollTop = target;
        }
    }, [index, items.length]);

    useEffect(
        () => () => {
            if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
            if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        },
        [],
    );

    const selectIndex = (nextIndex: number) => {
        const clamped = Math.min(items.length - 1, Math.max(0, nextIndex));
        const item = items[clamped];
        if (!item) return;
        programmaticRef.current = true;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(
            () => {
                programmaticRef.current = false;
            },
            reduceMotion ? 0 : 380,
        );
        if (item.value !== value) onChange(item.value);
        const el = scrollRef.current;
        if (el) {
            const target = clamped * ITEM_HEIGHT;
            if (Math.abs(el.scrollTop - target) > 1) {
                el.scrollTo({
                    top: target,
                    behavior: reduceMotion ? "auto" : "smooth",
                });
            }
        }
    };

    const handleScroll = () => {
        if (programmaticRef.current || rafRef.current !== null) return;
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            const el = scrollRef.current;
            if (!el) return;
            const nextIndex = Math.min(
                items.length - 1,
                Math.max(0, Math.round(el.scrollTop / ITEM_HEIGHT)),
            );
            const next = items[nextIndex];
            if (next && next.value !== value) onChange(next.value);
        });
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        let nextIndex: number | null = null;
        if (event.key === "ArrowDown") nextIndex = index + 1;
        else if (event.key === "ArrowUp") nextIndex = index - 1;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = items.length - 1;
        if (nextIndex === null) return;
        event.preventDefault();
        selectIndex(nextIndex);
    };

    return (
        <div className={className}>
            <div
                ref={scrollRef}
                role="listbox"
                aria-label={ariaLabel}
                tabIndex={0}
                onScroll={handleScroll}
                onKeyDown={handleKeyDown}
                className="scrollbar-hide snap-y snap-mandatory overflow-y-auto overscroll-contain outline-none"
                style={{
                    height: WHEEL_HEIGHT,
                    paddingTop: WHEEL_PADDING,
                    paddingBottom: WHEEL_PADDING,
                }}
            >
                {items.map((item, itemIndex) => {
                    const active = item.value === value;
                    return (
                        <div
                            key={item.value}
                            role="option"
                            aria-selected={active}
                            onClick={() => selectIndex(itemIndex)}
                            className={`flex h-10 snap-center cursor-pointer items-center justify-center whitespace-nowrap tabular-nums transition-colors ${
                                active
                                    ? "text-[15px] font-medium text-brand-charcoal"
                                    : "text-[14px] font-light text-brand-ink-soft/50"
                            }`}
                        >
                            {item.label}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

interface BirthdaySectionProps {
    initialDate: string | null;
    locked: boolean;
    lockedDisplay: string;
    saving: boolean;
    onSave: (date: string) => Promise<void> | void;
    onCancel: () => void;
}

export function BirthdaySection({
    initialDate,
    locked,
    lockedDisplay,
    saving,
    onSave,
    onCancel,
}: BirthdaySectionProps) {
    const toast = useToast();
    const reduceMotion = useReducedMotion();
    const parsed =
        initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)
            ? initialDate.split("-").map(Number)
            : null;
    const currentYear = new Date().getFullYear();
    const minYear = Math.min(START_YEAR, parsed?.[0] ?? START_YEAR);

    const [year, setYear] = useState(parsed?.[0] ?? 2000);
    const [month, setMonth] = useState(parsed?.[1] ?? 1);
    const [day, setDay] = useState(parsed?.[2] ?? 1);

    const maxDay = new Date(year, month, 0).getDate();
    const yearItems: WheelItem[] = Array.from(
        { length: currentYear - minYear + 1 },
        (_, index) => {
            const value = minYear + index;
            return { value, label: `${value}年` };
        },
    );
    const monthItems: WheelItem[] = Array.from({ length: 12 }, (_, index) => {
        const value = index + 1;
        return { value, label: `${value}月` };
    });
    const dayItems: WheelItem[] = Array.from({ length: maxDay }, (_, index) => {
        const value = index + 1;
        return { value, label: `${value}日` };
    });

    if (locked) {
        return (
            <div className="max-w-md space-y-3.5">
                <p className={ACCOUNT_FORM_HINT_CLASS}>生日设置后不可修改。</p>
                <div className="flex min-h-[140px] flex-col items-center justify-center gap-2 rounded-[20px] bg-brand-surface-warm/45 px-4 py-6 text-center">
                    <Lock className="h-4 w-4 text-brand-ink-soft/70" strokeWidth={1.6} />
                    <p className="text-[17px] font-medium tabular-nums tracking-[0.02em] text-brand-charcoal">
                        {lockedDisplay || "日期暂不可见"}
                    </p>
                    <p className="text-[12px] font-light text-brand-ink-soft">
                        已锁定，不可修改
                    </p>
                </div>
                <div className="flex items-center gap-2.5 pt-1">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={saving}
                        className={`${ACCOUNT_FORM_SECONDARY_BUTTON_CLASS} w-full border border-brand-charcoal/15`}
                      >
                        返回
                      </button>
                </div>
            </div>
        );
    }

    const handleSave = async () => {
        const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        if (dateStr > localDateStr(new Date())) {
            toast.warning("生日不能晚于今天");
            return;
        }
        await onSave(dateStr);
    };

    const handleYearChange = (nextYear: number) => {
        setYear(nextYear);
        const nextMaxDay = new Date(nextYear, month, 0).getDate();
        if (day > nextMaxDay) setDay(nextMaxDay);
    };

    const handleMonthChange = (nextMonth: number) => {
        setMonth(nextMonth);
        const nextMaxDay = new Date(year, nextMonth, 0).getDate();
        if (day > nextMaxDay) setDay(nextMaxDay);
    };

    return (
        <div className="max-w-md space-y-3.5">
            <p className={ACCOUNT_FORM_HINT_CLASS}>
                生日仅可设置一次，设置后不可修改，请谨慎选择。
            </p>

            <div className="overflow-hidden rounded-[20px] bg-brand-surface-warm/45 px-1 py-1">
                <div className="relative h-[200px]">
                    <div
                        aria-hidden
                        className="pointer-events-none absolute inset-x-2 top-1/2 z-0 h-10 -translate-y-1/2 rounded-[14px] bg-white/75 shadow-[0_1px_3px_rgba(23,62,85,0.05)]"
                    />
                    <div
                        className="relative z-10 flex h-full"
                        style={{
                            maskImage: WHEEL_MASK,
                            WebkitMaskImage: WHEEL_MASK,
                        }}
                    >
                        <WheelColumn
                            items={yearItems}
                            value={year}
                            onChange={handleYearChange}
                            ariaLabel="出生年份"
                            reduceMotion={reduceMotion}
                            className="flex-[1.25]"
                        />
                        <WheelColumn
                            items={monthItems}
                            value={month}
                            onChange={handleMonthChange}
                            ariaLabel="出生月份"
                            reduceMotion={reduceMotion}
                            className="flex-1"
                        />
                        <WheelColumn
                            items={dayItems}
                            value={day}
                            onChange={setDay}
                            ariaLabel="出生日期"
                            reduceMotion={reduceMotion}
                            className="flex-1"
                        />
                    </div>
                </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
                <button
                    type="button"
                    onClick={onCancel}
                    disabled={saving}
                    className={ACCOUNT_FORM_SECONDARY_BUTTON_CLASS}
                >
                    取消
                </button>
                <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                    className={ACCOUNT_FORM_PRIMARY_BUTTON_CLASS}
                >
                    {saving && <Loader2 className="size-4 animate-spin" />}
                    {saving ? "保存中..." : "保存"}
                </button>
            </div>
        </div>
    );
}
