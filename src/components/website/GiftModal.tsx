"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { useIsDesktop } from "@/hooks/useMediaQuery";
import { LoadingImage } from "@/components/ui/LoadingImage";
import {
    MODAL_BODY_TEXT_CLASS,
    MODAL_HEADING_TEXT_CLASS,
    MODAL_META_TEXT_CLASS,
} from "@/components/ui/modal-styles";

interface GiftModalProps {
    isOpen: boolean;
    onClose: () => void;
    onStartTest?: () => void;
}

const steps = [
    { title: "登录完成测肤", desc: "获取您的肌智派测肤结果及所属派系形象海报" },
    { title: "分享肌智派形象海报", desc: "发布海报并 @NIHPLOD" },
    { title: "赢取好礼", desc: "参与活动即可获得抽奖机会" },
];

function GiftBody({ onStartTest }: { onStartTest?: () => void }) {
    const ctaClass =
        "inline-flex h-[54px] min-w-[280px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-bronze px-8 text-[16px] font-medium tracking-[0.06em] text-white transition-[background-color,transform] hover:bg-brand-bronze-dark active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/50 focus-visible:ring-offset-2";

    return (
        <div className="flex h-full flex-col items-center px-12 py-10 text-center">
            <Image
                src="/NIHPLOD-logo.svg"
                alt="NIHPLOD"
                width={136}
                height={34}
                className="h-[30px] w-auto object-contain"
            />

            <div className="relative mt-6 flex justify-center">
                <div
                    aria-hidden
                    className="pointer-events-none absolute left-1/2 top-1/2 h-28 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(201,168,108,0.22),rgba(201,168,108,0))]"
                />
                <span className="relative inline-flex shrink-0">
                    <LoadingImage
                        src="/images/gift-package.webp"
                        alt=""
                        aria-hidden="true"
                        width={1195}
                        height={1002}
                        spinnerSize="sm"
                        skeletonClassName="bg-transparent"
                        className="relative h-[112px] w-auto object-contain"
                    />
                </span>
            </div>

            <div className="mt-7 w-full max-w-[420px] divide-y divide-brand-charcoal/[0.08]">
                {steps.map((item, index) => (
                    <div key={item.title} className="flex gap-3.5 py-4 text-left">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F1EDE6] text-[12px] font-medium tabular-nums text-brand-charcoal-light">
                            {String(index + 1).padStart(2, "0")}
                        </span>
                        <div className="min-w-0 flex-1">
                            <h3 className={MODAL_HEADING_TEXT_CLASS}>
                                {item.title}
                            </h3>
                            <p className={`mt-1.5 ${MODAL_BODY_TEXT_CLASS}`}>
                                {item.desc}
                            </p>
                        </div>
                    </div>
                ))}
            </div>

            <div className="mt-auto pt-5">
                {onStartTest ? (
                    <button type="button" onClick={onStartTest} className={ctaClass}>
                        开始测肤
                        <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    </button>
                ) : (
                    <Link href="/" className={ctaClass}>
                        开始测肤
                        <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    </Link>
                )}
            </div>

            <p className={`mt-4 text-center ${MODAL_META_TEXT_CLASS}`}>
                具体活动时间、奖品与规则以 NIHPLOD 官方媒体账号发布的实际活动内容为准
            </p>
        </div>
    );
}

function GiftMobileBody({ onStartTest }: { onStartTest?: () => void }) {
    const ctaClassName =
        "group inline-flex h-[52px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-brand-selected px-8 text-[15px] font-medium tracking-[0.03em] text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2";
    const ctaContent = (
        <>
            <span>开始测肤</span>
            <ArrowRight
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
                strokeWidth={1.9}
                aria-hidden="true"
            />
        </>
    );

    return (
        <>
            <div className="relative mb-5 flex justify-center">
                <div
                    aria-hidden
                    className="pointer-events-none absolute left-1/2 top-1/2 h-24 w-36 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(201,168,108,0.22),rgba(201,168,108,0))] sm:h-28 sm:w-44"
                />
                <span className="relative inline-flex shrink-0">
                    <LoadingImage
                        src="/images/gift-package.webp"
                        alt=""
                        aria-hidden="true"
                        width={1195}
                        height={1002}
                        spinnerSize="sm"
                        skeletonClassName="bg-transparent"
                        className="relative h-24 w-auto object-contain sm:h-28"
                    />
                </span>
            </div>

            <ol className="mb-6 w-full space-y-4">
                {steps.map((item, index) => (
                    <li key={item.title} className="relative flex gap-3.5">
                        {index < steps.length - 1 && (
                            <span
                                aria-hidden="true"
                                className="absolute -bottom-4 left-3.5 top-7 w-px -translate-x-1/2 bg-brand-border/60"
                            />
                        )}
                        <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-surface-warm text-[11.5px] font-medium tabular-nums text-brand-bronze-dark">
                            {String(index + 1).padStart(2, "0")}
                        </span>
                        <div className="min-w-0 flex-1 pt-0.5">
                            <h3 className="text-[15px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
                                {item.title}
                            </h3>
                            <p className="mt-1 text-[12.5px] font-light leading-[1.7] text-brand-ink-soft/90">
                                {item.desc}
                            </p>
                        </div>
                    </li>
                ))}
            </ol>

            <div className="flex w-full justify-center">
                {onStartTest ? (
                    <button type="button" onClick={onStartTest} className={ctaClassName}>
                        {ctaContent}
                    </button>
                ) : (
                    <Link href="/" className={ctaClassName}>
                        {ctaContent}
                    </Link>
                )}
            </div>

            <p className="mx-auto mt-3.5 w-full max-w-[320px] text-balance text-center text-[11px] font-light leading-[1.65] text-brand-ink-soft/75">
                具体活动时间、奖品与规则以 NIHPLOD 官方媒体账号发布的实际活动内容为准
            </p>
        </>
    );
}

/**
 * 测肤有礼活动弹窗（设计稿 1.8）
 * - PC：沉浸式大卡（logo + 礼盒 + 三步 + 棕色 CTA）
 * - 移动/平板：ResponsiveDialog + 彩带装饰（原版式）
 */
export function GiftModal({ isOpen, onClose, onStartTest }: GiftModalProps) {
    const isDesktop = useIsDesktop();

    if (isDesktop) {
        return (
            <ShowcaseDialog
                open={isOpen}
                onOpenChange={(open) => {
                    if (!open) onClose();
                }}
                title="肌智派送好礼"
                cardWidth={558}
                cardHeight={678}
                bodyClassName="h-full"
            >
                <GiftBody onStartTest={onStartTest} />
            </ShowcaseDialog>
        );
    }

    return (
        <ResponsiveDialog
            open={isOpen}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title="肌智派送好礼"
            description="完成测肤并分享形象海报，赢取好礼"
            size="lg"
            bodyClassName="px-6 pb-6 pt-3.5"
        >
            <GiftMobileBody onStartTest={onStartTest} />
        </ResponsiveDialog>
    );
}
