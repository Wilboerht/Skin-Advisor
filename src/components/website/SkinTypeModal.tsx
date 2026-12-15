"use client";

import Image from "next/image";
import Link from "next/link";
import { createElement, useEffect, useState } from "react";
import { ArrowRight, MoonStar, Sunrise } from "lucide-react";
import type { SkinTypeData } from "@/lib/result-content";
import {
    getFactionAccent,
    getFactionIcon,
} from "@/components/website/faction-icons";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { Badge } from "@/components/ui/Badge";
import { buttonVariants } from "@/components/ui/Button";
import { MODAL_BODY_TEXT_CLASS } from "@/components/ui/modal-styles";
import { cn } from "@/lib/utils";

const SECTION_TITLE_CLASS =
    "text-[16px] font-medium leading-[1.6] text-brand-charcoal pc:text-[17px]";
const ITEM_TITLE_CLASS = "text-[14px] font-medium text-brand-charcoal";

interface SkinTypeModalProps {
    data: SkinTypeData | null;
    onClose: () => void;
    hideTestCTA?: boolean;
}

function FactionPortrait({
    data,
    className,
    imageClassName,
}: {
    data: SkinTypeData;
    className?: string;
    imageClassName?: string;
}) {
    return (
        <div className={cn("relative flex items-center justify-center", className)}>
            <span
                aria-hidden="true"
                className="absolute h-[82%] w-[74%] rounded-[999px] opacity-20"
                style={{ backgroundColor: getFactionAccent(data.ipKey) }}
            />
            <Image
                src={`/images/character/${data.ipKey}/${data.ipKey}_female.webp`}
                alt={`${data.typeName} 形象`}
                width={180}
                height={240}
                className={cn("relative w-auto object-contain", imageClassName)}
            />
        </div>
    );
}

/**
 * SkinTypeModal — 肌智派类型详情弹窗
 * - PC：对齐「用户详情/护肤档案」弹层尺寸（约 1208×736，左侧形象 + 右侧内容滚动）
 * - 移动端：统一 ResponsiveDialog 单列滚动
 */
export function SkinTypeModal({
    data,
    onClose,
    hideTestCTA = false,
}: SkinTypeModalProps) {
    // 退出动画期间保留最后一次内容快照，避免淡出阶段内容清空
    const [lastData, setLastData] = useState<SkinTypeData | null>(null);
    useEffect(() => {
        if (data) setLastData(data);
    }, [data]);
    const renderedData = data ?? lastData;
    return (
        <ResponsiveDialog
            open={Boolean(data)}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={
                renderedData ? (
                    <span className="inline-flex items-center gap-2.5 text-[19px] font-medium tracking-[0.02em]">
                        {createElement(getFactionIcon(renderedData.ipKey), {
                            className: "size-5 shrink-0 text-muted-foreground",
                            strokeWidth: 1.5,
                        })}
                        {renderedData.typeName}
                    </span>
                ) : undefined
            }
            size="4xl"
            className="sm:max-w-[1208px] sm:h-[min(736px,calc(100dvh-3rem))]"
            headerClassName="px-8 py-5 pr-16 md:px-10 md:py-6 md:pr-20"
            bodyClassName="overflow-hidden p-0"
            footer={<div aria-hidden="true" />}
            footerClassName="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 border-0 bg-gradient-to-t from-brand-dialog via-brand-dialog/85 to-transparent px-0 py-0"
        >
            {renderedData && (
                <div className="flex h-full min-h-0">
                    {/* PC 左栏：形象 + 一句话画像（对齐用户详情弹层侧栏） */}
                    <aside className="hidden w-[340px] shrink-0 flex-col items-center justify-center gap-7 border-r border-border/60 bg-[#F7F2E9]/70 px-8 pc:flex">
                        <FactionPortrait
                            data={renderedData}
                            className="h-[300px] w-full"
                            imageClassName="h-[260px] max-w-full"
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

                    {/* 右栏：可滚动详情 */}
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide">
                        <div className="mx-auto w-full max-w-[780px] space-y-7 px-6 pt-6 pb-16 pc:px-12 pc:pt-8 pc:pb-20">
                            {/* 移动端：顶部形象 + 简介 */}
                            <div className="flex flex-col items-center text-center pc:hidden">
                                <FactionPortrait
                            data={renderedData}
                                    className="mb-5 h-56 w-full"
                                    imageClassName="h-56"
                                />
                                <p className={`mx-auto max-w-3xl text-center ${MODAL_BODY_TEXT_CLASS}`}>
                                    {renderedData.m1.intro || renderedData.m1.persona}
                                </p>
                            </div>

                            {/* PC：简介放正文顶部（形象在左栏） */}
                            <p className={`hidden pc:block ${MODAL_BODY_TEXT_CLASS}`}>
                                {renderedData.m1.intro || renderedData.m1.persona}
                            </p>

                            {(renderedData.m5?.advantages?.length ?? 0) > 0 && (
                                <section>
                                    <div className="rounded-[22px] bg-[#F5F1EA] p-6 md:p-7">
                                        <h3 className={`mb-3 ${SECTION_TITLE_CLASS}`}>
                                            {renderedData.m5?.title || "优势高光"}
                                        </h3>
                                        <div className="divide-y divide-brand-charcoal/[0.08]">
                                            {renderedData.m5!.advantages.map((advantage, index) => (
                                                <div
                                                    key={index}
                                                    className="flex gap-3.5 py-4"
                                                >
                                                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-card/70 text-[12px] font-medium text-muted-foreground tabular-nums">
                                                        {String(index + 1).padStart(2, "0")}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <h4 className={ITEM_TITLE_CLASS}>
                                                            {advantage.title}
                                                        </h4>
                                                        <p className={`mt-1 ${MODAL_BODY_TEXT_CLASS}`}>
                                                            {advantage.content}
                                                        </p>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </section>
                            )}

                            {(renderedData.m4?.morning || renderedData.m4?.night) && (
                                <section>
                                    <h3 className={`mb-4 ${SECTION_TITLE_CLASS}`}>
                                        {renderedData.m4?.title || "我们建议的护肤日常"}
                                    </h3>
                                    <div className="space-y-4">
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
                                                <div
                                                    key={item.key}
                                                    className="flex gap-3.5"
                                                >
                                                    <item.Icon
                                                        aria-hidden="true"
                                                        strokeWidth={1.5}
                                                        className="mt-1 size-5 shrink-0 text-muted-foreground"
                                                    />
                                                    <p className={MODAL_BODY_TEXT_CLASS}>
                                                        {item.content}
                                                    </p>
                                                </div>
                                            ) : null,
                                        )}
                                    </div>
                                    {renderedData.m4?.note && (
                                        <p className={`mt-3 ${MODAL_BODY_TEXT_CLASS}`}>
                                            {renderedData.m4.note}
                                        </p>
                                    )}
                                </section>
                            )}

                            {renderedData.m7 && (
                                <section>
                                    <div className="rounded-[22px] bg-[#F5F1EA] p-6 md:p-7">
                                        <h3 className={`mb-4 ${SECTION_TITLE_CLASS}`}>
                                            {renderedData.m7.title ||
                                                `${renderedData.typeName}的精准护肤公式`}
                                        </h3>
                                        {renderedData.m7.formulaCore && (
                                            <div className="mb-3 flex flex-wrap gap-2">
                                                {renderedData.m7.formulaCore
                                                    .split(/\s*[·・]\s*/)
                                                    .filter(Boolean)
                                                    .map((keyword) => (
                                                        <Badge
                                                            key={keyword}
                                                            variant="outline"
                                                        >
                                                            {keyword}
                                                        </Badge>
                                                    ))}
                                            </div>
                                        )}
                                        <div className="divide-y divide-brand-charcoal/[0.08]">
                                            {(renderedData.m7.suggestions ?? []).map(
                                                (suggestion, index) => (
                                                    <div
                                                        key={index}
                                                        className="py-4"
                                                    >
                                                        <div className="mb-2 flex items-baseline gap-3">
                                                            <span className="text-[16px] font-light text-muted-foreground/40 tabular-nums">
                                                                {String(index + 1).padStart(2, "0")}
                                                            </span>
                                                            <h4 className={ITEM_TITLE_CLASS}>
                                                                {suggestion.title}
                                                            </h4>
                                                        </div>
                                                        <p className={`pl-9 ${MODAL_BODY_TEXT_CLASS}`}>
                                                            {suggestion.content}
                                                        </p>
                                                    </div>
                                                ),
                                            )}
                                        </div>
                                        {renderedData.m7.onlyOneSet && (
                                            <div className="mt-3 border-l-2 border-brand-bronze/30 pl-4">
                                                <Badge
                                                    variant="secondary"
                                                    className="mb-2"
                                                >
                                                    参考护理组合
                                                </Badge>
                                                <p className={MODAL_BODY_TEXT_CLASS}>
                                                    {renderedData.m7.onlyOneSet}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </section>
                            )}

                            {!hideTestCTA && (
                                <div className="flex justify-center pb-2">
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
