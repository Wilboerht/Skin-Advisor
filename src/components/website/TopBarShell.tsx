"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { CircleUserRound, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type TopBarMenuEntry =
    | {
          kind: "link";
          key: string;
          label: ReactNode;
          icon?: ReactNode;
          href: string;
          external?: boolean;
      }
    | {
          kind: "button";
          key: string;
          label: ReactNode;
          icon?: ReactNode;
          onClick: () => void;
          disabled?: boolean;
          ariaHasPopup?: boolean;
      }
    | { kind: "divider"; key: string };

export type TopBarVariant = "home" | "flow" | "report";

interface TopBarShellProps {
    variant: TopBarVariant;
    menuItems: TopBarMenuEntry[];
    menuAriaLabel: string;
    menuId: string;
    /** home / flow 变体左侧的用户入口（设计稿 PC 头像图标） */
    onOpenAccount?: () => void;
    /** report 变体右侧的用户头像/昵称区 */
    rightSlot?: ReactNode;
    className?: string;
}

const menuItemClass =
    "flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-3 text-left text-[14px] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50";

/**
 * 全站顶部栏外壳（设计稿三套变体）：
 * - home：PC 居中 NIHPLOD，无右侧 logo；
 * - flow：PC 居中肌智派，右侧 NIHPLOD；
 * - report：PC 居中 NIHPLOD，右侧用户头像/昵称。
 * 统一负责汉堡蓝块、菜单弹层、键盘焦点与遮罩逻辑。
 */
export function TopBarShell({
    variant,
    menuItems,
    menuAriaLabel,
    menuId,
    onOpenAccount,
    rightSlot,
    className,
}: TopBarShellProps) {
    const [showMenu, setShowMenu] = useState(false);
    const menuButtonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const prefersReducedMotion = useReducedMotion();

    useEffect(() => {
        if (!showMenu) return;
        const frame = window.requestAnimationFrame(() => {
            menuRef.current?.querySelector<HTMLElement>("button, a")?.focus({ preventScroll: true });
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

    const closeMenuWithFocus = () => {
        setShowMenu(false);
        menuButtonRef.current?.focus({ preventScroll: true });
    };

    const handleMenuAction = (action: () => void) => {
        closeMenuWithFocus();
        action();
    };

    const showSecondaryAccount = (variant === "home" || variant === "flow") && Boolean(onOpenAccount);
    const showMobileAccount = (variant === "home" || variant === "flow") && Boolean(onOpenAccount);

    const centerMark =
        variant === "flow" ? (
            <>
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
                        sizes="112px"
                        className="h-[68px] w-auto object-contain"
                        priority
                    />
                </Link>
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
            </>
        ) : (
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
        );

    return (
        <header
            className={cn(
                "fixed inset-x-0 top-0 z-40 bg-brand-header pt-[env(safe-area-inset-top,0px)]",
                className,
            )}
            onBlur={(event) => {
                if (!showMenu) return;
                const next = event.relatedTarget;
                if (next instanceof Node && event.currentTarget.contains(next)) return;
                setShowMenu(false);
            }}
        >
            <div className="relative flex h-16 items-center pc:h-[100px]">
                <div className="flex items-center">
                    <button
                        type="button"
                        ref={menuButtonRef}
                        onClick={() => setShowMenu((value) => !value)}
                        aria-label={showMenu ? "关闭菜单" : "打开菜单"}
                        aria-expanded={showMenu}
                        aria-controls={menuId}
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
                    {showSecondaryAccount && (
                        <button
                            type="button"
                            onClick={onOpenAccount}
                            aria-label="打开我的账户"
                            aria-haspopup="dialog"
                            className="relative z-50 hidden h-[100px] w-[120px] cursor-pointer items-center justify-center text-brand-charcoal/75 transition-colors hover:bg-brand-charcoal/[0.04] hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:flex"
                        >
                            <CircleUserRound className="h-7 w-7" strokeWidth={1.5} />
                        </button>
                    )}
                </div>

                {centerMark}

                {variant === "flow" && (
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
                )}

                {variant === "report" && (
                    <div className="ml-auto hidden items-center pr-12 pc:flex">{rightSlot}</div>
                )}

                {showMobileAccount && (
                    <button
                        type="button"
                        onClick={onOpenAccount}
                        aria-label="打开我的账户"
                        aria-haspopup="dialog"
                        className="absolute right-0 top-0 z-50 flex h-16 w-14 cursor-pointer items-center justify-center text-brand-charcoal/75 transition-colors hover:bg-brand-charcoal/[0.04] hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:hidden"
                    >
                        <CircleUserRound className="h-6 w-6" strokeWidth={1.5} />
                    </button>
                )}

                <AnimatePresence>
                    {showMenu && (
                        <m.div
                            key="topbar-menu-backdrop"
                            aria-hidden="true"
                            className="fixed inset-0 z-40 cursor-default"
                            onClick={closeMenuWithFocus}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: prefersReducedMotion ? 0 : 0.15 }}
                        />
                    )}
                    {showMenu && (
                        <m.div
                            key="topbar-menu-panel"
                            ref={menuRef}
                            id={menuId}
                            aria-label={menuAriaLabel}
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
                            {menuItems.map((item) => {
                                if (item.kind === "divider") {
                                    return (
                                        <div
                                            key={item.key}
                                            aria-hidden="true"
                                            className="mx-3 my-1.5 border-t border-black/[0.06]"
                                        />
                                    );
                                }
                                if (item.kind === "link") {
                                    if (item.external) {
                                        return (
                                            <a
                                                key={item.key}
                                                href={item.href}
                                                onClick={() => setShowMenu(false)}
                                                className={menuItemClass}
                                            >
                                                {item.icon}
                                                {item.label}
                                            </a>
                                        );
                                    }
                                    return (
                                        <Link
                                            key={item.key}
                                            href={item.href}
                                            onClick={() => setShowMenu(false)}
                                            className={menuItemClass}
                                        >
                                            {item.icon}
                                            {item.label}
                                        </Link>
                                    );
                                }
                                return (
                                    <button
                                        key={item.key}
                                        type="button"
                                        onClick={() => handleMenuAction(item.onClick)}
                                        disabled={item.disabled}
                                        aria-haspopup={item.ariaHasPopup ? "dialog" : undefined}
                                        className={menuItemClass}
                                    >
                                        {item.icon}
                                        {item.label}
                                    </button>
                                );
                            })}
                        </m.div>
                    )}
                </AnimatePresence>
            </div>
        </header>
    );
}
