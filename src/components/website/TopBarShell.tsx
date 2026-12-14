"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { CircleUserRound } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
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

// 菜单开关图标（汉堡 / 关闭 X）共用同一笔触：同粗细、同长度的圆角条，保证展开前后是一套
const MENU_BAR_CLASS = "h-0.5 w-6 rounded-full bg-current pc:h-[4.5px] pc:w-11";

const menuItemClass =
    "group flex w-full cursor-pointer items-center gap-4 rounded-2xl px-6 py-4 text-left text-[19px] font-light tracking-[0.04em] text-foreground transition-colors hover:bg-brand-charcoal/[0.05] focus-visible:bg-brand-charcoal/[0.08] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-[22px] [&_svg]:w-[22px] [&_svg]:transition-transform [&_svg]:duration-200 group-hover:[&_svg]:translate-x-0.5 pc:gap-5 pc:py-5 pc:text-[24px] pc:[&_svg]:h-7 pc:[&_svg]:w-7";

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
    // 退场动画期间保持菜单层层级（高于卡片/页脚），避免关闭瞬间层叠回落导致淡出不可见
    const [menuLayerActive, setMenuLayerActive] = useState(false);
    const menuButtonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const prefersReducedMotion = useReducedMotion();

    useBodyScrollLock({ enabled: showMenu });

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

    const openMenu = () => {
        setMenuLayerActive(true);
        setShowMenu(true);
    };

    const closeMenuWithFocus = () => {
        setShowMenu(false);
        menuButtonRef.current?.focus({ preventScroll: true });
    };

    const handleMenuAction = (action: () => void) => {
        closeMenuWithFocus();
        action();
    };

    const menuItemVariants = {
        hidden: { opacity: 0, y: prefersReducedMotion ? 0 : 14 },
        show: {
            opacity: 1,
            y: 0,
            transition: {
                duration: prefersReducedMotion ? 0 : 0.26,
                ease: [0.22, 1, 0.36, 1] as const,
            },
        },
    };

    // 首页菜单打开时保留底部栏（版权/备案/法务），内容区底部需为底栏预留空间
    const menuBottomPad =
        variant === "home"
            ? "pb-[calc(var(--chrome-edge-gutter)*2+1.25rem+env(safe-area-inset-bottom,0px))]"
            : "pb-[calc(2rem+env(safe-area-inset-bottom,0px))]";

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
                "fixed inset-x-0 top-0 bg-brand-header pt-[env(safe-area-inset-top,0px)]",
                menuLayerActive ? "z-[70]" : "z-40",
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
                        onClick={() => {
                            if (showMenu) closeMenuWithFocus();
                            else openMenu();
                        }}
                        aria-label={showMenu ? "关闭菜单" : "打开菜单"}
                        aria-expanded={showMenu}
                        aria-controls={menuId}
                        className="relative z-50 flex h-16 w-14 cursor-pointer touch-manipulation items-center justify-center bg-transparent text-brand-charcoal transition-colors hover:bg-brand-charcoal/[0.04] active:bg-brand-charcoal/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:h-[100px] pc:w-[264px] pc:bg-brand-azure pc:text-white pc:hover:bg-brand-azure/90 pc:active:bg-brand-azure/80 pc:focus-visible:ring-white"
                    >
                        <AnimatePresence initial={false}>
                            {showMenu ? (
                                <m.span
                                    key="menu-icon-close"
                                    className="absolute inset-0"
                                    initial={{ opacity: 0, rotate: -90, scale: 0.8 }}
                                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                                    exit={{ opacity: 0, rotate: 90, scale: 0.8 }}
                                    transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: "easeOut" }}
                                >
                                    <span className={`absolute inset-0 m-auto ${MENU_BAR_CLASS} rotate-45`} />
                                    <span className={`absolute inset-0 m-auto ${MENU_BAR_CLASS} -rotate-45`} />
                                </m.span>
                            ) : (
                                <m.span
                                    key="menu-icon-bars"
                                    className="absolute inset-0 flex flex-col items-center justify-center gap-[5px] pc:gap-2"
                                    initial={{ opacity: 0, rotate: 90, scale: 0.8 }}
                                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                                    exit={{ opacity: 0, rotate: -90, scale: 0.8 }}
                                    transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: "easeOut" }}
                                >
                                    <span className={MENU_BAR_CLASS} />
                                    <span className={MENU_BAR_CLASS} />
                                    <span className={MENU_BAR_CLASS} />
                                </m.span>
                            )}
                        </AnimatePresence>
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
                    <div className="relative z-50 ml-auto hidden items-center pr-12 pc:flex">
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
                    <div className="relative z-50 ml-auto hidden items-center pr-12 pc:flex">{rightSlot}</div>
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

                <AnimatePresence onExitComplete={() => setMenuLayerActive(false)}>
                    {showMenu && (
                        <m.div
                            key="topbar-menu"
                            ref={menuRef}
                            id={menuId}
                            aria-label={menuAriaLabel}
                            className={cn(
                                "fixed inset-0 z-30 flex flex-col items-center justify-center overflow-y-auto overscroll-contain bg-brand-canvas/95 px-6 pt-[calc(4rem+env(safe-area-inset-top,0px))] backdrop-blur-xl pc:pt-[100px]",
                                menuBottomPad,
                            )}
                            initial={{ opacity: 0 }}
                            animate={{
                                opacity: 1,
                                transition: {
                                    duration: prefersReducedMotion ? 0 : 0.25,
                                    ease: [0.22, 1, 0.36, 1],
                                },
                            }}
                            exit={{
                                opacity: 0,
                                transition: {
                                    duration: prefersReducedMotion ? 0 : 0.2,
                                    ease: [0.4, 0, 1, 1],
                                },
                            }}
                            onClick={closeMenuWithFocus}
                        >
                            <m.div
                                className="w-full max-w-[560px]"
                                initial="hidden"
                                animate="show"
                                variants={{
                                    hidden: {},
                                    show: {
                                        transition: {
                                            staggerChildren: prefersReducedMotion ? 0 : 0.04,
                                            delayChildren: prefersReducedMotion ? 0 : 0.06,
                                        },
                                    },
                                }}
                                onClick={(event) => event.stopPropagation()}
                            >
                                {menuItems.map((item) => {
                                    if (item.kind === "divider") {
                                        return (
                                            <m.div
                                                key={item.key}
                                                aria-hidden="true"
                                                variants={menuItemVariants}
                                                className="mx-6 my-2.5 border-t border-brand-charcoal/10"
                                            />
                                        );
                                    }
                                    if (item.kind === "link") {
                                        return (
                                            <m.div key={item.key} variants={menuItemVariants}>
                                                {item.external ? (
                                                    <a
                                                        href={item.href}
                                                        onClick={() => setShowMenu(false)}
                                                        className={menuItemClass}
                                                    >
                                                        {item.icon}
                                                        {item.label}
                                                    </a>
                                                ) : (
                                                    <Link
                                                        href={item.href}
                                                        onClick={() => setShowMenu(false)}
                                                        className={menuItemClass}
                                                    >
                                                        {item.icon}
                                                        {item.label}
                                                    </Link>
                                                )}
                                            </m.div>
                                        );
                                    }
                                    return (
                                        <m.div key={item.key} variants={menuItemVariants}>
                                            <button
                                                type="button"
                                                onClick={() => handleMenuAction(item.onClick)}
                                                disabled={item.disabled}
                                                aria-haspopup={item.ariaHasPopup ? "dialog" : undefined}
                                                className={menuItemClass}
                                            >
                                                {item.icon}
                                                {item.label}
                                            </button>
                                        </m.div>
                                    );
                                })}
                            </m.div>
                        </m.div>
                    )}
                </AnimatePresence>
            </div>
        </header>
    );
}
