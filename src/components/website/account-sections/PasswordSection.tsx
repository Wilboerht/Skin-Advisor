"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { validatePasswordStrength } from "@/lib/password";
import { Loader2 } from "lucide-react";
import { useResendCountdown } from "@/hooks/use-resend-countdown";
import { Input } from "@/components/ui/Input";
import {
    ACCOUNT_FORM_CODE_BUTTON_CLASS,
    ACCOUNT_FORM_HINT_CLASS,
    ACCOUNT_FORM_INPUT_CLASS,
    ACCOUNT_FORM_LABEL_CLASS,
    ACCOUNT_FORM_PRIMARY_BUTTON_CLASS,
    ACCOUNT_FORM_SECONDARY_BUTTON_CLASS,
} from "@/components/website/account-styles";

interface PasswordSectionProps {
    hasPassword: boolean | null | undefined;
    onUpdated: () => void;
    onSessionExpired: () => void;
    onCancel: () => void;
}

type ApiResult =
    | { success?: boolean; error?: { code?: string; message?: string } }
    | null;

export function PasswordSection({
    hasPassword,
    onUpdated,
    onSessionExpired,
    onCancel,
}: PasswordSectionProps) {
    const toast = useToast();
    const [mode, setMode] = useState<"change" | "set">(
        hasPassword === false ? "set" : "change",
    );
    const [oldPassword, setOldPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [setCode, setSetCode] = useState("");
    const { countdown, start: startCountdown } = useResendCountdown();
    const [codeSending, setCodeSending] = useState(false);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setMode(hasPassword === false ? "set" : "change");
    }, [hasPassword]);

    const request = async (
        input: string,
        init: RequestInit,
    ): Promise<ApiResult> => {
        const res = await fetchWithCsrf(input, {
            ...init,
            headers: { "Content-Type": "application/json" },
        });
        if (res.status === 401) {
            onSessionExpired();
            return null;
        }
        const data = (await res.json().catch(() => null)) as ApiResult;
        if (!data) throw new Error("服务响应异常");
        return data;
    };

    const handleSendSetCode = async () => {
        if (countdown > 0 || saving || codeSending) return;
        setCodeSending(true);
        try {
            const data = await request("/api/user/password/set-code", {
                method: "POST",
                body: "{}",
            });
            if (!data) return;
            if (data.success) {
                startCountdown();
                toast.success("验证码已发送");
            } else {
                toast.error(data.error?.message || "验证码发送失败");
            }
        } catch {
            toast.error("网络异常，验证码发送失败，请稍后再试");
        } finally {
            setCodeSending(false);
        }
    };

    const handleSubmit = async () => {
        if (newPassword !== confirmPassword) {
            toast.warning("两次输入的密码不一致");
            return;
        }
        const strength = validatePasswordStrength(newPassword);
        if (!strength.valid) {
            toast.warning(strength.message || "密码强度不足");
            return;
        }
        setSaving(true);
        try {
            if (mode === "change") {
                const data = await request("/api/user/password", {
                    method: "PUT",
                    body: JSON.stringify({
                        oldPassword,
                        newPassword,
                        confirmPassword,
                    }),
                });
                if (!data) return;
                if (data.success) {
                    setOldPassword("");
                    setNewPassword("");
                    setConfirmPassword("");
                    onUpdated();
                } else if (data.error?.code === "PASSWORD_NOT_SET") {
                    setMode("set");
                } else {
                    toast.error(data.error?.message || "修改失败");
                }
            } else {
                if (!/^\d{6}$/.test(setCode)) {
                    toast.warning("请输入 6 位数字验证码");
                    return;
                }
                const data = await request("/api/user/password/set", {
                    method: "POST",
                    body: JSON.stringify({
                        code: setCode,
                        password: newPassword,
                        confirmPassword,
                    }),
                });
                if (!data) return;
                if (data.success) {
                    setSetCode("");
                    setNewPassword("");
                    setConfirmPassword("");
                    onUpdated();
                } else {
                    toast.error(data.error?.message || "设置失败");
                }
            }
        } catch {
            toast.error("网络异常，操作结果未知，请稍后重新登录确认");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="max-w-md space-y-3.5">
            <p className={ACCOUNT_FORM_HINT_CLASS}>
                {mode === "change"
                    ? "修改成功后需使用新密码重新登录，请妥善保管新密码。"
                    : "当前账号尚未设置密码，请通过手机验证码设置；设置后需重新登录。"}
            </p>

            {mode === "change" && (
                <div>
                    <label htmlFor="acct-old-password" className={ACCOUNT_FORM_LABEL_CLASS}>
                        旧密码<span className="ml-0.5 text-destructive">*</span>
                    </label>
                    <Input
                        id="acct-old-password"
                        type="password"
                        autoComplete="current-password"
                        value={oldPassword}
                        disabled={saving}
                        onChange={(event) => setOldPassword(event.target.value)}
                        className={ACCOUNT_FORM_INPUT_CLASS}
                    />
                </div>
            )}

            {mode === "set" && (
                <div className="flex items-end gap-2">
                    <div className="min-w-0 flex-1">
                        <label htmlFor="acct-set-code" className={ACCOUNT_FORM_LABEL_CLASS}>
                            短信验证码<span className="ml-0.5 text-destructive">*</span>
                        </label>
                        <Input
                            id="acct-set-code"
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={setCode}
                            disabled={saving}
                            onChange={(event) =>
                                setSetCode(event.target.value.replace(/\D/g, ""))
                            }
                            placeholder="6 位验证码"
                            className={ACCOUNT_FORM_INPUT_CLASS}
                        />
                    </div>
                    <button
                        type="button"
                        onClick={() => void handleSendSetCode()}
                        disabled={saving || codeSending || countdown > 0}
                        className={ACCOUNT_FORM_CODE_BUTTON_CLASS}
                    >
                        {codeSending ? (
                            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : countdown > 0
                            ? `${countdown}s 后重发`
                            : "发送验证码"}
                    </button>
                </div>
            )}

            <div>
                <label htmlFor="acct-new-password" className={ACCOUNT_FORM_LABEL_CLASS}>
                    {mode === "change" ? "新密码" : "密码"}
                    <span className="ml-0.5 text-destructive">*</span>
                </label>
                <Input
                    id="acct-new-password"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    disabled={saving}
                    onChange={(event) => setNewPassword(event.target.value)}
                    className={ACCOUNT_FORM_INPUT_CLASS}
                />
            </div>

            <div>
                <label htmlFor="acct-confirm-password" className={ACCOUNT_FORM_LABEL_CLASS}>
                    {mode === "change" ? "确认新密码" : "确认密码"}
                    <span className="ml-0.5 text-destructive">*</span>
                </label>
                <Input
                    id="acct-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    disabled={saving}
                    onChange={(event) => setConfirmPassword(event.target.value)}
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
                    onClick={() => void handleSubmit()}
                    disabled={saving}
                    className={ACCOUNT_FORM_PRIMARY_BUTTON_CLASS}
                >
                    {saving && <Loader2 className="size-4 animate-spin" />}
                    {saving ? "提交中..." : mode === "change" ? "修改密码" : "设置密码"}
                </button>
            </div>
        </div>
    );
}
