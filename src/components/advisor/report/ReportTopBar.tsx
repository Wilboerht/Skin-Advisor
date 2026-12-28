"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
    CircleHelp,
    CircleUserRound,
    Globe,
    House,
    RotateCcw,
    ShieldCheck,
    Sparkles,
} from "lucide-react";
import { TopBarShell, type TopBarMenuEntry } from "@/components/website/TopBarShell";
import { useLegalDocModal } from "@/components/website/LegalDocModalContext";
import { useFaqModal } from "@/components/website/FaqModalContext";
import UserBadge from "@/components/advisor/UserBadge";
import { useLazyOpen } from "@/hooks/use-lazy-open";
import { ModalLoadingOverlay } from "@/components/ui/Spinner";

const AccountModal = dynamic(
    () => import("@/components/website/AccountModal").then((mod) => mod.AccountModal),
    { ssr: false, loading: () => <ModalLoadingOverlay label="正在打开账户..." /> },
);

/**
 * 报告专用顶栏（设计稿 8–15）：
 * 蓝色汉堡块 + 居中 NIHPLOD + 右侧用户头像/昵称（PC）。
 */
export function ReportTopBar({ onReTest }: { onReTest?: () => void } = {}) {
    const { openLegalDoc } = useLegalDocModal();
    const { openFaq } = useFaqModal();
    const [showAccount, setShowAccount] = useState(false);
    const shouldRenderAccount = useLazyOpen(showAccount);
    const iconClass = "h-4 w-4 text-foreground/75";

    const menuItems: TopBarMenuEntry[] = [
        {
            kind: "button",
            key: "account",
            label: "我的账户",
            icon: <CircleUserRound className={iconClass} strokeWidth={1.75} />,
            onClick: () => setShowAccount(true),
            ariaHasPopup: true,
        },
        {
            kind: "button",
            key: "report-faq",
            label: "常见问题",
            icon: <CircleHelp className={iconClass} strokeWidth={1.75} />,
            onClick: openFaq,
            ariaHasPopup: true,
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
            kind: "link",
            key: "return-home",
            label: "返回首页",
            icon: <House className={iconClass} strokeWidth={1.75} />,
            href: "/",
        },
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
            key: "back-home",
            label: "中国官网",
            icon: <Globe className={iconClass} strokeWidth={1.75} />,
            href: "https://nihplod.cn",
            external: true,
        },
    ];

    return (
        <>
            <TopBarShell
                variant="report"
                menuItems={menuItems}
                menuAriaLabel="报告菜单"
                menuId="report-site-menu"
                rightSlot={
                    <>
                        <Link
                            href="/"
                            aria-label="回到首页"
                            title="回到首页"
                            className="inline-flex h-16 w-14 shrink-0 items-center justify-center text-brand-charcoal/75 transition-colors hover:bg-brand-charcoal/[0.04] hover:text-brand-charcoal active:bg-brand-charcoal/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:h-10 pc:w-10 pc:rounded-full pc:hover:bg-brand-charcoal/[0.05] pc:active:bg-brand-charcoal/[0.08]"
                        >
                            <House className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
                        </Link>
                        {/* 用户头像/昵称区仅桌面端展示（原顶栏口径），移动端保留右侧首页按钮 */}
                        <div className="hidden pc:flex">
                            <UserBadge large />
                        </div>
                    </>
                }
            />
            {shouldRenderAccount && (
                <AccountModal
                    isOpen={showAccount}
                    initialTab="profile"
                    onClose={() => setShowAccount(false)}
                />
            )}
        </>
    );
}
