"use client";

import { useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { ChevronLeft } from "lucide-react";
import { SiteHeader } from "@/components/website/SiteHeader";
import { Progress } from "@/components/ui/progress";
import { useLazyOpen } from "@/hooks/use-lazy-open";
import { useLegalDocModal } from "@/components/website/LegalDocModalContext";
import { FOOTER_LINK_CLASS, FOOTER_TEXT_CLASS } from "@/components/website/footer-styles";
import type { AccountTab } from "@/lib/account-tab";
import { cn } from "@/lib/utils";

const AccountModal = dynamic(
    () => import("@/components/website/AccountModal").then((mod) => mod.AccountModal),
    { ssr: false },
);
const FaqModal = dynamic(
    () => import("@/components/website/FaqModal").then((mod) => mod.FaqModal),
    { ssr: false },
);
const SkinTypesModal = dynamic(
    () => import("@/components/website/SkinTypesModal").then((mod) => mod.SkinTypesModal),
    { ssr: false },
);

interface FlowBack {
    label?: string;
    onClick: () => void;
}

interface FlowProgress {
    current: number;
    total: number;
}

interface FlowChromeProps {
    children: ReactNode;
    back?: FlowBack | null;
    progress?: FlowProgress | null;
    onExit?: () => void;
    exitDisabled?: boolean;
    showFooter?: boolean;
    className?: string;
}

function FlowFooter({ onOpenFaq }: { onOpenFaq: () => void }) {
    const { openLegalDoc } = useLegalDocModal();
    const linkClass =
        `cursor-pointer rounded-sm ${FOOTER_LINK_CLASS} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`;

    return (
        <footer className={`hidden shrink-0 items-center justify-center gap-x-3 px-4 pt-[18px] pb-[calc(18px+env(safe-area-inset-bottom,0px))] sm:flex pc:pt-4 pc:pb-[calc(16px+env(safe-area-inset-bottom,0px))] ${FOOTER_TEXT_CLASS}`}>
            <button type="button" onClick={() => openLegalDoc("privacy")} aria-haspopup="dialog" className={linkClass}>
                隐私政策
            </button>
            <span aria-hidden="true" className="select-none text-muted-foreground/50">|</span>
            <button type="button" onClick={() => openLegalDoc("terms")} aria-haspopup="dialog" className={linkClass}>
                服务条款
            </button>
            <span aria-hidden="true" className="select-none text-muted-foreground/50">|</span>
            <button type="button" onClick={onOpenFaq} aria-haspopup="dialog" className={linkClass}>
                常见问题
            </button>
            <span aria-hidden="true" className="select-none text-muted-foreground/50">|</span>
            <p suppressHydrationWarning className="m-0">
                &copy; {new Date().getFullYear()} NIHPLOD. All Rights Reserved.
            </p>
        </footer>
    );
}

function FlowTopRow({
    back,
    progress,
}: {
    back?: FlowBack | null;
    progress?: FlowProgress | null;
}) {
    const backButton = back ? (
        <button
            type="button"
            onClick={back.onClick}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-sm text-sm font-normal text-brand-ink-soft transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
            {back.label ?? "上一题"}
        </button>
    ) : null;

    if (!progress) {
        return back ? (
            <div className="pointer-events-none absolute inset-x-0 top-[calc(64px+env(safe-area-inset-top,0px))] z-30 pc:top-[calc(100px+env(safe-area-inset-top,0px))]">
                <div className="px-6 pt-4 pb-2 md:px-12 pc:pt-12 pointer-events-auto">
                    {backButton}
                </div>
            </div>
        ) : null;
    }

    const value = Math.min(100, ((progress.current + 0.5) / Math.max(progress.total, 1)) * 100);

    return (
        <div className="shrink-0 px-4 pt-5 pb-2 md:px-12 pc:px-[100px] pc:pt-11">
            <div className="flex items-center gap-3 pc:grid pc:grid-cols-[200px_minmax(0,1fr)_200px] pc:gap-0">
                <div className="pc:justify-self-start">{backButton}</div>
                <div className="flex min-w-0 flex-1 items-center gap-3 pc:mx-auto pc:w-full pc:max-w-[1000px] pc:gap-6">
                    <Progress
                        value={value}
                        aria-label={`第 ${progress.current} 题，共 ${progress.total} 题`}
                        className="h-1 flex-1 bg-selected"
                        indicatorClassName="bg-progress"
                    />
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-hidden="true">
                        {progress.current} / {progress.total}
                    </span>
                </div>
                <span className="hidden pc:block" aria-hidden="true" />
            </div>
        </div>
    );
}

export function FlowChrome({
    children,
    back,
    progress,
    onExit,
    exitDisabled,
    showFooter = true,
    className,
}: FlowChromeProps) {
    const [showAccount, setShowAccount] = useState(false);
    const [accountInitialTab, setAccountInitialTab] = useState<AccountTab>("profile");
    const [showFaq, setShowFaq] = useState(false);
    const [showSkinTypes, setShowSkinTypes] = useState(false);
    const shouldRenderAccount = useLazyOpen(showAccount);
    const shouldRenderFaq = useLazyOpen(showFaq);
    const shouldRenderSkinTypes = useLazyOpen(showSkinTypes);

    return (
        <div
            className={cn(
                "pointer-events-auto fixed inset-0 z-0 flex flex-col overflow-hidden bg-background text-foreground",
                className,
            )}
        >
            <SiteHeader
                onOpenAccount={(tab = "profile") => {
                    setAccountInitialTab(tab);
                    setShowAccount(true);
                }}
                onOpenFaq={() => setShowFaq(true)}
                onOpenSkinTypes={() => setShowSkinTypes(true)}
                onExit={onExit}
                exitDisabled={exitDisabled}
            />

            <div className="flex min-h-0 flex-1 flex-col pt-[calc(64px+env(safe-area-inset-top,0px))] pc:pt-[calc(100px+env(safe-area-inset-top,0px))]">
                {(back || progress) && <FlowTopRow back={back} progress={progress} />}
                <div className="flex min-h-0 flex-1 flex-col">{children}</div>
                {showFooter && <FlowFooter onOpenFaq={() => setShowFaq(true)} />}
            </div>

            {shouldRenderAccount && (
                <AccountModal
                    isOpen={showAccount}
                    initialTab={accountInitialTab}
                    onClose={() => setShowAccount(false)}
                />
            )}
            {shouldRenderFaq && (
                <FaqModal isOpen={showFaq} onClose={() => setShowFaq(false)} />
            )}
            {shouldRenderSkinTypes && (
                <SkinTypesModal isOpen={showSkinTypes} onClose={() => setShowSkinTypes(false)} />
            )}
        </div>
    );
}
