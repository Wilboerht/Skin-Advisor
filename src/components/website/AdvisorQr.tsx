"use client";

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
}

const QR_DOTS =
    "radial-gradient(circle at 1px 1px, rgba(91,124,174,0.34) 1px, transparent 0)";

function QrCorner({ className }: { className: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "absolute h-[26px] w-[26px] rounded-[4px] border-[5px] border-white bg-[#B9D2EA]",
                className,
            )}
        />
    );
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
}: AdvisorQrProps) {
    const showImage = variant === "image" && Boolean(src);
    return (
        <div className={cn("flex flex-col items-center", className)}>
            <div className="relative flex h-[210px] w-[210px] items-center justify-center overflow-hidden rounded-[16px] bg-[#EAF1F8]">
                {showImage ? (
                    <Image src={src as string} alt="顾问微信二维码" fill className="object-contain p-2" />
                ) : (
                    <>
                        <span
                            aria-hidden="true"
                            className="absolute inset-0 opacity-90"
                            style={{ backgroundImage: QR_DOTS, backgroundSize: "10px 10px" }}
                        />
                        <QrCorner className="left-[18px] top-[18px]" />
                        <QrCorner className="right-[18px] top-[18px]" />
                        <QrCorner className="bottom-[18px] left-[18px]" />
                        {variant === "locked" ? (
                            <div className="relative z-10 flex flex-col items-center gap-2">
                                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/85 text-brand-primary shadow-[0_6px_18px_-8px_rgba(0,38,62,0.35)]">
                                    <Lock className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
                                </span>
                                <p className="max-w-[130px] text-center text-[11px] leading-[1.6] text-brand-charcoal-light">
                                    升级银卡及以上会员
                                    <br />
                                    即可解锁
                                </p>
                            </div>
                        ) : (
                            <div className="relative z-10 flex flex-col items-center gap-2">
                                {showCenterIcon && (
                                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-brand-azure shadow-[0_6px_18px_-8px_rgba(0,38,62,0.35)]">
                                        <MessageCircleHeart className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
                                    </span>
                                )}
                                <p className="text-[11px] tracking-[0.04em] text-brand-charcoal-light">二维码占位</p>
                            </div>
                        )}
                    </>
                )}
            </div>
            {variant !== "locked" && (
                <p className="mt-3 text-[13px] font-light tracking-[0.04em] text-muted-foreground">{caption}</p>
            )}
        </div>
    );
}
