"use client";

import { useEffect, useState, type CSSProperties } from "react";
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

const QR_DOTS =
    "radial-gradient(circle at 1px 1px, rgba(91,124,174,0.4) 1px, transparent 0)";

function QrCorner({ style }: { style: CSSProperties }) {
    return <span aria-hidden="true" className="absolute border-white bg-brand-azure" style={style} />;
}

/**
 * 顾问二维码/占位图（设计稿 1.7 / 1.72 / 15）：
 * - locked：未解锁时展示点阵底图 + 模糊遮罩 + 锁/「即将解锁」；
 * - placeholder（或 image 未传 src）：暂无二维码素材时同样展示模糊遮罩 + 「即将开放」；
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
    // 真实图片加载失败时自动回退为「即将开放」占位遮罩，避免展示破图
    const showImage = variant === "image" && Boolean(src) && !imageError;
    const isLocked = variant === "locked";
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
                    <LoadingImage
                        src={src as string}
                        alt="顾问微信二维码"
                        fill
                        unoptimized
                        className="object-contain p-2.5"
                        skeletonClassName="bg-brand-azure/10"
                        spinnerSize="sm"
                        onError={() => setImageError(true)}
                    />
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
                        {/* 未解锁：锁 + 即将解锁；已解锁但暂无真实二维码图片：时钟 + 即将开放 */}
                        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-brand-surface-warm/90">
                            <span
                                className={cn(
                                    "flex items-center justify-center rounded-full bg-white/95 text-brand-primary shadow-[0_6px_18px_-8px_rgba(0,38,62,0.35)] ring-1 ring-brand-azure/15",
                                    iconBoxClass,
                                )}
                            >
                                {isLocked ? (
                                    <Lock className={iconClass} strokeWidth={1.7} aria-hidden="true" />
                                ) : (
                                    <Clock className={iconClass} strokeWidth={1.7} aria-hidden="true" />
                                )}
                            </span>
                            <p
                                className={cn(
                                    "text-center font-medium leading-none tracking-[0.02em] text-brand-charcoal-light",
                                    compact ? "text-[11px]" : "text-[12.5px]",
                                )}
                            >
                                {isLocked ? "即将解锁" : "即将开放"}
                            </p>
                        </div>
                    </>
                )}
            </div>
            {showImage && caption && (
                <p className="mt-3 text-[12.5px] font-light tracking-[0.03em] text-brand-ink-soft">{caption}</p>
            )}
        </div>
    );
}
