"use client";

import type { CSSProperties } from "react";
import Image from "next/image";
import { Lock, MessageCircleHeart } from "lucide-react";
import { cn } from "@/lib/utils";

type AdvisorQrVariant = "locked" | "placeholder" | "image";

interface AdvisorQrProps {
    variant?: AdvisorQrVariant;
    /** variant=image 时的真实二维码地址；缺失或加载失败时回退到占位图 */
    src?: string;
    caption?: string;
    className?: string;
    /** 占位图中心图标（设计稿 15 的报告页占位不显示图标） */
    showCenterIcon?: boolean;
    /** 二维码边长（px），默认 210 */
    size?: number;
    /** 占位图是否显示「二维码占位」文案 */
    showPlaceholderLabel?: boolean;
}

const QR_DOTS =
    "radial-gradient(circle at 1px 1px, rgba(91,124,174,0.4) 1px, transparent 0)";

function QrCorner({ style }: { style: CSSProperties }) {
    return <span aria-hidden="true" className="absolute border-white bg-brand-azure" style={style} />;
}

/**
 * 顾问二维码/占位图（设计稿 1.7 / 1.72 / 15）：
 * - locked：未解锁时展示点阵 + 锁；
 * - placeholder：会员已解锁但暂无生产二维码素材；
 * - image：传入真实二维码时展示图片。
 */
export function AdvisorQr({
    variant = "placeholder",
    src,
    caption = "微信扫码添加",
    className,
    showCenterIcon = true,
    size = 210,
    showPlaceholderLabel = true,
}: AdvisorQrProps) {
    const showImage = variant === "image" && Boolean(src);
    const compact = size < 160;
    const cornerSize = compact ? Math.round(size * 0.125) : 26;
    const cornerOffset = compact ? Math.round(size * 0.086) : 18;
    const cornerBorder = compact ? 3 : 5;
    const cornerRadius = compact ? 3 : 4;
    const cornerStyle = (position: CSSProperties): CSSProperties => ({
        width: cornerSize,
        height: cornerSize,
        borderWidth: cornerBorder,
        borderRadius: cornerRadius,
        ...position,
    });
    const iconBoxClass = compact ? "h-8 w-8" : "h-11 w-11";
    const iconClass = compact ? "h-4 w-4" : "h-5 w-5";

    return (
        <div className={cn("flex flex-col items-center", className)}>
            <div
                className={cn(
                    "relative flex items-center justify-center overflow-hidden border border-brand-azure/15",
                    compact ? "rounded-[14px]" : "rounded-[18px]",
                    showImage ? "bg-white" : "bg-brand-azure/10",
                )}
                style={{ width: size, height: size }}
            >
                {showImage ? (
                    <Image src={src as string} alt="顾问微信二维码" fill className="object-contain p-2.5" />
                ) : (
                    <>
                        <span
                            aria-hidden="true"
                            className="absolute inset-0 opacity-90"
                            style={{
                                backgroundImage: QR_DOTS,
                                backgroundSize: compact ? "7px 7px" : "10px 10px",
                            }}
                        />
                        <QrCorner style={cornerStyle({ left: cornerOffset, top: cornerOffset })} />
                        <QrCorner style={cornerStyle({ right: cornerOffset, top: cornerOffset })} />
                        <QrCorner style={cornerStyle({ bottom: cornerOffset, left: cornerOffset })} />
                        {variant === "locked" ? (
                            // 未解锁：保留二维码占位底图，上面盖一层柔化遮罩 + 锁与「即将解锁」
                            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-brand-surface-warm/80 backdrop-blur-[2px]">
                                <span
                                    className={cn(
                                        "flex items-center justify-center rounded-full bg-white/95 text-brand-primary shadow-[0_6px_18px_-8px_rgba(0,38,62,0.35)] ring-1 ring-brand-azure/15",
                                        iconBoxClass,
                                    )}
                                >
                                    <Lock className={iconClass} strokeWidth={1.7} aria-hidden="true" />
                                </span>
                                <p
                                    className={cn(
                                        "text-center font-medium leading-none tracking-[0.02em] text-brand-charcoal-light",
                                        compact ? "text-[11px]" : "text-[12.5px]",
                                    )}
                                >
                                    即将解锁
                                </p>
                            </div>
                        ) : (
                            <div className="relative z-10 flex flex-col items-center gap-1.5">
                                {showCenterIcon && (
                                    <span
                                        className={cn(
                                            "flex items-center justify-center rounded-full bg-white text-brand-azure shadow-[0_6px_18px_-8px_rgba(0,38,62,0.35)] ring-1 ring-brand-azure/15",
                                            iconBoxClass,
                                        )}
                                    >
                                        <MessageCircleHeart className={iconClass} strokeWidth={1.7} aria-hidden="true" />
                                    </span>
                                )}
                                {showPlaceholderLabel && !compact && (
                                    <p className="text-[11px] tracking-[0.04em] text-brand-charcoal-light">二维码占位</p>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>
            {variant !== "locked" && caption && (
                <p className="mt-3 text-[12.5px] font-light tracking-[0.03em] text-brand-ink-soft">{caption}</p>
            )}
        </div>
    );
}
