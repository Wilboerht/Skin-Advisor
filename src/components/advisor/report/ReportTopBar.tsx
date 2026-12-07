"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import {
    CircleHelp,
    CircleUserRound,
    House,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    X,
} from "lucide-react";
import { useLegalDocModal } from "@/components/website/LegalDocModalContext";

/**
 * 报告专用顶栏（设计稿 9–15）：
 * 蓝色汉堡块 + 居中 NIHPLOD，无右侧用户图标；账户入口收进菜单。
 */
export function ReportTopBar({ onReTest }: { onReTest?: () => void } = {}) {
    const [showMenu, setShowMenu] = useState(false);
    const menuButtonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const prefersReducedMotion = useReducedMotion();
    const { openLegalDoc } = useLegalDocModal();

    useEffect(() => {
        if (!showMenu) return;
        const frame = window.requestAnimationFrame(() => {
            menuRef.current?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
        });
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            setShowMenu(false);
            menuButtonRef.current?.focus({ preventScroll: true });
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            window.cancelAnimationFrame(frame);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [showMenu]);

    const closeMenu = () => {
        setShowMenu(false);
        menuButtonRef.current?.focus({ preventScroll: true });
    };

    return (
        <header className="fixed inset-x-0 top-0 z-[45] bg-brand-header pt-[env(safe-area-inset-top,0px)]">
            <div className="relative flex h-16 items-center pc:h-[100px]">
                <button
                    type="button"
                    ref={menuButtonRef}
                    onClick={() => setShowMenu((value) => !value)}
                    aria-label={showMenu ? "关闭菜单" : "打开菜单"}
                    aria-expanded={showMenu}
                    aria-controls="report-site-menu"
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

                <Link
                    href="/"
                    aria-label="回到首页"
                    className="absolute left-1/2 top-1/2 z-40 inline-flex -translate-x-1/2 -translate-y-1/2 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/50"
                    onClick={() => setShowMenu(false)}
                >
                    <Image
                        src="/NIHPLOD-logo.svg"
                        alt="NIHPLOD"
                        width={128}
                        height={36}
                        sizes="128px"
                        className="h-7 w-auto object-contain pc:h-9"
                        priority
                    />
                </Link>

                <AnimatePresence>
                    {showMenu && (
                        <m.div
                            key="report-menu-backdrop"
                            aria-hidden="true"
                            className="fixed inset-0 z-40 cursor-default"
                            onClick={closeMenu}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: prefersReducedMotion ? 0 : 0.15 }}
                        />
                    )}
                    {showMenu && (
                        <m.div
                            key="report-menu-panel"
                            ref={menuRef}
                            id="report-site-menu"
                            aria-label="报告菜单"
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
                            <Link
                                href="/account"
                                onClick={closeMenu}
                                className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none"
                            >
                                <CircleUserRound className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                我的账户
                            </Link>
                            <Link
                                href="/faq"
                                onClick={closeMenu}
                                className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none"
                            >
                                <CircleHelp className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                常见问题
                            </Link>
                            {onReTest && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        closeMenu();
                                        onReTest();
                                    }}
                                    className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none"
                                >
                                    <RotateCcw className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                    重新测试
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => {
                                    closeMenu();
                                    openLegalDoc("privacy");
                                }}
                                aria-haspopup="dialog"
                                className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none"
                            >
                                <ShieldCheck className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                隐私政策
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    closeMenu();
                                    openLegalDoc("terms");
                                }}
                                aria-haspopup="dialog"
                                className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none"
                            >
                                <Sparkles className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                服务条款
                            </button>
                            <div aria-hidden="true" className="mx-3 my-1.5 border-t border-black/[0.06]" />
                            <Link
                                href="/"
                                onClick={closeMenu}
                                className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none"
                            >
                                <House className="h-4 w-4 text-foreground/75" strokeWidth={1.75} />
                                返回首页
                            </Link>
                        </m.div>
                    )}
                </AnimatePresence>
            </div>
        </header>
    );
}
