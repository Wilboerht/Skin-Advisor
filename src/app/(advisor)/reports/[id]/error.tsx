"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, RefreshCcw } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";

export default function ReportError({
    error,
    retry,
}: {
    error: Error & { digest?: string };
    retry: () => void;
}) {
    const [retrying, setRetrying] = useState(false);
    const retryTimerRef = useRef<number | null>(null);

    useEffect(() => {
        console.error("Report page error:", error);
    }, [error]);

    useEffect(() => () => {
        if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    }, []);

    const handleRetry = () => {
        if (retrying) return;
        setRetrying(true);
        retry();
        retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            setRetrying(false);
        }, 10000);
    };

    return (
        <div className="result-system-font-scope flex min-h-screen items-center justify-center bg-brand-canvas px-4">
            <div className="w-full max-w-md rounded-2xl border border-brand-charcoal/[0.08] bg-card p-8 text-center shadow-sm">
                <AlertCircle className="mx-auto h-12 w-12 text-brand-danger" strokeWidth={1.5} />
                <h2 className="mt-4 text-lg font-medium text-foreground">报告加载失败</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    服务器暂时无法读取这份报告，请稍后重试。
                </p>
                {error.digest && (
                    <p className="mt-2 font-mono text-[11px] text-muted-foreground">Error ID: {error.digest}</p>
                )}
                <div className="mt-6 flex justify-center gap-3">
                    <button
                        type="button"
                        onClick={handleRetry}
                        disabled={retrying}
                        aria-busy={retrying || undefined}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-brand-charcoal px-5 text-[13px] text-white disabled:cursor-wait disabled:opacity-70"
                    >
                        {retrying ? <Spinner size="sm" /> : <RefreshCcw className="h-4 w-4" />}
                        {retrying ? "重试中..." : "重试"}
                    </button>
                    <Link
                        href="/"
                        className="inline-flex h-10 items-center justify-center rounded-full border border-border px-5 text-[13px] text-foreground/75"
                    >
                        返回首页
                    </Link>
                </div>
            </div>
        </div>
    );
}
