"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { skinTypes, routeOrder, type SkinTypeData } from "@/lib/result-content";
import { FACTION_SHOWCASE_ORDER } from "@/config/faction-traits";
import { SkinTypesClient } from "@/components/website/SkinTypesClient";
import { SkinTypesMobileList } from "@/components/website/SkinTypesMobileList";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { useIsDesktop } from "@/hooks/useMediaQuery";

interface SkinTypesModalProps {
    isOpen: boolean;
    onClose: () => void;
    /** 分析等待期复用时置 true：隐藏测一测 / 开始测肤 CTA */
    hideTestCTA?: boolean;
    /** 提供时底部 CTA 直接触发测肤流程；否则回退为跳转首页 */
    onStartTest?: () => void;
}

const orderedTypes = routeOrder
    .map((route) => skinTypes.find((type) => type.route === route))
    .filter((type): type is SkinTypeData => Boolean(type));

/** 设计稿首屏为守护派：按画像数据顺序重排（仅 PC 沉浸形态使用） */
const showcaseTypes = FACTION_SHOWCASE_ORDER
    .map((ipKey) => orderedTypes.find((type) => type.ipKey === ipKey))
    .filter((type): type is SkinTypeData => Boolean(type));

/**
 * SkinTypesModal — 肌智派类型总览弹窗
 * - PC：设计稿 1.5 沉浸式弹层（白色大标题 + 中央大卡轮播 + 箭头/圆点）
 * - 移动/平板：统一 ResponsiveDialog（列表 / 紧凑轮播）
 */
export function SkinTypesModal({
    isOpen,
    onClose,
    hideTestCTA = false,
    onStartTest,
}: SkinTypesModalProps) {
    const isDesktop = useIsDesktop();
    const mobileCtaClass =
        "group inline-flex h-12 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-brand-bronze/25 bg-gradient-to-r from-[#F1E7D8] to-[#E5D3BB] px-6 text-[15px] font-medium tracking-[0.04em] text-brand-bronze-dark shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_1px_2px_rgba(111,90,65,0.12)] transition-[background-color,transform,box-shadow] hover:from-[#F4EBDE] hover:to-[#EBDFCE] active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/40 focus-visible:ring-offset-2";

    const typesForDialog = useMemo(
        () => (isDesktop ? showcaseTypes : orderedTypes),
        [isDesktop],
    );

    if (isDesktop) {
        return (
            <ShowcaseDialog
                open={isOpen}
                onOpenChange={(open) => {
                    if (!open) onClose();
                }}
                title="派系速览"
                subtitle="肌因觉醒 智成一派"
                bare
                cardWidth={1750}
                paddingTop={150}
                contentGapClassName="gap-[clamp(48px,6.3vh,68px)]"
                titleClassName="text-[clamp(28px,min(2.19vw,3.89vh),42px)]"
                subtitleClassName="text-[clamp(16px,min(1.45vw,1.85vh),20px)]"
                className="px-4 sm:px-6"
            >
                <SkinTypesClient
                    types={typesForDialog}
                    hideTestCTA={hideTestCTA}
                    variant="showcase"
                />
            </ShowcaseDialog>
        );
    }

    return (
        <ResponsiveDialog
            open={isOpen}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title="派系速览"
            description="肌因觉醒 智成一派"
            size="4xl"
            className="sm:max-w-[1100px]"
            bodyClassName="px-6 pb-3 pt-3.5"
            footer={
                hideTestCTA ? undefined : onStartTest ? (
                    <button
                        type="button"
                        onClick={() => {
                            onClose();
                            onStartTest();
                        }}
                        className={mobileCtaClass}
                    >
                        测一测我的派系
                        <ArrowRight
                            className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
                            strokeWidth={1.9}
                        />
                    </button>
                ) : (
                    <Link href="/" onClick={onClose} className={mobileCtaClass}>
                        测一测我的派系
                        <ArrowRight
                            className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
                            strokeWidth={1.9}
                        />
                    </Link>
                )
            }
            footerClassName="border-t border-border/60 px-6 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] pt-3.5"
        >
            <div className="md:hidden [&_ul>li:first-child>button]:pt-0">
                <SkinTypesMobileList
                    types={orderedTypes}
                    hideTestCTA={hideTestCTA}
                    onStartTest={
                        onStartTest
                            ? () => {
                                  onClose();
                                  onStartTest();
                              }
                            : undefined
                    }
                />
            </div>
            <div className="hidden md:block">
                <SkinTypesClient
                    types={orderedTypes}
                    hideTestCTA={hideTestCTA}
                    variant="compact"
                />
            </div>
        </ResponsiveDialog>
    );
}
