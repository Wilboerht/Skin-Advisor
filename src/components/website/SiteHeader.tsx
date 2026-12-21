"use client";

import {
    CircleHelp,
    FileText,
    Gift,
    House,
    LogOut,
    ShieldCheck,
    Sparkles,
} from "lucide-react";
import { TopBarShell, type TopBarMenuEntry, type TopBarVariant } from "./TopBarShell";
import { useLegalDocModal } from "@/components/website/LegalDocModalContext";

interface SiteHeaderProps {
    onOpenAccount: () => void;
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
                      hint: "分享测肤海报，赢取好礼",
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
            hint: "了解肌肤派系与护理理念",
            icon: <Sparkles className={iconClass} strokeWidth={1.75} />,
            onClick: onOpenSkinTypes,
            ariaHasPopup: true,
        },
        {
            kind: "button",
            key: "faq",
            label: "常见问题",
            hint: "测肤、会员与使用常见疑问",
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
                      hint: "结束当前测评流程",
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
