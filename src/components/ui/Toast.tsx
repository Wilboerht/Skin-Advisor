"use client";

import * as React from "react";
import { CheckCircle, AlertCircle, Info, AlertTriangle } from "lucide-react";
import { LazyMotion, domAnimation, m, AnimatePresence } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

export type ToastType = "success" | "error" | "info" | "warning";

export interface Toast {
    id: string;
    message: string;
    type: ToastType;
    duration?: number;
}

interface ToastActions {
    toast: {
        success: (message: string, duration?: number) => void;
        error: (message: string, duration?: number) => void;
        info: (message: string, duration?: number) => void;
        warning: (message: string, duration?: number) => void;
    };
    removeToast: (id: string) => void;
    pauseToast: (id: string) => void;
    resumeToast: (id: string) => void;
}

// 拆成两个 Context：toast 函数消费者不随 toast 列表变化重渲染
const ToastActionsContext = React.createContext<ToastActions | undefined>(
    undefined,
);
const ToastListContext = React.createContext<Toast[]>([]);

export function ToastProvider({ children }: { children: React.ReactNode }) {
    const [toasts, setToasts] = React.useState<Toast[]>([]);
    // 按 toastId 绑定定时器，避免按 Set 顺序误清其他 toast 的 timer
    const timeoutRefs = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(
        new Map(),
    );
    const remainingRef = React.useRef<Map<string, number>>(new Map());
    const startedAtRef = React.useRef<Map<string, number>>(new Map());

    React.useEffect(() => {
        const timers = timeoutRefs.current;
        const remaining = remainingRef.current;
        const startedAt = startedAtRef.current;
        return () => {
            timers.forEach(clearTimeout);
            timers.clear();
            remaining.clear();
            startedAt.clear();
        };
    }, []);

    // toast 被移除（手动/自动/超上限）后清理对应 timer
    React.useEffect(() => {
        const alive = new Set(toasts.map((t) => t.id));
        for (const [id, timer] of timeoutRefs.current) {
            if (!alive.has(id)) {
                clearTimeout(timer);
                timeoutRefs.current.delete(id);
                remainingRef.current.delete(id);
                startedAtRef.current.delete(id);
            }
        }
    }, [toasts]);

    const toastIdCounter = React.useRef(0);
    const MAX_TOASTS = 4;

    const removeToast = React.useCallback((id: string) => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
    }, []);

    const scheduleDismiss = React.useCallback((id: string, delay: number) => {
        const existing = timeoutRefs.current.get(id);
        if (existing) clearTimeout(existing);
        startedAtRef.current.set(id, Date.now());
        const timer = setTimeout(() => {
            timeoutRefs.current.delete(id);
            remainingRef.current.delete(id);
            startedAtRef.current.delete(id);
            removeToast(id);
        }, delay);
        timeoutRefs.current.set(id, timer);
    }, [removeToast]);

    // 悬停/聚焦时暂停自动消失计时，离开后按剩余时长继续（WCAG 2.2.1）
    const pauseToast = React.useCallback((id: string) => {
        const timer = timeoutRefs.current.get(id);
        if (!timer) return;
        clearTimeout(timer);
        timeoutRefs.current.delete(id);
        const startedAt = startedAtRef.current.get(id) ?? Date.now();
        const remaining = remainingRef.current.get(id) ?? 0;
        remainingRef.current.set(id, Math.max(0, remaining - (Date.now() - startedAt)));
        startedAtRef.current.delete(id);
    }, []);

    const resumeToast = React.useCallback((id: string) => {
        if (timeoutRefs.current.has(id)) return;
        const delay = remainingRef.current.get(id);
        if (delay === undefined) return;
        scheduleDismiss(id, delay);
    }, [scheduleDismiss]);

    const addToast = React.useCallback(
        (message: string, type: ToastType, duration?: number) => {
            // 错误类 toast 默认展示更久，给用户留足阅读时间
            const effectiveDuration =
                duration ?? (type === "error" ? 5000 : 3000);
            const id = `${++toastIdCounter.current}-${Date.now()}`;
            setToasts((prev) => {
                const next = [
                    ...prev,
                    { id, message, type, duration: effectiveDuration },
                ];
                // 超过上限时移除最早的 toast
                return next.length > MAX_TOASTS
                    ? next.slice(next.length - MAX_TOASTS)
                    : next;
            });

            if (effectiveDuration > 0) {
                remainingRef.current.set(id, effectiveDuration);
                scheduleDismiss(id, effectiveDuration);
            }
        },
        [scheduleDismiss],
    );

    const toast = React.useMemo(
        () => ({
            success: (message: string, duration?: number) =>
                addToast(message, "success", duration),
            error: (message: string, duration?: number) =>
                addToast(message, "error", duration),
            info: (message: string, duration?: number) =>
                addToast(message, "info", duration),
            warning: (message: string, duration?: number) =>
                addToast(message, "warning", duration),
        }),
        [addToast],
    );

    const actions = React.useMemo(
        () => ({ toast, removeToast, pauseToast, resumeToast }),
        [toast, removeToast, pauseToast, resumeToast],
    );

    return (
        <ToastActionsContext.Provider value={actions}>
            <ToastListContext.Provider value={toasts}>
                {children}
                <ToastContainer />
            </ToastListContext.Provider>
        </ToastActionsContext.Provider>
    );
}

function ToastContainer() {
    const toasts = React.useContext(ToastListContext);
    const actions = React.useContext(ToastActionsContext);
    const removeToast = actions?.removeToast ?? (() => {});
    const pauseToast = actions?.pauseToast ?? (() => {});
    const resumeToast = actions?.resumeToast ?? (() => {});
    const reducedMotion = usePrefersReducedMotion();

    const iconColor = {
        success: "text-brand-success",
        error: "text-brand-danger-strong",
        warning: "text-brand-bronze-dark",
        info: "text-brand-azure",
    };
    const IconComponent = {
        success: CheckCircle,
        error: AlertCircle,
        warning: AlertTriangle,
        info: Info,
    };

    return (
        <div
            aria-live="polite"
            data-toast-viewport
            onMouseEnter={() => toasts.forEach((t) => pauseToast(t.id))}
            onMouseLeave={() => toasts.forEach((t) => resumeToast(t.id))}
            onFocus={() => toasts.forEach((t) => pauseToast(t.id))}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    toasts.forEach((t) => resumeToast(t.id));
                }
            }}
            className="fixed right-0 left-0 bottom-[calc(1rem+env(safe-area-inset-bottom,16px))] md:right-6 md:left-auto md:top-6 md:bottom-auto z-[var(--z-toast)] flex flex-col items-center md:items-end gap-2 px-4 md:px-0"
        >
            <LazyMotion features={domAnimation}>
                <AnimatePresence>
                    {toasts.map((t) => {
                        const Icon = IconComponent[t.type];
                        return (
                            <m.div
                                key={t.id}
                                initial={
                                    reducedMotion
                                        ? false
                                        : { opacity: 0, y: 8, x: 0 }
                                }
                                animate={
                                    reducedMotion
                                        ? {}
                                        : { opacity: 1, y: 0, x: 0 }
                                }
                                exit={
                                    reducedMotion
                                        ? {}
                                        : {
                                              opacity: 0,
                                              y: 8,
                                              transition: { duration: 0.15 },
                                          }
                                }
                                role={t.type === "error" ? "alert" : "button"}
                                tabIndex={0}
                                aria-label={`${t.message}（点击关闭）`}
                                onClick={() => removeToast(t.id)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                        event.preventDefault();
                                        removeToast(t.id);
                                    }
                                }}
                                className="flex w-full cursor-pointer select-none items-center gap-2.5 rounded-xl border border-border/80 bg-card px-4 py-3 text-sm leading-snug text-foreground shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:w-auto"
                            >
                                <Icon
                                    className={`h-4 w-4 shrink-0 ${iconColor[t.type]}`}
                                    strokeWidth={2}
                                />
                                <span className="font-normal tracking-wide">
                                    {t.message}
                                </span>
                            </m.div>
                        );
                    })}
                </AnimatePresence>
            </LazyMotion>
        </div>
    );
}

export function useToast() {
    const context = React.useContext(ToastActionsContext);
    if (context === undefined) {
        throw new Error("useToast must be used within a ToastProvider");
    }
    return context.toast;
}
