"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "./dialog";
import { useModalBackClose } from "@/hooks/use-modal-back-close";
import { useSwipeDownClose } from "@/hooks/use-swipe-down-close";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { BottomSheetSurface } from "./BottomSheetSurface";
import { MODAL_CLOSE_ICON_CLASS, MODAL_CLOSE_INSIDE_CLASS } from "./modal-styles";

type ResponsiveDialogSize = "sm" | "md" | "lg" | "xl" | "2xl" | "4xl";

const sizeClasses: Record<ResponsiveDialogSize, string> = {
    sm: "sm:max-w-sm",
    md: "sm:max-w-md",
    lg: "sm:max-w-lg",
    xl: "sm:max-w-xl",
    "2xl": "sm:max-w-2xl",
    "4xl": "sm:max-w-4xl",
};

interface ResponsiveDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title?: ReactNode;
    description?: ReactNode;
    children: ReactNode;
    footer?: ReactNode;
    /** 覆盖在弹窗内容之上的装饰层（礼物彩带等），不参与交互 */
    overlay?: ReactNode;
    size?: ResponsiveDialogSize;
    className?: string;
    bodyClassName?: string;
    headerClassName?: string;
    footerClassName?: string;
    showCloseButton?: boolean;
    dismissible?: boolean;
    /** 移动端底部升起（默认），桌面端居中 */
    mobileSheet?: boolean;
    /** 移动端底部抽屉表面填充色（与所在弹层背景保持一致）；不传沿用 var(--dialog) */
    mobileSurfaceFill?: string;
    /** 关闭按钮附加样式（如深色抽屉使用浅色图标） */
    closeButtonClassName?: string;
}

/**
 * 全站统一响应式弹窗：
 * - 移动端底部 Sheet，桌面端居中 Dialog（shadcn 原生结构）
 * - 统一处理焦点锁定、Esc、遮罩、浏览器返回键
 */
export function ResponsiveDialog({
    open,
    onOpenChange,
    title,
    description,
    children,
    footer,
    overlay,
    size = "lg",
    className,
    bodyClassName,
    headerClassName,
    footerClassName,
    showCloseButton = true,
    dismissible = true,
    mobileSheet = true,
    mobileSurfaceFill,
    closeButtonClassName,
}: ResponsiveDialogProps) {
    const openedAtRef = useRef(0);
    const isMobileBottomSheetViewport = useMediaQuery("(max-width: 639.98px)");
    const swipe = useSwipeDownClose({
        enabled: open && mobileSheet && isMobileBottomSheetViewport && dismissible,
        onClose: () => onOpenChange(false),
    });

    useEffect(() => {
        if (open) openedAtRef.current = Date.now();
    }, [open]);

    useModalBackClose(open, () => {
        if (dismissible) onOpenChange(false);
    });

    const handleOpenChange = (next: boolean) => {
        if (next) {
            onOpenChange(true);
            return;
        }
        if (!dismissible) return;
        onOpenChange(false);
    };

    const hasHeader = Boolean(title || description);

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent
                showCloseButton={showCloseButton && !hasHeader}
                onPointerDownOutside={(event) => {
                    // 仅对遮罩/外部点击做双击防穿透；Esc、关闭按钮保持即时可用
                    if (!dismissible || Date.now() - openedAtRef.current < 350) {
                        event.preventDefault();
                    }
                }}
                onEscapeKeyDown={(event) => {
                    if (!dismissible) event.preventDefault();
                }}
                className={cn(
                    "flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-h-[calc(100dvh-3rem)]",
                    mobileSheet &&
                        "max-sm:isolate max-sm:overflow-visible max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0",
                    sizeClasses[size],
                    className,
                )}
                style={
                    isMobileBottomSheetViewport && swipe.offset > 0
                        ? {
                              transform: `translateY(${swipe.offset}px)`,
                              transition: swipe.isDragging
                                  ? "none"
                                  : "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)",
                          }
                        : isMobileBottomSheetViewport
                          ? {
                                transition: swipe.isDragging
                                    ? "none"
                                    : "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)",
                            }
                          : undefined
                }
            >
                {mobileSheet && (
                    <BottomSheetSurface
                        className="sm:hidden"
                        fill={mobileSurfaceFill ?? "var(--dialog)"}
                    />
                )}
                {overlay && (
                    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
                        {overlay}
                    </div>
                )}

                {hasHeader ? (
                    <DialogHeader
                        {...swipe.handlers}
                        className={cn(
                            "shrink-0 gap-0 border-b border-border/70 px-6 py-2.5 text-left",
                            isMobileBottomSheetViewport && "touch-none select-none",
                            headerClassName,
                        )}
                    >
                        <div className="flex items-center justify-between gap-3">
                            <DialogTitle className="min-w-0 flex-1 leading-9">
                                {title}
                            </DialogTitle>
                            {showCloseButton && (
                                <DialogClose asChild>
                                    <button
                                        type="button"
                                        aria-label="关闭"
                                        className={cn(
                                            "-mr-2 shrink-0",
                                            MODAL_CLOSE_INSIDE_CLASS,
                                            closeButtonClassName,
                                        )}
                                    >
                                        <X className={MODAL_CLOSE_ICON_CLASS} strokeWidth={1.5} />
                                    </button>
                                </DialogClose>
                            )}
                        </div>
                        {description ? (
                            <DialogDescription className="mt-1.5">
                                {description}
                            </DialogDescription>
                        ) : (
                            <DialogDescription className="sr-only">
                                对话框内容
                            </DialogDescription>
                        )}
                    </DialogHeader>
                ) : (
                    <DialogHeader className="sr-only">
                        <DialogTitle>对话框</DialogTitle>
                        <DialogDescription>对话框内容</DialogDescription>
                    </DialogHeader>
                )}

                <div
                    className={cn(
                        "min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-6 pb-4 pt-5",
                        bodyClassName,
                    )}
                >
                    {children}
                </div>

                {footer && (
                    <DialogFooter
                        className={cn(
                            "shrink-0 border-t border-border/70 px-6 py-4",
                            footerClassName,
                        )}
                    >
                        {footer}
                    </DialogFooter>
                )}
            </DialogContent>
        </Dialog>
    );
}
