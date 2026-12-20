"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import { MessageCircle, Music2 } from "lucide-react";

interface BrandAccount {
    key: string;
    label: string;
    /** 真实二维码图片路径；未配置时展示占位图 */
    src?: string;
    icon: ReactNode;
}

const BRAND_ACCOUNTS: BrandAccount[] = [
    {
        key: "service",
        label: "微信服务号",
        // 拿到真实二维码素材后填写，如 "/images/qr-brand-service.png"
        src: undefined,
        icon: <MessageCircle className="h-4 w-4 text-[#3D7A4D]" strokeWidth={1.8} aria-hidden="true" />,
    },
    {
        key: "xiaohongshu",
        label: "小红书官号",
        // 拿到真实二维码素材后填写，如 "/images/qr-brand-xiaohongshu.png"
        src: undefined,
        icon: (
            <span className="text-[9px] font-semibold leading-none tracking-[-0.04em] text-[#D44C47]">
                小红书
            </span>
        ),
    },
    {
        key: "douyin",
        label: "抖音官号",
        // 拿到真实二维码素材后填写，如 "/images/qr-brand-douyin.png"
        src: undefined,
        icon: <Music2 className="h-3.5 w-3.5 text-[#161823]" strokeWidth={2} aria-hidden="true" />,
    },
];

const QR_DOTS =
    "radial-gradient(circle at 1px 1px, rgba(91,124,174,0.28) 1px, transparent 0)";

const QR_SIZE = 80;
const CORNER_SIZE = 10;
const CORNER_OFFSET = 7;

function QrCorner({ style }: { style: CSSProperties }) {
    return (
        <span
            aria-hidden="true"
            className="absolute border-2 border-white bg-[#C5D7E8]"
            style={{ width: CORNER_SIZE, height: CORNER_SIZE, borderRadius: 2.5, ...style }}
        />
    );
}

function BrandQrTile({ account }: { account: BrandAccount }) {
    const [imageFailed, setImageFailed] = useState(false);
    const showImage = Boolean(account.src) && !imageFailed;

    return (
        <div
            className="relative flex items-center justify-center overflow-hidden rounded-[14px] bg-[#EEF3F8]"
            style={{ width: QR_SIZE, height: QR_SIZE }}
        >
            {showImage && account.src ? (
                <Image
                    src={account.src}
                    alt={`${account.label}二维码`}
                    fill
                    unoptimized
                    sizes="80px"
                    className="object-contain p-1"
                    onError={() => setImageFailed(true)}
                />
            ) : (
                <>
                    <span
                        aria-hidden="true"
                        className="absolute inset-0 opacity-90"
                        style={{ backgroundImage: QR_DOTS, backgroundSize: "6px 6px" }}
                    />
                    <QrCorner style={{ left: CORNER_OFFSET, top: CORNER_OFFSET }} />
                    <QrCorner style={{ right: CORNER_OFFSET, top: CORNER_OFFSET }} />
                    <QrCorner style={{ bottom: CORNER_OFFSET, left: CORNER_OFFSET }} />
                    <span className="relative z-10 flex h-7 w-7 items-center justify-center rounded-full bg-white/90">
                        {account.icon}
                    </span>
                </>
            )}
        </div>
    );
}

/** 移动端菜单底部关注入口：微信服务号 / 小红书官号 / 抖音官号二维码（上、左、右边距一致） */
export function BrandFollowSection() {
    return (
        <section className="grid w-full grid-cols-3 gap-3 rounded-[20px] border border-brand-charcoal/[0.06] bg-brand-surface-warm/45 px-4 pb-3.5 pt-4">
            {BRAND_ACCOUNTS.map((account) => (
                <div key={account.key} className="flex flex-col items-center">
                    <BrandQrTile account={account} />
                    <p className="mt-1.5 text-[11px] font-light leading-[1.4] tracking-[0.02em] text-brand-ink-soft">
                        {account.label}
                    </p>
                </div>
            ))}
        </section>
    );
}
