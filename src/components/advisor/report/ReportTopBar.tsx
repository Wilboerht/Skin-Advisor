"use client";

import {
    CircleHelp,
    CircleUserRound,
    House,
    RotateCcw,
    ShieldCheck,
    Sparkles,
} from "lucide-react";
import { TopBarShell, type TopBarMenuEntry } from "@/components/website/TopBarShell";
import { useLegalDocModal } from "@/components/website/LegalDocModalContext";
import UserBadge from "@/components/advisor/UserBadge";

/**
 * 报告专用顶栏（设计稿 8–15）：
 * 蓝色汉堡块 + 居中 NIHPLOD + 右侧用户头像/昵称（PC）。
 */
export function ReportTopBar({ onReTest }: { onReTest?: () => void } = {}) {
    const { openLegalDoc } = useLegalDocModal();
    const iconClass = "h-4 w-4 text-foreground/75";

    const menuItems: TopBarMenuEntry[] = [
        {
            kind: "link",
            key: "account",
            label: "我的账户",
            icon: <CircleUserRound className={iconClass} strokeWidth={1.75} />,
            href: "/account",
        },
        {
            kind: "link",
            key: "faq",
            label: "常见问题",
            icon: <CircleHelp className={iconClass} strokeWidth={1.75} />,
            href: "/faq",
        },
        ...(onReTest
            ? [
                  {
                      kind: "button" as const,
                      key: "retest",
                      label: "重新测试",
                      icon: <RotateCcw className={iconClass} strokeWidth={1.75} />,
                      onClick: onReTest,
                  },
              ]
            : []),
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
            icon: <Sparkles className={iconClass} strokeWidth={1.75} />,
            onClick: () => openLegalDoc("terms"),
            ariaHasPopup: true,
        },
        { kind: "divider", key: "divider" },
        {
            kind: "link",
            key: "home",
            label: "返回首页",
            icon: <House className={iconClass} strokeWidth={1.75} />,
            href: "/",
        },
    ];

    return (
        <TopBarShell
            variant="report"
            menuItems={menuItems}
            menuAriaLabel="报告菜单"
            menuId="report-site-menu"
            rightSlot={<UserBadge large />}
        />
    );
}
