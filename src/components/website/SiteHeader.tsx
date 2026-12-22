"use client";

import {
    CircleHelp,
    Crown,
    FileText,
    Gift,
    House,
    LogOut,
    NotebookPen,
    ShieldCheck,
    Sparkles,
} from "lucide-react";
import { TopBarShell, type TopBarMenuEntry, type TopBarVariant } from "./TopBarShell";
import { useLegalDocModal } from "@/components/website/LegalDocModalContext";
import type { AccountTab } from "@/lib/account-tab";

interface SiteHeaderProps {
    onOpenAccount: (tab?: AccountTab) => void;
    onOpenFaq: () => void;
    onOpenSkinTypes: () => void;
    onOpenGift?: () => void;
    onExit?: () => void;
    exitDisabled?: boolean;
    /** home：PC 居中 NIHPLOD；flow：PC 居中肌智派 + 右侧 NIHPLOD */
    variant?: Extract<TopBarVariant, "home" | "flow">;
}

const iconClass = "h-4 w-4 text-foreground/75";

export function SiteHeader({
    onOpenAccount,
    onOpenFaq,
    onOpenSkinTypes,
    onOpenGift,
    onExit,
    exitDisabled = false,
    variant = "flow",
}: SiteHeaderProps) {
    const { openLegalDoc } = useLegalDocModal();

    const menuItems: TopBarMenuEntry[] = [
        ...(onOpenGift
            ? [
                  {
                      kind: "button" as const,
                      key: "gift",
                      label: "测肤分享赢好礼",
                      description: "分享测肤海报，赢取专属好礼",
                      icon: <Gift className={iconClass} strokeWidth={1.75} />,
                      onClick: onOpenGift,
                      ariaHasPopup: true,
                  },
              ]
            : []),
        {
            kind: "button",
            key: "skin-types",
            label: "了解肌智派",
            description: "认识肤质派系与护肤理念",
            icon: <Sparkles className={iconClass} strokeWidth={1.75} />,
            onClick: onOpenSkinTypes,
            ariaHasPopup: true,
        },
        {
            kind: "button",
            key: "diary",
            label: "护肤档案",
            description: "每日打卡、肌肤趋势与测肤记录",
            icon: <NotebookPen className={iconClass} strokeWidth={1.75} />,
            onClick: () => onOpenAccount("diary"),
            ariaHasPopup: true,
        },
        {
            kind: "button",
            key: "vip",
            label: "会员中心",
            description: "等级权益、积分商城与专属顾问",
            icon: <Crown className={iconClass} strokeWidth={1.75} />,
            onClick: () => onOpenAccount("vip"),
            ariaHasPopup: true,
        },
        {
            kind: "button",
            key: "faq",
            label: "常见问题",
            description: "测肤、账户与积分兑换说明",
            icon: <CircleHelp className={iconClass} strokeWidth={1.75} />,
            onClick: onOpenFaq,
            ariaHasPopup: true,
        },
        ...(onExit
            ? [
                  {
                      kind: "button" as const,
                      key: "exit",
                      label: "退出测评",
                      description: "结束当前测肤流程",
                      icon: <LogOut className={iconClass} strokeWidth={1.75} />,
                      onClick: onExit,
                      disabled: exitDisabled,
                  },
              ]
            : []),
        { kind: "divider", key: "divider-legal" },
        {
            kind: "button",
            key: "privacy",
            label: "隐私政策",
            icon: <ShieldCheck className={iconClass} strokeWidth={1.75} />,
            onClick: () => openLegalDoc("privacy"),
            ariaHasPopup: true,
        },
        {
            kind: "button",
            key: "terms",
            label: "服务条款",
            icon: <FileText className={iconClass} strokeWidth={1.75} />,
            onClick: () => openLegalDoc("terms"),
            ariaHasPopup: true,
        },
        { kind: "divider", key: "divider-home" },
        {
            kind: "link",
            key: "back-home",
            label: "返回 NIHPLOD 中国官网",
            icon: <House className={iconClass} strokeWidth={1.75} />,
            href: "https://nihplod.cn",
            external: true,
        },
    ];

    return (
        <TopBarShell
            variant={variant}
            menuItems={menuItems}
            menuAriaLabel="站点菜单"
            menuId="site-menu"
            onOpenAccount={onOpenAccount}
        />
    );
}
