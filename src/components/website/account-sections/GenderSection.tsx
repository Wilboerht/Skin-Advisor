"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import {
    ACCOUNT_FORM_HINT_CLASS,
    ACCOUNT_FORM_PRIMARY_BUTTON_CLASS,
    ACCOUNT_FORM_SECONDARY_BUTTON_CLASS,
} from "@/components/website/account-styles";
import { cn } from "@/lib/utils";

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

            <div role="radiogroup" aria-label="性别" className="space-y-2.5">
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
                            className={cn(
                                "flex min-h-[60px] w-full cursor-pointer items-center justify-between rounded-[18px] px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50",
                                active
                                    ? "bg-brand-selected text-brand-charcoal"
                                    : "bg-brand-surface-warm/60 text-brand-charcoal-light hover:bg-brand-surface-warm/85",
                            )}
                        >
                            <span
                                className={cn(
                                    "text-[14.5px] tracking-[0.01em]",
                                    active ? "font-medium" : "font-normal",
                                )}
                            >
                                {option.label}
                            </span>
                            <span
                                className={cn(
                                    "flex size-[22px] shrink-0 items-center justify-center rounded-full border transition-colors",
                                    active
                                        ? "border-transparent bg-brand-bronze-light text-white"
                                        : "border-control bg-transparent text-transparent",
                                )}
                            >
                                <Check className="size-3.5" strokeWidth={2.2} />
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
