"use client";

import { useMemo } from "react";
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
}: SkinTypesModalProps) {
    const isDesktop = useIsDesktop();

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
            footer={
                <p
                    suppressHydrationWarning
                    className="w-full text-center text-xs text-muted-foreground"
                >
                    &copy; {new Date().getFullYear()} NIHPLOD. All Rights
                    Reserved.
                </p>
            }
            footerClassName="justify-center"
        >
            <div className="md:hidden">
                <SkinTypesMobileList
                    types={orderedTypes}
                    hideTestCTA={hideTestCTA}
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
