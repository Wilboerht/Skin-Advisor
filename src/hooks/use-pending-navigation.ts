"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useNavPush } from "@/hooks/use-nav-push";

/**
 * 带 pending 标识的路由跳转：
 * - 复用 useNavPush 的预取 + startTransition；
 * - 记录本次点击的 action key（pendingKey），只让被点击的按钮展示 loading；
 * - 导航完成（isPending 回落）时自动清理；ref 锁防止同帧双击重复 push。
 */
export function usePendingNavigation(prefetchRoutes: string[] = []) {
    const { push, isPending } = useNavPush(prefetchRoutes);
    const [pendingKey, setPendingKey] = useState<string | null>(null);
    const lockRef = useRef(false);

    useEffect(() => {
        if (!isPending) {
            setPendingKey(null);
            lockRef.current = false;
        }
    }, [isPending]);

    const navigate = useCallback(
        (key: string, href: string) => {
            if (isPending || lockRef.current) return;
            lockRef.current = true;
            setPendingKey(key);
            push(href);
            // 兜底：极端情况下 transition 未启动/未回落，5s 后释放锁避免按钮永久不可点
            window.setTimeout(() => {
                lockRef.current = false;
            }, 5000);
        },
        [isPending, push],
    );

    const isPendingKey = useCallback(
        (key: string) => isPending && pendingKey === key,
        [isPending, pendingKey],
    );

    return { navigate, isPending, pendingKey, isPendingKey };
}
