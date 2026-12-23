'use client';

import { useEffect } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
// global-error 会替换 Root Layout，不会自动加载根布局的全局样式
import "./globals.css";
import { isChunkLoadError, reloadOnceForChunkError } from "@/lib/chunk-reload";

export default function GlobalError({
    error,
    retry,
}: {
    error: unknown;
    retry: () => void;
}) {
    const chunkLoadFailed = isChunkLoadError(error);

    useEffect(() => {
        console.error("Global error:", error);
        // 发布新版本后旧页面引用的 chunk 已被删除：自动整页刷新一次拉取新构建
        if (chunkLoadFailed) {
            reloadOnceForChunkError();
        }
    }, [error, chunkLoadFailed]);

    return (
        <html lang="zh-CN">
            <head>
                <meta charSet="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
                <meta name="robots" content="noindex, nofollow" />
                <meta name="theme-color" content="#F4F1E7" />
                <title>加载遇到问题 — NIHPLOD</title>
                <link rel="icon" href="/favicon.ico" sizes="any" />
            </head>
            <body className="min-h-dvh bg-brand-canvas font-sans text-brand-charcoal antialiased">
                <div
                    role="alert"
                    className="flex min-h-dvh flex-col items-center justify-center bg-brand-canvas px-6 py-10 text-center"
                >
                    <div className="flex w-full max-w-[320px] flex-col items-center">
                        {chunkLoadFailed ? (
                            <RefreshCw className="h-8 w-8 text-brand-ink-soft/70" strokeWidth={1.3} aria-hidden="true" />
                        ) : (
                            <TriangleAlert className="h-8 w-8 text-brand-ink-soft/70" strokeWidth={1.3} aria-hidden="true" />
                        )}
                        <h2 className="mt-5 font-sans text-[18px] font-normal leading-[1.5] tracking-[0.04em] text-brand-charcoal">
                            {chunkLoadFailed ? '页面已更新' : '页面出现了问题'}
                        </h2>
                        <p className="mt-2 text-[12.5px] font-light leading-[1.7] tracking-[0.03em] text-brand-ink-soft">
                            {chunkLoadFailed ? '正在为您加载最新版本' : '请稍后重试'}
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                if (chunkLoadFailed) {
                                    window.location.reload();
                                } else {
                                    retry();
                                }
                            }}
                            className="mt-7 inline-flex h-11 min-w-[148px] cursor-pointer items-center justify-center rounded-full bg-brand-selected px-8 text-[13.5px] font-normal tracking-[0.04em] text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2 motion-reduce:transition-none"
                        >
                            {chunkLoadFailed ? '刷新页面' : '重试'}
                        </button>
                    </div>
                </div>
            </body>
        </html>
    );
}
