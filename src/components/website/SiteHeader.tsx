"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import {
    CircleHelp,
    CircleUserRound,
    House,
    LogOut,
    Sparkles,
    X,
} from "lucide-react";

interface SiteHeaderProps {
    onOpenAccount: () => void;
    onOpenFaq: () => void;
    onOpenSkinTypes: () => void;
    onExit?: () => void;
    exitDisabled?: boolean;
}

export function SiteHeader({
    onOpenAccount,
    onOpenFaq,
    onOpenSkinTypes,
    onExit,
    exitDisabled = false,
}: SiteHeaderProps) {
    const [showMenu, setShowMenu] = useState(false);
    const menuButtonRef = useRef<HTMLButtonElement>(null);
    const prefersReducedMotion = useReducedMotion();

    useEffect(() => {
        if (!showMenu) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            setShowMenu(false);
            menuButtonRef.current?.focus({ preventScroll: true });
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [showMenu]);

    const closeMenuWithFocus = () => {
        setShowMenu(false);
        menuButtonRef.current?.focus({ preventScroll: true });
    };

    const handleMenuAction = (action: () => void) => {
        closeMenuWithFocus();
        action();
    };

    return (
        <header className="fixed inset-x-0 top-0 z-40 bg-brand-header pt-[env(safe-area-inset-top,0px)]">
            <div className="relative flex items-center">
                <div className="flex items-center">
                    <button
                        type="button"
                        ref={menuButtonRef}
                        onClick={() => setShowMenu((v) => !v)}
                        aria-label={showMenu ? "关闭菜单" : "打开菜单"}
                        aria-expanded={showMenu}
                        aria-controls="site-menu"
                        className="relative z-50 flex h-16 w-14 cursor-pointer touch-manipulation items-center justify-center bg-transparent text-brand-charcoal transition-colors hover:bg-brand-charcoal/[0.04] active:bg-brand-charcoal/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:h-[100px] pc:w-[264px] pc:bg-brand-azure pc:text-white pc:hover:bg-brand-azure/90 pc:active:bg-brand-azure/80 pc:focus-visible:ring-white"
                    >
                        {showMenu ? (
                            <X className="h-6 w-6 pc:h-7 pc:w-7" strokeWidth={1.8} />
                        ) : (
                            <span className="flex flex-col items-center gap-[5px] pc:gap-2">
                                <span className="h-0.5 w-6 rounded-full bg-current pc:h-[4.5px] pc:w-11" />
                                <span className="h-0.5 w-6 rounded-full bg-current pc:h-[4.5px] pc:w-11" />
                                <span className="h-0.5 w-6 rounded-full bg-current pc:h-[4.5px] pc:w-11" />
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={onOpenAccount}
                        aria-label="打开我的账户"
                        aria-haspopup="dialog"
                        className="relative z-50 hidden h-[100px] w-[120px] cursor-pointer items-center justify-center text-brand-charcoal/75 transition-colors hover:bg-brand-charcoal/[0.04] hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:flex"
                    >
                        <CircleUserRound className="h-7 w-7" strokeWidth={1.5} />
                    </button>
                </div>

                <Link
                    href="/"
                    aria-label="回到首页"
                    className="absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/60 pc:inline-flex"
                    onClick={() => setShowMenu(false)}
                >
                    <Image
                        src="/images/jzp-eyebrow.png"
                        alt="肌智派"
                        width={256}
                        height={156}
                        sizes="106px"
                        className="h-16 w-auto object-contain"
                        priority
                    />
                </Link>

                <div className="ml-auto hidden items-center pr-12 pc:flex">
                    <Image
                        src="/NIHPLOD-logo.svg"
                        alt="NIHPLOD"
                        width={128}
                        height={36}
                        sizes="128px"
                        className="h-9 w-auto object-contain"
                        priority
                    />
                </div>

                <Link
                    href="/"
                    aria-label="回到首页"
                    className="absolute left-1/2 top-1/2 z-40 inline-flex -translate-x-1/2 -translate-y-1/2 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/60 pc:hidden"
                    onClick={() => setShowMenu(false)}
                >
                    <Image
                        src="/NIHPLOD-logo.svg"
                        alt="NIHPLOD"
                        width={120}
                        height={30}
                        sizes="120px"
                        className="h-7 w-auto object-contain"
                        priority
                    />
                </Link>
                <button
                    type="button"
                    onClick={onOpenAccount}
                    aria-label="打开我的账户"
                    aria-haspopup="dialog"
                    className="absolute right-0 top-0 z-50 flex h-16 w-14 cursor-pointer items-center justify-center text-brand-charcoal/75 transition-colors hover:bg-brand-charcoal/[0.04] hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:hidden"
                >
                    <CircleUserRound className="h-6 w-6" strokeWidth={1.5} />
                </button>

                <AnimatePresence>
                    {showMenu && (
                        <m.div
                            key="menu-backdrop"
                            aria-hidden="true"
                            className="fixed inset-0 z-40 cursor-default"
                            onClick={() => setShowMenu(false)}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: prefersReducedMotion ? 0 : 0.15 }}
                        />
                    )}
                    {showMenu && (
                        <m.div
                            key="menu-panel"
                            id="site-menu"
                            className="absolute inset-x-0 top-full z-50 origin-top rounded-b-[24px] border-b border-border bg-card p-2 shadow-card pc:inset-x-auto pc:left-0 pc:w-60 pc:origin-top-left pc:rounded-bl-none pc:rounded-br-2xl pc:border-r"
                            initial={{ opacity: 0, y: -6, scale: 0.97 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -6, scale: 0.97 }}
                            transition={
                                prefersReducedMotion
                                    ? { duration: 0 }
                                    : { duration: 0.18, ease: "easeOut" }
                            }
                        >
                            <button
                                type="button"
                                onClick={() => handleMenuAction(onOpenFaq)}
                                aria-haspopup="dialog"
                                className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none"
                            >
                                <CircleHelp className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                常见问题
                            </button>
                            <button
                                type="button"
                                onClick={() => handleMenuAction(onOpenSkinTypes)}
                                aria-haspopup="dialog"
                                className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none"
                            >
                                <Sparkles className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                了解肌智派
                            </button>
                            {onExit && (
                                <button
                                    type="button"
                                    onClick={() => handleMenuAction(onExit)}
                                    disabled={exitDisabled}
                                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    <LogOut className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                    退出测评
                                </button>
                            )}
                            <div aria-hidden="true" className="mx-3 my-1.5 border-t border-black/[0.06]" />
                            <a
                                href="https://nihplod.cn"
                                onClick={() => setShowMenu(false)}
                                className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none"
                            >
                                <House className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                返回 NIHPLOD
                            </a>
                        </m.div>
                    )}
                </AnimatePresence>
            </div>
        </header>
    );
}
