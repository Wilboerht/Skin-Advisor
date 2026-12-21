"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import {
    ACCOUNT_FORM_HINT_CLASS,
    ACCOUNT_FORM_PRIMARY_BUTTON_CLASS,
    ACCOUNT_FORM_SECONDARY_BUTTON_CLASS,
} from "@/components/website/account-styles";

type GenderValue = "male" | "female" | null;

interface GenderSectionProps {
    value: GenderValue;
    saving: boolean;
    onSave: (value: GenderValue) => Promise<void> | void;
    onCancel: () => void;
}

const GENDER_OPTIONS: ReadonlyArray<{ value: GenderValue; label: string }> = [
    { value: "male", label: "男" },
    { value: "female", label: "女" },
    { value: null, label: "保密" },
];

export function GenderSection({
    value,
    saving,
    onSave,
    onCancel,
}: GenderSectionProps) {
    const [selected, setSelected] = useState<GenderValue>(value);
    const unchanged = selected === value;

    return (
        <div className="max-w-md space-y-3.5">
            <p className={ACCOUNT_FORM_HINT_CLASS}>
                用于会员服务与个性化推荐，可随时修改。
            </p>

            <div role="radiogroup" aria-label="性别" className="space-y-2">
                {GENDER_OPTIONS.map((option) => {
                    const active = selected === option.value;
                    return (
                        <button
                            key={option.label}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            disabled={saving}
                            onClick={() => setSelected(option.value)}
                            className={`flex h-12 w-full items-center justify-between rounded-full px-4 text-left transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer ${
                                active
                                    ? "bg-brand-surface-warm text-brand-charcoal shadow-[0_1px_2px_rgba(23,62,85,0.08)] ring-1 ring-brand-charcoal/10"
                                    : "bg-brand-surface-warm/40 text-brand-ink-soft hover:bg-brand-surface-warm/70 hover:text-brand-charcoal"
                            }`}
                        >
                            <span
                                className={`text-[14px] tracking-[0.01em] ${
                                    active ? "font-medium" : "font-normal"
                                }`}
                            >
                                {option.label}
                            </span>
                            <span
                                className={`flex h-5 w-5 items-center justify-center rounded-full transition-colors ${
                                    active
                                        ? "bg-brand-charcoal text-white"
                                        : "bg-white/55 text-transparent"
                                }`}
                            >
                                <Check className="h-3 w-3" strokeWidth={2.4} />
                            </span>
                        </button>
                    );
                })}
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
                    onClick={() => void onSave(selected)}
                    disabled={saving || unchanged}
                    className={ACCOUNT_FORM_PRIMARY_BUTTON_CLASS}
                >
                    {saving && <Loader2 className="size-4 animate-spin" />}
                    {saving ? "保存中..." : "保存"}
                </button>
            </div>
        </div>
    );
}
