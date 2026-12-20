"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { Input } from "@/components/ui/Input";
import {
    ACCOUNT_FORM_HINT_CLASS,
    ACCOUNT_FORM_INPUT_CLASS,
    ACCOUNT_FORM_PRIMARY_BUTTON_CLASS,
    ACCOUNT_FORM_SECONDARY_BUTTON_CLASS,
} from "@/components/website/account-styles";

interface NicknameSectionProps {
    currentNickname: string;
    saving: boolean;
    onSave: (nickname: string) => Promise<void> | void;
    onCancel: () => void;
}

export function NicknameSection({
    currentNickname,
    saving,
    onSave,
    onCancel,
}: NicknameSectionProps) {
    const toast = useToast();
    const [draft, setDraft] = useState(currentNickname);
    const trimmed = draft.trim();
    const unchanged = trimmed === currentNickname.trim();

    const handleSave = async () => {
        if (!trimmed) {
            toast.warning("昵称不能为空");
            return;
        }
        if (unchanged) return;
        await onSave(trimmed);
    };

    return (
        <div className="max-w-md space-y-3.5">
            <p className={ACCOUNT_FORM_HINT_CLASS}>
                昵称支持 1–20 个字符，保存后将在全站同步展示。
            </p>

            <div>
                <div className="mb-1.5 flex items-center justify-between">
                    <label
                        htmlFor="acct-nickname"
                        className="block text-[12px] font-light tracking-[0.02em] text-brand-ink-soft"
                    >
                        昵称<span className="ml-0.5 text-destructive">*</span>
                    </label>
                    <span className="text-[11.5px] font-light tabular-nums text-brand-ink-soft/70">
                        {draft.length}/20
                    </span>
                </div>
                <Input
                    id="acct-nickname"
                    type="text"
                    value={draft}
                    maxLength={20}
                    autoComplete="nickname"
                    aria-label="昵称"
                    disabled={saving}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") {
                            event.preventDefault();
                            void handleSave();
                        }
                        if (event.key === "Escape") {
                            event.stopPropagation();
                            onCancel();
                        }
                    }}
                    placeholder="请输入昵称"
                    className={ACCOUNT_FORM_INPUT_CLASS}
                />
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
                    disabled={saving || !trimmed || unchanged}
                    className={ACCOUNT_FORM_PRIMARY_BUTTON_CLASS}
                >
                    {saving && <Loader2 className="size-4 animate-spin" />}
                    {saving ? "保存中..." : "保存"}
                </button>
            </div>
        </div>
    );
}
