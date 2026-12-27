"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, KeyRound, Lock, LogIn } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { parseAdminErrorResponse } from "@/lib/admin-error";
import { FOOTER_TEXT_CLASS } from "@/components/website/footer-styles";

function ssoErrorMessage(code: string | null) {
    switch (code) {
        case "sso_forbidden":
            return "当前账号没有测肤子站访问权限，请联系主站管理员开通「测肤子站访问」。";
        case "sso_expired":
            return "主站登录已过期，请重新登录。";
        case "sso_totp_required":
            return "后台已启用二次验证强制策略，请先在 NIHPLOD 主站开启 TOTP 后再登录。";
        case "sso_denied":
            return "主站授权已取消或未通过，请重新登录。";
        case "sso_state":
            return "登录状态校验失败，请重新发起登录。";
        case "sso_unreachable":
            return "主站认证服务暂时不可用，请稍后重试。";
        case "sso_conflict":
            return "账号身份已绑定其他主站管理员，请联系主站管理员。";
        case "sso_disabled":
            return "管理员 SSO 尚未启用，请联系主站运维。";
        case "sso_not_configured":
            return "管理员 SSO 配置不完整，请联系主站运维检查环境变量。";
        case "sso_rate_limited":
            return "登录过于频繁，请稍后再试。";
        case "sso_failed":
            return "主站管理员认证失败，请重新登录。";
        default:
            return "";
    }
}

function AdminLoginForm({
    localLoginEnabled,
    breakGlassEnabled,
}: {
    localLoginEnabled: boolean;
    breakGlassEnabled: boolean;
}) {
    const searchParams = useSearchParams();
    const rawRedirect = searchParams.get("redirect") || "/admin";
    const redirectTo =
        rawRedirect.startsWith("/admin") &&
        !rawRedirect.startsWith("/admin/login") &&
        !rawRedirect.startsWith("/admin/emergency-login")
            ? rawRedirect
            : "/admin";
    const error = ssoErrorMessage(searchParams.get("error"));

    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [localLoading, setLocalLoading] = useState(false);
    const [localError, setLocalError] = useState("");

    const handleLocalLogin = async (event: React.FormEvent) => {
        event.preventDefault();
        if (localLoading) return;
        if (!username.trim() || !password) {
            setLocalError("请输入账号和密码");
            return;
        }
        setLocalLoading(true);
        setLocalError("");
        try {
            const res = await fetch("/api/admin/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username: username.trim(), password }),
            });
            if (!res.ok) {
                setLocalError(await parseAdminErrorResponse(res, "登录失败"));
                return;
            }
            // 整页跳转，确保服务端读取新设置的 HttpOnly Cookie
            window.location.href = redirectTo;
        } catch {
            setLocalError("网络异常，请稍后重试");
        } finally {
            setLocalLoading(false);
        }
    };

    return (
        <div className="flex min-h-dvh flex-col bg-card">
            <main className="flex flex-1 items-center justify-center px-4 py-8">
                <div className="flex w-full max-w-sm flex-col gap-6">
                    <div className="flex flex-col items-center gap-3 text-center">
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-border/80 bg-brand-charcoal/[0.04]">
                            <Lock className="h-5 w-5 text-muted-foreground" />
                        </div>
                        <div className="flex flex-col items-center gap-2">
                            <Image
                                src="/NIHPLOD-logo.svg"
                                alt="NIHPLOD"
                                width={120}
                                height={30}
                                className="h-6 w-auto"
                                priority
                            />
                            <h1 className="text-xl font-semibold tracking-tight text-foreground">
                                管理后台
                            </h1>
                            <p className="text-sm text-muted-foreground">
                                使用主站管理员账号登录
                            </p>
                        </div>
                    </div>

                    {error && (
                        <div
                            role="alert"
                            className="flex items-start gap-2 rounded-lg border border-brand-danger/30 bg-brand-danger/10 px-4 py-3 text-sm text-brand-danger-strong"
                        >
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    <div className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-6">
                        <Button
                            className="w-full"
                            leftIcon={<LogIn className="h-4 w-4" />}
                            onClick={() => {
                                const params = new URLSearchParams();
                                if (redirectTo !== "/admin")
                                    params.set("return_to", redirectTo);
                                const query = params.toString();
                                // 必须整页跳转：SSO start 会设置 HttpOnly Cookie
                                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                                window.location.href =
                                    "/api/admin/auth/sso/start" +
                                    (query ? `?${query}` : "");
                            }}
                        >
                            使用 NIHPLOD 管理员账号登录
                        </Button>
                        <p className="text-center text-xs leading-relaxed text-muted-foreground">
                            管理员账号、密码和二次验证统一由主站管理。
                        </p>
                    </div>

                    {localLoginEnabled && (
                        <form
                            onSubmit={handleLocalLogin}
                            className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-6"
                            noValidate
                        >
                            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                                <KeyRound className="h-4 w-4 text-muted-foreground" />
                                本地账号登录（过渡期）
                            </div>
                            <Input
                                label="管理员账号"
                                value={username}
                                onChange={(event) => setUsername(event.target.value)}
                                autoComplete="username"
                                required
                            />
                            <Input
                                label="密码"
                                type="password"
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                autoComplete="current-password"
                                required
                            />
                            {localError && (
                                <div
                                    role="alert"
                                    className="flex items-start gap-2 rounded-lg border border-brand-danger/30 bg-brand-danger/10 px-3 py-2 text-sm text-brand-danger-strong"
                                >
                                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                                    <span>{localError}</span>
                                </div>
                            )}
                            <Button type="submit" className="w-full" loading={localLoading} variant="outline">
                                本地登录
                            </Button>
                        </form>
                    )}

                    <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-muted-foreground">
                        <Link
                            href="/"
                            className="transition-colors hover:text-foreground"
                        >
                            返回官网
                        </Link>
                        {breakGlassEnabled && (
                            <Link
                                href="/admin/emergency-login"
                                className="transition-colors hover:text-foreground"
                            >
                                应急账号登录
                            </Link>
                        )}
                    </div>
                </div>
            </main>

            <footer className="flex flex-col items-center gap-1 px-6 pb-6">
                <p className={FOOTER_TEXT_CLASS}>
                    © {new Date().getFullYear()} NIHPLOD All Rights Reserved.
                </p>
            </footer>
        </div>
    );
}

export default function AdminLoginClient(props: {
    localLoginEnabled: boolean;
    breakGlassEnabled: boolean;
}) {
    return (
        <Suspense
            fallback={
                <div className="flex min-h-dvh items-center justify-center text-sm text-muted-foreground">
                    加载中...
                </div>
            }
        >
            <AdminLoginForm {...props} />
        </Suspense>
    );
}
