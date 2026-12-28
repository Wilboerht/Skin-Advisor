"use client";

import { useEffect, useState } from "react";
import { Clock, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { LoadingImage } from "@/components/ui/LoadingImage";

type AdvisorQrVariant = "locked" | "placeholder" | "image";

interface AdvisorQrProps {
    variant?: AdvisorQrVariant;
    /** variant=image 时的真实二维码地址；缺失或加载失败时回退到占位图 */
    src?: string;
    caption?: string;
    className?: string;
    /** 二维码边长（px），默认 210 */
    size?: number;
}

/**
 * 顾问二维码框：
 * - locked：未解锁时展示锁图标与「即将解锁」；
 * - placeholder（或 image 未传 src / 加载失败）：展示时钟图标与「即将开放」；
 * - image：传入真实二维码时展示图片。
 */
export function AdvisorQr({
    variant = "placeholder",
    src,
    caption = "微信扫码添加",
    className,
    size = 210,
}: AdvisorQrProps) {
    const [imageError, setImageError] = useState(false);
    useEffect(() => {
        setImageError(false);
    }, [src, variant]);
    // 真实图片加载失败时自动回退为「即将开放」占位，避免展示破图
    const showImage = variant === "image" && Boolean(src) && !imageError;
    const isLocked = variant === "locked";
    const compact = size < 160;
    const iconBoxClass = compact ? "h-8 w-8" : "h-11 w-11";
    const iconClass = compact ? "h-4 w-4" : "h-5 w-5";

    return (
        <div className={cn("flex flex-col items-center", className)}>
            <div
                className={cn(
                    "relative flex items-center justify-center overflow-hidden border",
                    compact ? "rounded-[14px]" : "rounded-[18px]",
                    showImage
                        ? "border-brand-border/50 bg-white"
                        : "border-brand-border/45 bg-[linear-gradient(155deg,#FFFDF8_0%,#F5F0E7_100%)]",
                )}
                style={{ width: size, height: size }}
            >
                {showImage ? (
                    <LoadingImage
                        src={src as string}
                        alt="顾问微信二维码"
                        fill
                        unoptimized
                        className="object-contain p-3"
                        skeletonClassName="bg-brand-surface-warm/60"
                        spinnerSize="sm"
                        onError={() => setImageError(true)}
                    />
                ) : (
                    <div className="flex flex-col items-center justify-center gap-2 px-3 text-center">
                        <span
                            className={cn(
                                "flex items-center justify-center rounded-full bg-white/95 text-brand-primary shadow-[0_6px_16px_-12px_rgba(23,62,85,0.3)] ring-1 ring-brand-border/50",
                                iconBoxClass,
                            )}
                        >
                            {isLocked ? (
                                <Lock className={iconClass} strokeWidth={1.7} aria-hidden="true" />
                            ) : (
                                <Clock className={iconClass} strokeWidth={1.7} aria-hidden="true" />
                            )}
                        </span>
                        <div>
                            <p
                                className={cn(
                                    "font-medium leading-none tracking-[0.02em] text-brand-charcoal-light",
                                    compact ? "text-[11px]" : "text-[13px]",
                                )}
                            >
                                {isLocked ? "即将解锁" : "即将开放"}
                            </p>
                            {!compact && (
                                <p className="mt-2 text-[11.5px] leading-[1.55] text-brand-ink-soft">
                                    {isLocked ? "升级会员后解锁专属顾问二维码" : "专属顾问二维码正在准备中"}
                                </p>
                            )}
                        </div>
                    </div>
                )}
            </div>
            {showImage && caption && (
                <p className="mt-3 text-[12.5px] font-light tracking-[0.03em] text-brand-ink-soft">{caption}</p>
            )}
        </div>
    );
}
