"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";
import { useModalBackClose } from "@/hooks/use-modal-back-close";
import {
    MODAL_CLOSE_ICON_CLASS,
    MODAL_CLOSE_OUTSIDE_CLASS,
} from "./modal-styles";

interface ShowcaseDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    subtitle?: string;
    children: ReactNode;
    /** 白色卡片宽度（px）；实际渲染会受视口限制 */
    cardWidth?: number;
    /** 白色卡片高度（px）；不传则高度自适应 */
    cardHeight?: number;
    footer?: ReactNode;
    footerClassName?: string;
    bodyClassName?: string;
    cardClassName?: string;
    /** 标题与卡片之间的间距（派系速览需要更大的留白） */
    contentGapClassName?: string;
    /** 内容区上下留白（px，上下对称，保证内容在视口内垂直居中） */
    paddingTop?: number;
    /** 标题字号覆盖（派系速览标题更大） */
    titleClassName?: string;
    /** 副标题字号覆盖 */
    subtitleClassName?: string;
    /** 无白色卡片外壳（派系轮播专用） */
    bare?: boolean;
    showCloseButton?: boolean;
    dismissible?: boolean;
    className?: string;
}

/**
 * ShowcaseDialog — PC 沉浸式弹层（设计稿 1.5–1.8）：
 * 毛玻璃暗色遮罩 + 容器外白色大标题/副标题 + 居中大圆角卡片。
 * 移动端不使用本组件（继续走 ResponsiveDialog 底部 Sheet）。
 */
export function ShowcaseDialog({
    open,
    onOpenChange,
    title,
    subtitle,
    children,
    cardWidth = 640,
    cardHeight,
    footer,
    footerClassName,
    bodyClassName,
    cardClassName,
    contentGapClassName = "gap-8 sm:gap-10",
    paddingTop = 80,
    titleClassName,
    subtitleClassName,
    bare = false,
    showCloseButton = true,
    dismissible = true,
    className,
}: ShowcaseDialogProps) {
    useModalBackClose(open, () => {
        if (dismissible) onOpenChange(false);
    });

    const handleOpenChange = (next: boolean) => {
        if (!next && !dismissible) return;
        onOpenChange(next);
    };

    return (
        <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
            <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-[var(--z-modal)] bg-[#1F2A33]/45 backdrop-blur-[10px] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
                <DialogPrimitive.Content
                    style={{ paddingTop, paddingBottom: paddingTop }}
                    className={cn(
                        "fixed inset-0 z-[var(--z-modal)] flex flex-col items-center justify-start overflow-y-auto px-6 outline-none",
                        "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
                        contentGapClassName,
                        className,
                    )}
                    onClick={(event) => {
                        if (event.target === event.currentTarget && dismissible) {
                            onOpenChange(false);
                        }
                    }}
                >
                    <div className="showcase-title-in mt-auto shrink-0 text-center text-white motion-reduce:animate-none">
                        <DialogPrimitive.Title
                            className={cn(
                                "font-sans text-[clamp(28px,2.6vw,36px)] font-medium leading-[1.3] tracking-[0.04em]",
                                titleClassName,
                            )}
                        >
                            {title}
                        </DialogPrimitive.Title>
                        {subtitle ? (
                            <DialogPrimitive.Description
                                className={cn(
                                    "mt-3 text-[clamp(16px,1.45vw,20px)] font-light leading-[1.6] tracking-[0.04em] text-white/90",
                                    subtitleClassName,
                                )}
                            >
                                {subtitle}
                            </DialogPrimitive.Description>
                        ) : (
                            <DialogPrimitive.Description className="sr-only">
                                {title}
                            </DialogPrimitive.Description>
                        )}
                    </div>

                    {showCloseButton && (
                        <DialogPrimitive.Close
                            aria-label="关闭"
                            className={MODAL_CLOSE_OUTSIDE_CLASS}
                        >
                            <X className={MODAL_CLOSE_ICON_CLASS} strokeWidth={1.5} />
                        </DialogPrimitive.Close>
                    )}
                    <div
                        className="showcase-card-in relative mb-auto w-full shrink-0 motion-reduce:animate-none"
                        style={{ maxWidth: `min(${cardWidth}px, calc(100vw - 96px))` }}
                    >
                        <div
                            className={cn(
                                bare
                                    ? "relative w-full"
                                    : "relative flex max-h-[calc(100dvh-256px)] w-full flex-col overflow-hidden rounded-[44px] bg-brand-dialog shadow-[0_30px_80px_-30px_rgba(0,21,37,0.55)]",
                                cardClassName,
                            )}
                            style={{
                                height: bare
                                    ? undefined
                                    : cardHeight
                                            ? `min(${cardHeight}px, calc(100dvh - 256px))`
                                      : undefined,
                            }}
                        >
                            <div
                                className={cn(
                                    bare ? "relative" : "min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide",
                                    bodyClassName,
                                )}
                            >
                                {children}
                            </div>
                            {footer && (
                                <div
                                    className={cn(
                                        "shrink-0 border-t border-brand-charcoal/[0.08] px-12 py-5",
                                        footerClassName,
                                    )}
                                >
                                    {footer}
                                </div>
                            )}
                        </div>
                    </div>
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
}
