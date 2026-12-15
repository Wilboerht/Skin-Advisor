'use client';

import { useEffect } from 'react';
import { isChunkLoadError, reloadOnceForChunkError } from '@/lib/chunk-reload';

export default function ErrorBoundary({
    error,
    retry,
}: {
    error: unknown;
    retry: () => void;
}) {
    const chunkLoadFailed = isChunkLoadError(error);

    useEffect(() => {
        console.error('App error:', error);
        // 发布新版本后旧页面引用的 chunk 已被删除：自动整页刷新一次拉取新构建
        if (chunkLoadFailed) {
            reloadOnceForChunkError();
        }
    }, [error, chunkLoadFailed]);

    return (
        <div role="alert" className="min-h-dvh flex flex-col items-center justify-center bg-background px-4">
            <h2 className="text-xl font-semibold text-foreground mb-4">
                {chunkLoadFailed ? '页面已更新' : '页面出现了问题'}
            </h2>
            <p className="text-muted-foreground mb-6">
                {chunkLoadFailed ? '正在为您加载最新版本，如未自动刷新请点击下方按钮。' : '遇到了点小问题，点击下方按钮重试。'}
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
                className="px-6 py-2 bg-brand-charcoal-light text-white rounded-full cursor-pointer hover:bg-brand-primary-dark active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/40 focus-visible:ring-offset-2 transition-[background-color,transform] duration-150 motion-reduce:transition-none"
            >
                {chunkLoadFailed ? '刷新页面' : '重试'}
            </button>
        </div>
    );
}
