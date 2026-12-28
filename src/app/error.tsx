'use client';

import { useEffect, useRef, useState } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { isChunkLoadError, reloadOnceForChunkError } from '@/lib/chunk-reload';
import { Spinner } from '@/components/ui/Spinner';

export default function ErrorBoundary({
    error,
    retry,
}: {
    error: unknown;
    retry: () => void;
}) {
    const chunkLoadFailed = isChunkLoadError(error);
    const [retrying, setRetrying] = useState(false);
    const retryTimerRef = useRef<number | null>(null);

    useEffect(() => {
        console.error('App error:', error);
        // 发布新版本后旧页面引用的 chunk 已被删除：自动整页刷新一次拉取新构建
        if (chunkLoadFailed) {
            reloadOnceForChunkError();
        }
    }, [error, chunkLoadFailed]);

    useEffect(() => () => {
        if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    }, []);

    const handleRetry = () => {
        if (retrying) return;
        if (chunkLoadFailed) {
            window.location.reload();
            return;
        }
        setRetrying(true);
        retry();
        // 兜底：重试未触发重渲染时恢复按钮，避免永久转圈
        retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            setRetrying(false);
        }, 10000);
    };

    return (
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
                    onClick={handleRetry}
                    disabled={retrying}
                    aria-busy={retrying || undefined}
                    className="mt-7 inline-flex h-11 min-w-[148px] cursor-pointer items-center justify-center gap-1.5 rounded-full bg-brand-selected px-8 text-[13.5px] font-normal tracking-[0.04em] text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2 motion-reduce:transition-none disabled:cursor-wait disabled:opacity-70"
                >
                    {retrying && <Spinner size="sm" />}
                    {chunkLoadFailed ? '刷新页面' : retrying ? '重试中...' : '重试'}
                </button>
            </div>
        </div>
    );
}
