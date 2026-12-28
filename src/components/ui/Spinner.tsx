"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const SPINNER_SIZE_CLASS = {
    xs: "h-3 w-3",
    sm: "h-3.5 w-3.5",
    md: "h-4 w-4",
    lg: "h-5 w-5",
    xl: "h-8 w-8",
} as const;

export type SpinnerSize = keyof typeof SPINNER_SIZE_CLASS;

/**
 * 全站统一转圈图标（基于 Loader2）。
 * 纯装饰场景不传 label（aria-hidden）；需要被读屏朗读时传 label。
 */
export function Spinner({
    size = "md",
    className,
    label,
    strokeWidth = 2,
}: {
    size?: SpinnerSize;
    className?: string;
    /** 提供时作为独立 status 节点朗读；否则视为纯装饰 */
    label?: string;
    strokeWidth?: number;
}) {
    return (
        <Loader2
            role={label ? "status" : undefined}
            aria-label={label}
            aria-hidden={label ? undefined : true}
            className={cn(
                "shrink-0 animate-spin motion-reduce:animate-none",
                SPINNER_SIZE_CLASS[size],
                className,
            )}
            strokeWidth={strokeWidth}
        />
    );
}

/** 区块级加载态：居中转圈 + 文案（替代零散的 Loader2 + p 手写组合） */
export function AreaLoading({
    label = "加载中...",
    className,
    size = "lg",
}: {
    label?: string;
    className?: string;
    size?: SpinnerSize;
}) {
    return (
        <div
            role="status"
            aria-live="polite"
            className={cn(
                "flex flex-col items-center justify-center gap-2.5 px-4 py-6 text-center",
                className,
            )}
        >
            <Spinner size={size} className="text-brand-bronze-dark/70" />
            <p className="text-[13px] font-light tracking-[0.04em] text-brand-ink-soft">{label}</p>
        </div>
    );
}

/**
 * 延迟显示：快操作（命中缓存/分包已预取）不闪烁；
 * 超过 delayMs 才渲染加载浮层。
 */
function useDelayedVisible(delayMs: number): boolean {
    const [visible, setVisible] = useState(delayMs <= 0);
    useEffect(() => {
        if (delayMs <= 0) return;
        const timer = setTimeout(() => setVisible(true), delayMs);
        return () => clearTimeout(timer);
    }, [delayMs]);
    return visible;
}

interface OverlayProps {
    label?: string;
    className?: string;
    zIndexClassName?: string;
    delayMs?: number;
    children?: ReactNode;
}

function DelayedLoadingOverlay({
    label = "加载中...",
    className,
    zIndexClassName,
    delayMs = 140,
}: OverlayProps) {
    const visible = useDelayedVisible(delayMs);
    if (!visible) return null;
    return (
        <div
            role="status"
            aria-live="polite"
            className={cn(
                "fixed inset-0 flex flex-col items-center justify-center gap-3 bg-brand-canvas/80 px-6 text-center backdrop-blur-[2px]",
                zIndexClassName,
                className,
            )}
        >
            <Spinner size="xl" className="text-brand-bronze-dark/75" strokeWidth={1.8} />
            <p className="text-[13px] font-light tracking-[0.04em] text-brand-ink-soft">{label}</p>
        </div>
    );
}

/**
 * 弹窗/抽屉分包加载浮层：配合 next/dynamic 的 loading 使用。
 * 默认使用模态层级；嵌套在已打开模态内的抽屉请传 z-[var(--z-modal-nested)]。
 */
export function ModalLoadingOverlay({
    label = "加载中...",
    className,
    zIndexClassName = "z-[var(--z-modal)]",
    delayMs = 140,
}: OverlayProps) {
    return (
        <DelayedLoadingOverlay
            label={label}
            className={className}
            zIndexClassName={zIndexClassName}
            delayMs={delayMs}
        />
    );
}

/** 路由跳转（startTransition 期间）的轻量全屏加载反馈 */
export function RoutePendingOverlay({
    label = "正在跳转...",
    className,
    delayMs = 120,
}: OverlayProps) {
    return (
        <DelayedLoadingOverlay
            label={label}
            className={className}
            zIndexClassName="z-[var(--z-loading)]"
            delayMs={delayMs}
        />
    );
}
