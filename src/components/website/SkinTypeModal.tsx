"use client";

import Link from "next/link";
import { createElement, useEffect, useState, type ReactNode } from "react";
import { LoadingImage } from "@/components/ui/LoadingImage";
import { ArrowRight, MoonStar, Sunrise } from "lucide-react";
import type { SkinTypeData } from "@/lib/result-content";
import {
    getFactionAccent,
    getFactionIcon,
    getFactionPortraitFrame,
} from "@/components/website/faction-icons";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { buttonVariants } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

const SECTION_TITLE_CLASS =
    "text-[15px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal sm:text-[16px]";
const ITEM_TITLE_CLASS = "text-[14.5px] font-medium leading-[1.5] text-brand-charcoal";
const BODY_CLASS =
    "text-[13px] font-light leading-[1.8] text-brand-charcoal-light sm:text-[14px] sm:leading-[1.85]";
const STEP_BADGE_CLASS =
    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11.5px] font-medium tabular-nums";

interface SkinTypeModalProps {
    data: SkinTypeData | null;
    onClose: () => void;
    hideTestCTA?: boolean;
    onStartTest?: () => void;
}

function FactionPortrait({
    data,
    className,
    frameClassName,
}: {
    data: SkinTypeData;
    className?: string;
    frameClassName?: string;
}) {
    const frame = getFactionPortraitFrame(data.ipKey);
    return (
        <div className={cn("relative flex items-center justify-center", className)}>
            <div className={cn("relative aspect-[3/4] shrink-0", frameClassName)}>
                <span
                    aria-hidden="true"
                    className="absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full opacity-20"
                    style={{
                        backgroundColor: getFactionAccent(data.ipKey),
                        ...frame.haloStyle,
                    }}
                />
                <LoadingImage
                    src={`/images/character/${data.ipKey}/${data.ipKey}_female.webp`}
                    alt={`${data.typeName} 形象`}
                    width={180}
                    height={240}
                    spinnerSize="sm"
                    className="absolute h-auto max-w-none object-contain"
                    style={frame.imageStyle}
                />
            </div>
        </div>
    );
}

function SectionTitle({ accent, children }: { accent: string; children: ReactNode }) {
    return (
        <div className="mb-3.5 flex items-center gap-2.5">
            <span
                aria-hidden="true"
                className="h-3.5 w-1 shrink-0 rounded-full"
                style={{ backgroundColor: accent }}
            />
            <h3 className={SECTION_TITLE_CLASS}>{children}</h3>
        </div>
    );
}

/**
 * SkinTypeModal — 肌智派类型详情弹窗
 * - PC：左侧形象 + 右侧内容滚动
 * - 移动端：ResponsiveDialog 单列滚动 + 固定底部测肤 CTA
 */
export function SkinTypeModal({
    data,
    onClose,
    hideTestCTA = false,
    onStartTest,
}: SkinTypeModalProps) {
    const [lastData, setLastData] = useState<SkinTypeData | null>(null);
    useEffect(() => {
        if (data) setLastData(data);
    }, [data]);
    const renderedData = data ?? lastData;
    const accent = renderedData ? getFactionAccent(renderedData.ipKey) : "#C9A86C";
    const stepBadgeStyle = {
        borderColor: `color-mix(in srgb, ${accent} 42%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${accent} 14%, #FBF8F1)`,
        color: `color-mix(in srgb, ${accent} 26%, #173E55)`,
    };
    const mobileCtaClass =
        "group inline-flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border px-6 text-[15px] font-medium tracking-[0.03em] transition-[filter,transform] hover:brightness-[1.02] active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2";
    const mobileCtaStyle = {
        background: `linear-gradient(135deg, color-mix(in srgb, ${accent} 16%, #FFFDF8) 0%, color-mix(in srgb, ${accent} 34%, #F8F1E7) 100%)`,
        borderColor: `color-mix(in srgb, ${accent} 40%, transparent)`,
        color: `color-mix(in srgb, ${accent} 24%, #173E55)`,
    };

    return (
        <ResponsiveDialog
            open={Boolean(data)}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={
                renderedData ? (
                    <span className="inline-flex items-center gap-2.5 text-[18px] font-medium tracking-[0.02em]">
                        {createElement(getFactionIcon(renderedData.ipKey), {
                            className: "size-5 shrink-0",
                            style: { color: accent },
                            strokeWidth: 1.5,
                        })}
                        {renderedData.typeName}
                    </span>
                ) : undefined
            }
            size="4xl"
            className="max-sm:h-[85dvh] sm:max-w-[1208px] sm:h-[min(736px,calc(100dvh-3rem))]"
            headerClassName="px-6 py-2.5 md:px-8"
            bodyClassName="overflow-hidden p-0"
            footer={
                hideTestCTA ? undefined : (
                    <div className="sm:hidden">
                        {onStartTest ? (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onStartTest();
                                }}
                                className={mobileCtaClass}
                                style={mobileCtaStyle}
                            >
                                看看我的肌智派系
                                <ArrowRight
                                    className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
                                    strokeWidth={1.9}
                                />
                            </button>
                        ) : (
                            <Link
                                href="/"
                                onClick={onClose}
                                className={mobileCtaClass}
                                style={mobileCtaStyle}
                            >
                                看看我的肌智派系
                                <ArrowRight
                                    className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
                                    strokeWidth={1.9}
                                />
                            </Link>
                        )}
                    </div>
                )
            }
            footerClassName="border-t border-border/60 px-6 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] pt-3.5 sm:hidden"
        >
            {renderedData && (
                <div className="flex h-full min-h-0">
                    <aside className="hidden w-[340px] shrink-0 flex-col items-center justify-center gap-7 border-r border-border/60 bg-brand-surface-warm/60 px-8 pc:flex">
                        <FactionPortrait
                            data={renderedData}
                            className="w-full"
                            frameClassName="h-[260px]"
                        />
                        <div className="text-center">
                            <p className="text-[20px] font-medium tracking-[0.02em] text-brand-primary">
                                {renderedData.typeName}
                            </p>
                            <p className="mt-3 max-w-[250px] text-[13px] font-light leading-[1.8] text-muted-foreground">
                                {renderedData.m1.persona}
                            </p>
                        </div>
                    </aside>

                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide">
                        <div className="mx-auto w-full max-w-[780px] px-6 pb-10 pt-5 sm:px-8 sm:pb-20 pc:px-12 pc:pb-20">
                            <div className="flex flex-col items-center pc:hidden">
                                <FactionPortrait
                                    data={renderedData}
                                    className="mb-4"
                                    frameClassName="h-[160px] sm:h-[190px]"
                                />
                                <p className={cn("w-full max-w-3xl text-left", BODY_CLASS)}>
                                    {renderedData.m1.intro || renderedData.m1.persona}
                                </p>
                            </div>

                            <p className={cn("hidden pc:block", BODY_CLASS)}>
                                {renderedData.m1.intro || renderedData.m1.persona}
                            </p>

                            <div className="mt-6 space-y-6 pc:mt-7 pc:space-y-7">
                                {(renderedData.m5?.advantages?.length ?? 0) > 0 && (
                                    <section>
                                        <SectionTitle accent={accent}>
                                            {renderedData.m5?.title || "优势高光"}
                                        </SectionTitle>
                                        <div className="divide-y divide-border/60">
                                            {renderedData.m5!.advantages.map((advantage, index) => (
                                                <div
                                                    key={index}
                                                    className="flex gap-3.5 py-3.5 first:pt-0 last:pb-0"
                                                >
                                                    <span className={STEP_BADGE_CLASS} style={stepBadgeStyle}>
                                                        {String(index + 1).padStart(2, "0")}
                                                    </span>
                                                    <div className="min-w-0 flex-1">
                                                        <h4 className={ITEM_TITLE_CLASS}>
                                                            {advantage.title}
                                                        </h4>
                                                        <p className={cn("mt-1", BODY_CLASS)}>
                                                            {advantage.content}
                                                        </p>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </section>
                                )}

                                {(renderedData.m4?.morning || renderedData.m4?.night) && (
                                    <section>
                                        <SectionTitle accent={accent}>
                                            {renderedData.m4?.title || "我们建议的护肤日常"}
                                        </SectionTitle>
                                        <div className="space-y-3.5">
                                            {[
                                                {
                                                    key: "morning",
                                                    content: renderedData.m4?.morning,
                                                    Icon: Sunrise,
                                                },
                                                {
                                                    key: "night",
                                                    content: renderedData.m4?.night,
                                                    Icon: MoonStar,
                                                },
                                            ].map((item) =>
                                                item.content ? (
                                                    <div key={item.key} className="flex gap-3.5">
                                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-surface-warm text-brand-bronze-dark">
                                                            <item.Icon
                                                                aria-hidden="true"
                                                                strokeWidth={1.7}
                                                                className="h-4 w-4"
                                                            />
                                                        </span>
                                                        <p className={cn("pt-1", BODY_CLASS)}>
                                                            {item.content}
                                                        </p>
                                                    </div>
                                                ) : null,
                                            )}
                                        </div>
                                        {renderedData.m4?.note && (
                                            <p className="mt-3.5 rounded-[18px] bg-brand-surface-warm/65 px-4 py-3 text-[12.5px] font-light leading-[1.75] text-brand-ink-soft">
                                                {renderedData.m4.note}
                                            </p>
                                        )}
                                    </section>
                                )}

                                {renderedData.m7 && (
                                    <section>
                                        <SectionTitle accent={accent}>
                                            {renderedData.m7.title ||
                                                `${renderedData.typeName}的精准护肤公式`}
                                        </SectionTitle>
                                        {renderedData.m7.formulaCore && (
                                            <div className="mb-4 flex flex-wrap gap-2">
                                                {renderedData.m7.formulaCore
                                                    .split(/\s*[·・]\s*/)
                                                    .filter(Boolean)
                                                    .map((keyword) => (
                                                        <span
                                                            key={keyword}
                                                            className="inline-flex items-center rounded-full border border-brand-border/70 bg-brand-surface px-3 py-1 text-[12px] font-medium tracking-[0.01em] text-brand-charcoal"
                                                        >
                                                            {keyword}
                                                        </span>
                                                    ))}
                                            </div>
                                        )}
                                        {(renderedData.m7.suggestions?.length ?? 0) > 0 && (
                                            <div className="divide-y divide-border/60">
                                                {renderedData.m7.suggestions.map(
                                                    (suggestion, index) => (
                                                        <div
                                                            key={index}
                                                            className="flex gap-3.5 py-3.5 first:pt-0 last:pb-0"
                                                        >
                                                            <span className={STEP_BADGE_CLASS} style={stepBadgeStyle}>
                                                                {String(index + 1).padStart(2, "0")}
                                                            </span>
                                                            <div className="min-w-0 flex-1">
                                                                <h4 className={ITEM_TITLE_CLASS}>
                                                                    {suggestion.title}
                                                                </h4>
                                                                <p className={cn("mt-1", BODY_CLASS)}>
                                                                    {suggestion.content}
                                                                </p>
                                                            </div>
                                                        </div>
                                                    ),
                                                )}
                                            </div>
                                        )}
                                        {renderedData.m7.onlyOneSet && (
                                            <div className="mt-4 rounded-[18px] bg-brand-surface-warm/65 px-4 py-3.5">
                                                <p className="text-[12px] font-medium tracking-[0.04em] text-brand-bronze-dark">
                                                    参考护理组合
                                                </p>
                                                <p className={cn("mt-1.5", BODY_CLASS)}>
                                                    {renderedData.m7.onlyOneSet}
                                                </p>
                                            </div>
                                        )}
                                    </section>
                                )}
                            </div>

                            {!hideTestCTA && (
                                <div className="hidden justify-center pt-7 sm:flex">
                                    <Link
                                        href="/"
                                        onClick={onClose}
                                        className={cn(
                                            buttonVariants({
                                                variant: "outline",
                                                size: "lg",
                                            }),
                                            "shadow-none",
                                        )}
                                    >
                                        完成肌肤状态检测，查看你的专属肌肤派系
                                        <ArrowRight />
                                    </Link>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </ResponsiveDialog>
    );
}
