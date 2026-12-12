"use client";

import Image from "next/image";
import Link from "next/link";
import { createElement } from "react";
import { ArrowRight, MoonStar, Sunrise } from "lucide-react";
import type { SkinTypeData } from "@/lib/result-content";
import {
    getFactionAccent,
    getFactionIcon,
} from "@/components/website/faction-icons";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { Badge } from "@/components/ui/Badge";
import { buttonVariants } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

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
    return (
        <ResponsiveDialog
            open={Boolean(data)}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={
                data ? (
                    <span className="inline-flex items-center gap-2.5 text-[19px] font-medium tracking-[0.02em]">
                        {createElement(getFactionIcon(data.ipKey), {
                            className: "size-5 shrink-0 text-muted-foreground",
                            strokeWidth: 1.5,
                        })}
                        {data.typeName}
                    </span>
                ) : undefined
            }
            size="4xl"
            className="sm:max-w-[1208px] sm:h-[min(736px,calc(100dvh-3rem))]"
            headerClassName="px-8 py-5 pr-16 md:px-10 md:py-6 md:pr-20"
            bodyClassName="overflow-hidden p-0"
        >
            {data && (
                <div className="flex h-full min-h-0">
                    {/* PC 左栏：形象 + 一句话画像（对齐用户详情弹层侧栏） */}
                    <aside className="hidden w-[340px] shrink-0 flex-col items-center justify-center gap-7 border-r border-border/60 bg-[#F7F2E9]/70 px-8 pc:flex">
                        <FactionPortrait
                            data={data}
                            className="h-[300px] w-full"
                            imageClassName="h-[260px] max-w-full"
                        />
                        <div className="text-center">
                            <p className="text-[20px] font-medium tracking-[0.02em] text-brand-primary">
                                {data.typeName}
                            </p>
                            <p className="mt-3 max-w-[250px] text-[13px] font-light leading-[1.8] text-muted-foreground">
                                {data.m1.persona}
                            </p>
                        </div>
                    </aside>

                    {/* 右栏：可滚动详情 */}
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                        <div className="mx-auto w-full max-w-[780px] space-y-8 px-6 py-6 pc:px-12 pc:py-10">
                            {/* 移动端：顶部形象 + 简介 */}
                            <div className="flex flex-col items-center text-center pc:hidden">
                                <FactionPortrait
                                    data={data}
                                    className="mb-5 h-56 w-full"
                                    imageClassName="h-56"
                                />
                                <p className="mx-auto max-w-3xl text-sm leading-relaxed text-muted-foreground">
                                    {data.m1.intro || data.m1.persona}
                                </p>
                            </div>

                            {/* PC：简介放正文顶部（形象在左栏） */}
                            <p className="hidden text-sm leading-[1.9] text-muted-foreground pc:block">
                                {data.m1.intro || data.m1.persona}
                            </p>

                            {(data.m5?.advantages?.length ?? 0) > 0 && (
                                <section>
                                    <div className="rounded-[22px] bg-[#F5F1EA] p-6 md:p-8">
                                        <h3 className="mb-3 text-base font-semibold md:text-lg">
                                            {data.m5?.title || "优势高光"}
                                        </h3>
                                        <div className="divide-y divide-brand-charcoal/[0.08]">
                                            {data.m5!.advantages.map((advantage, index) => (
                                                <div
                                                    key={index}
                                                    className="flex gap-3.5 py-4"
                                                >
                                                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-card/70 text-xs font-medium text-muted-foreground">
                                                        {String(index + 1).padStart(2, "0")}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <h4 className="text-sm font-medium">
                                                            {advantage.title}
                                                        </h4>
                                                        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                                                            {advantage.content}
                                                        </p>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </section>
                            )}

                            {(data.m4?.morning || data.m4?.night) && (
                                <section>
                                    <h3 className="mb-4 text-base font-semibold md:text-lg">
                                        {data.m4?.title || "我们建议的护肤日常"}
                                    </h3>
                                    <div className="space-y-4">
                                        {[
                                            {
                                                key: "morning",
                                                content: data.m4?.morning,
                                                Icon: Sunrise,
                                            },
                                            {
                                                key: "night",
                                                content: data.m4?.night,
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
                                                        className="mt-0.5 size-6 shrink-0 text-muted-foreground"
                                                    />
                                                    <p className="text-sm leading-relaxed text-muted-foreground">
                                                        {item.content}
                                                    </p>
                                                </div>
                                            ) : null,
                                        )}
                                    </div>
                                    {data.m4?.note && (
                                        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                            {data.m4.note}
                                        </p>
                                    )}
                                </section>
                            )}

                            {data.m7 && (
                                <section>
                                    <div className="rounded-[22px] bg-[#F5F1EA] p-6 md:p-8">
                                        <h3 className="mb-4 text-base font-semibold md:text-lg">
                                            {data.m7.title ||
                                                `${data.typeName}的精准护肤公式`}
                                        </h3>
                                        {data.m7.formulaCore && (
                                            <div className="mb-3 flex flex-wrap gap-2">
                                                {data.m7.formulaCore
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
                                            {(data.m7.suggestions ?? []).map(
                                                (suggestion, index) => (
                                                    <div
                                                        key={index}
                                                        className="py-4"
                                                    >
                                                        <div className="mb-2 flex items-baseline gap-3">
                                                            <span className="text-xl font-light text-muted-foreground/40">
                                                                {String(index + 1).padStart(2, "0")}
                                                            </span>
                                                            <h4 className="text-sm font-medium">
                                                                {suggestion.title}
                                                            </h4>
                                                        </div>
                                                        <p className="pl-9 text-sm leading-relaxed text-muted-foreground">
                                                            {suggestion.content}
                                                        </p>
                                                    </div>
                                                ),
                                            )}
                                        </div>
                                        {data.m7.onlyOneSet && (
                                            <div className="mt-3 border-l-2 border-brand-bronze/30 pl-4">
                                                <Badge
                                                    variant="secondary"
                                                    className="mb-2"
                                                >
                                                    参考护理组合
                                                </Badge>
                                                <p className="text-sm leading-relaxed">
                                                    {data.m7.onlyOneSet}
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
                                        className={buttonVariants({
                                            variant: "outline",
                                            size: "lg",
                                        })}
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
