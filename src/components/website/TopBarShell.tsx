"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ArrowUpRight, ChevronRight, CircleUserRound } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useUser } from "@/components/auth/UserProvider";
import { UserAvatarImage } from "@/components/website/UserAvatarImage";
import { cn } from "@/lib/utils";

export type TopBarMenuEntry =
    | {
          kind: "link";
          key: string;
          label: ReactNode;
          icon?: ReactNode;
          href: string;
          external?: boolean;
          /** 移动端菜单副标题（桌面端胶囊菜单不展示） */
          description?: string;
      }
    | {
          kind: "button";
          key: string;
          label: ReactNode;
          icon?: ReactNode;
          onClick: () => void;
          disabled?: boolean;
          ariaHasPopup?: boolean;
          /** 移动端菜单副标题（桌面端胶囊菜单不展示） */
          description?: string;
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
const MENU_BAR_CLASS = "h-[1.75px] w-6 rounded-full bg-current pc:h-[4.5px] pc:w-11";

type NonDividerMenuEntry = Exclude<TopBarMenuEntry, { kind: "divider" }>;

// 气泡菜单药丸按钮（参考 React Bits BubbleMenu）：大圆角胶囊 + 弹性错峰展开 + 轻微旋转 + 悬停品牌色填充
const pillBaseClass =
    "group flex min-h-[64px] w-full cursor-pointer items-center justify-center gap-3 rounded-full border border-brand-charcoal/[0.08] bg-card px-6 text-center text-[17px] font-light tracking-[0.04em] text-foreground shadow-[0_14px_36px_-24px_rgba(0,38,62,0.45)] transition-colors duration-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/40 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-[22px] [&_svg]:w-[22px] [&_svg]:text-current pc:min-h-[112px] pc:gap-4 pc:px-10 pc:text-[24px] pc:[&_svg]:h-6 pc:[&_svg]:w-6";

// 悬停填充色循环使用品牌三色（天青蓝 / 古铜 / 炭蓝），避免原版彩虹色过跳
const PILL_HOVER_PALETTES = [
    "hover:border-brand-azure hover:bg-brand-azure",
    "hover:border-brand-bronze hover:bg-brand-bronze",
    "hover:border-brand-charcoal hover:bg-brand-charcoal",
];

const MOBILE_LEGAL_KEYS = new Set(["privacy", "terms"]);
const MOBILE_SECONDARY_KEYS = new Set(["home", "back-home"]);
const MOBILE_ICON_TINTS: Record<string, string> = {
    gift: "bg-brand-surface-warm text-brand-bronze-dark",
    "skin-types": "bg-[#DCE4EE] text-[#36588E]",
    diary: "bg-[#E7EDF0] text-[#4F6B7A]",
    vip: "bg-brand-surface-warm text-brand-bronze-dark",
    faq: "bg-[#DCE4EE] text-[#36588E]",
    exit: "bg-[#F1E8DE] text-[#6F5A41]",
    account: "bg-[#DCE4EE] text-[#36588E]",
    retest: "bg-[#E7EDF0] text-[#4F6B7A]",
};
const MOBILE_ICON_TINT_FALLBACK = [
    "bg-[#DCE4EE] text-[#36588E]",
    "bg-brand-surface-warm text-brand-bronze-dark",
    "bg-[#E7EDF0] text-[#4F6B7A]",
];

type MobileMenuTone = "primary" | "legal" | "secondary" | "exit";
type MobileMenuGroup = { kind: MobileMenuTone; entries: { item: NonDividerMenuEntry; index: number }[] };

function getMobileTone(item: NonDividerMenuEntry): MobileMenuTone {
    if (MOBILE_LEGAL_KEYS.has(item.key)) return "legal";
    if (item.key === "exit") return "exit";
    if (MOBILE_SECONDARY_KEYS.has(item.key) || (item.kind === "link" && item.external)) {
        return "secondary";
    }
    return "primary";
}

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
    const { user, isInitialized } = useUser();
    const [showMenu, setShowMenu] = useState(false);
    // 菜单实际仍挂载在 DOM（含退场动画阶段），用于延迟释放滚动锁
    const [menuPresent, setMenuPresent] = useState(false);
    const menuButtonRef = useRef<HTMLButtonElement>(null);
    const prefersReducedMotion = useReducedMotion();

    useBodyScrollLock({ enabled: menuPresent });
    // 菜单作为全屏弹层：Tab 圈定在菜单内，背景 inert；Escape 仍由下方 window 监听处理
    const menuRef = useFocusTrap<HTMLDivElement>(showMenu);

    useEffect(() => {
        const root = document.documentElement;
        if (showMenu) root.setAttribute("data-mobile-menu-open", "");
        else root.removeAttribute("data-mobile-menu-open");
        return () => {
            root.removeAttribute("data-mobile-menu-open");
        };
    }, [showMenu]);

    useEffect(() => {
        if (!showMenu) return;
        const frame = window.requestAnimationFrame(() => {
            const menu = menuRef.current;
            if (!menu) return;
            const isTouch = window.matchMedia?.("(hover: none)").matches ?? false;
            if (isTouch) {
                menu.focus({ preventScroll: true });
                return;
            }
            const firstFocusable = Array.from(
                menu.querySelectorAll<HTMLElement>("button, a") ?? [],
            ).find((element) => element.offsetParent !== null);
            firstFocusable?.focus({ preventScroll: true });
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
    }, [showMenu, menuRef]);

    const openMenu = () => {
        setMenuPresent(true);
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
        hidden: { opacity: 0, scale: prefersReducedMotion ? 1 : 0.4 },
        show: (custom: { index: number }) => ({
            opacity: 1,
            scale: 1,
            transition: prefersReducedMotion
                ? { duration: 0 }
                : {
                      type: "spring" as const,
                      stiffness: 380,
                      damping: 21,
                      mass: 0.8,
                      delay: 0.05 + custom.index * 0.04,
                  },
        }),
        exit: {
            opacity: 0,
            scale: prefersReducedMotion ? 1 : 0.35,
            transition: {
                duration: prefersReducedMotion ? 0 : 0.18,
                ease: [0.4, 0, 1, 1] as const,
            },
        },
    };

    const mobileGroupVariants = {
        hidden: { opacity: 0, y: prefersReducedMotion ? 0 : 14 },
        show: (custom: { index: number }) => ({
            opacity: 1,
            y: 0,
            transition: prefersReducedMotion
                ? { duration: 0 }
                : {
                      duration: 0.28,
                      ease: [0.22, 1, 0.36, 1] as const,
                      delay: 0.05 + custom.index * 0.06,
                  },
        }),
        exit: {
            opacity: 0,
            y: prefersReducedMotion ? 0 : 6,
            transition: {
                duration: prefersReducedMotion ? 0 : 0.14,
                ease: [0.4, 0, 1, 1] as const,
            },
        },
    };

    const menuOverlayVariants = {
        hidden: { opacity: 0 },
        show: {
            opacity: 1,
            transition: {
                duration: prefersReducedMotion ? 0 : 0.22,
                ease: [0.22, 1, 0.36, 1] as const,
            },
        },
        exit: {
            opacity: 0,
            pointerEvents: "none" as const,
            transition: {
                duration: prefersReducedMotion ? 0 : 0.22,
                ease: [0.4, 0, 1, 1] as const,
            },
        },
    };

    // 按 divider 把菜单项分组：气泡网格中用品组间距替代分隔线
    const pillGroups: { item: NonDividerMenuEntry; index: number }[][] = [];
    let pillCount = 0;
    {
        let currentGroup: { item: NonDividerMenuEntry; index: number }[] = [];
        for (const item of menuItems) {
            if (item.kind === "divider") {
                if (currentGroup.length > 0) {
                    pillGroups.push(currentGroup);
                    currentGroup = [];
                }
                continue;
            }
            currentGroup.push({ item, index: pillCount++ });
        }
        if (currentGroup.length > 0) pillGroups.push(currentGroup);
    }

    // 移动端按语义层级拆分连续菜单项：主入口卡片 / 法务文字链 / 次级入口行
    const mobileGroups: MobileMenuGroup[] = [];
    for (const group of pillGroups) {
        let runTone: MobileMenuTone = "primary";
        let run: { item: NonDividerMenuEntry; index: number }[] = [];
        for (const entry of group) {
            const tone = getMobileTone(entry.item);
            if (run.length > 0 && tone !== runTone) {
                mobileGroups.push({ kind: runTone, entries: run });
                run = [];
            }
            runTone = tone;
            run.push(entry);
        }
        if (run.length > 0) mobileGroups.push({ kind: runTone, entries: run });
    }
    const renderMobileItemControl = (
        item: NonDividerMenuEntry,
        className: string,
        content: ReactNode,
    ) => {
        if (item.kind === "link") {
            return item.external ? (
                <a href={item.href} onClick={() => setShowMenu(false)} className={className}>
                    {content}
                </a>
            ) : (
                <Link href={item.href} onClick={() => setShowMenu(false)} className={className}>
                    {content}
                </Link>
            );
        }
        return (
            <button
                type="button"
                onClick={() => handleMenuAction(item.onClick)}
                disabled={item.disabled}
                aria-haspopup={item.ariaHasPopup ? "dialog" : undefined}
                className={className}
            >
                {content}
            </button>
        );
    };

    const mobileNavGroups = mobileGroups.filter((group) => group.kind === "primary");
    const mobileExitGroups = mobileGroups.filter((group) => group.kind === "exit");
    const mobileUtilityGroups = [
        ...mobileGroups.filter((group) => group.kind === "secondary"),
        ...mobileGroups.filter((group) => group.kind === "legal"),
    ];
    const menuBottomPad = "pb-[calc(1rem+env(safe-area-inset-bottom,0px))]";

    const showSecondaryAccount = (variant === "home" || variant === "flow") && Boolean(onOpenAccount);
    const showMobileAccount = (variant === "home" || variant === "flow") && Boolean(onOpenAccount);

    const renderAccountIcon = (iconClass: string, avatarClass: string) => {
        if (!isInitialized) {
            return (
                <span
                    aria-hidden="true"
                    className={cn(avatarClass, "block animate-pulse rounded-full bg-brand-charcoal/5")}
                />
            );
        }
        if (user) {
            return (
                <span
                    className={cn(
                        avatarClass,
                        "relative block overflow-hidden rounded-full border border-brand-charcoal/10 bg-card",
                    )}
                >
                    <UserAvatarImage src={user.avatar} alt="" className="object-cover" />
                </span>
            );
        }
        return <CircleUserRound className={iconClass} strokeWidth={1.5} />;
    };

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

    const renderMobileGroup = (group: MobileMenuGroup, groupIndex: number) => {
        const entries = group.entries;
        return (
            <m.div
                key={`${group.kind}-${groupIndex}`}
                custom={{ index: groupIndex }}
                variants={mobileGroupVariants}
                className="w-full"
            >
                <div className="divide-y divide-brand-border/40">
                    {entries.map(({ item, index }) => {
                        const rowClass =
                            "group flex min-h-[72px] w-full cursor-pointer items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-brand-surface-warm/30 active:bg-brand-selected/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal/25 disabled:cursor-not-allowed disabled:opacity-50";
                        const content = (
                            <>
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] ring-1 ring-brand-charcoal/[0.04] [&_svg]:h-[19px] [&_svg]:w-[19px] [&_svg]:text-current",
                                        MOBILE_ICON_TINTS[item.key] ??
                                            MOBILE_ICON_TINT_FALLBACK[
                                                index % MOBILE_ICON_TINT_FALLBACK.length
                                            ],
                                    )}
                                >
                                    {item.icon}
                                </span>
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="truncate text-[15px] font-medium leading-[1.4] tracking-[0.015em] text-brand-charcoal">
                                        {item.label}
                                    </span>
                                    {item.description && (
                                        <span className="mt-0.5 truncate text-[12px] font-light leading-[1.55] tracking-[0.015em] text-brand-ink-soft/90">
                                            {item.description}
                                        </span>
                                    )}
                                </span>
                                {item.key === "gift" && (
                                    <span className="inline-flex h-[19px] shrink-0 items-center rounded-full bg-brand-bronze/10 px-2 text-[10px] font-medium tracking-[0.04em] text-brand-bronze-dark ring-1 ring-brand-bronze/15">
                                        有礼
                                    </span>
                                )}
                                {item.kind === "link" && item.external ? (
                                    <ArrowUpRight
                                        aria-hidden="true"
                                        className="h-4 w-4 shrink-0 text-brand-ink-soft/45 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                                        strokeWidth={1.8}
                                    />
                                ) : (
                                    <ChevronRight
                                        aria-hidden="true"
                                        className="h-4 w-4 shrink-0 text-brand-ink-soft/40 transition-transform duration-200 group-hover:translate-x-0.5"
                                        strokeWidth={1.8}
                                    />
                                )}
                            </>
                        );
                        return (
                            <div key={item.key}>
                                {renderMobileItemControl(item, rowClass, content)}
                            </div>
                        );
                    })}
                </div>
            </m.div>
        );
    };

    const renderMobileUtilityGroup = (group: MobileMenuGroup, motionIndex: number) => (
        <m.div
            key={`${group.kind}-${motionIndex}`}
            custom={{ index: motionIndex }}
            variants={mobileGroupVariants}
            className="w-full"
        >
            {group.kind === "secondary" && (
                <div className="flex flex-col gap-2">
                    {group.entries.map(({ item }) => {
                        const secondaryClass =
                            "group flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-brand-charcoal/[0.08] bg-white/55 px-5 text-[13px] font-normal tracking-[0.02em] text-brand-charcoal transition-colors hover:border-brand-charcoal/15 hover:bg-white active:scale-[0.99] active:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:text-current";
                        const content = (
                            <>
                                {item.icon}
                                <span className="truncate">{item.label}</span>
                                {item.kind === "link" && item.external ? (
                                    <ArrowUpRight
                                        aria-hidden="true"
                                        className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                                        strokeWidth={1.8}
                                    />
                                ) : (
                                    <ChevronRight
                                        aria-hidden="true"
                                        className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5"
                                        strokeWidth={1.8}
                                    />
                                )}
                            </>
                        );
                        return (
                            <div key={item.key}>
                                {renderMobileItemControl(item, secondaryClass, content)}
                            </div>
                        );
                    })}
                </div>
            )}

            {group.kind === "legal" && (
                <div className="flex flex-col items-center gap-1.5">
                    <div className="flex items-center justify-center">
                        {group.entries.map(({ item }, index) => {
                            const legalClass =
                                "inline-flex h-9 cursor-pointer items-center rounded-full px-2.5 text-[12.5px] font-normal tracking-[0.03em] text-brand-charcoal-light transition-colors hover:text-brand-charcoal active:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/20";
                            return (
                                <Fragment key={item.key}>
                                    {index > 0 && (
                                        <span
                                            aria-hidden="true"
                                            className="h-3.5 w-px shrink-0 bg-brand-border/80"
                                        />
                                    )}
                                    {renderMobileItemControl(
                                        item,
                                        legalClass,
                                        <span className="truncate">{item.label}</span>,
                                    )}
                                </Fragment>
                            );
                        })}
                    </div>
                    <p
                        suppressHydrationWarning
                        className="text-center text-[11px] font-light leading-[1.4] tracking-[0.03em] text-brand-ink-soft/80"
                    >
                        &copy; {new Date().getFullYear()} NIHPLOD. All Rights Reserved.
                    </p>
                </div>
            )}
        </m.div>
    );

    return (
        <header
            className={cn(
                "fixed inset-x-0 top-0 z-[var(--z-navbar)] bg-brand-header pt-[env(safe-area-inset-top,0px)]",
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
                        className="relative z-50 flex h-16 w-14 cursor-pointer touch-manipulation items-center justify-center bg-transparent text-brand-charcoal/75 transition-colors hover:bg-brand-charcoal/[0.04] hover:text-brand-charcoal active:bg-brand-charcoal/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:h-[100px] pc:w-[264px] pc:bg-brand-azure pc:text-white pc:hover:bg-brand-azure/90 pc:hover:text-white pc:active:bg-brand-azure/80 pc:focus-visible:ring-white"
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
                                    className="absolute inset-0 flex flex-col items-center justify-center gap-[6px] pc:gap-2"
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
                            onClick={() => onOpenAccount?.()}
                            aria-label="打开我的账户"
                            aria-haspopup="dialog"
                            className="relative z-50 hidden h-[100px] w-[120px] cursor-pointer items-center justify-center text-brand-charcoal/75 transition-colors hover:bg-brand-charcoal/[0.04] hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:flex"
                        >
                            {renderAccountIcon("h-7 w-7", "h-8 w-8")}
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
                        onClick={() => onOpenAccount?.()}
                        aria-label="打开我的账户"
                        aria-haspopup="dialog"
                        className="absolute right-0 top-0 z-50 flex h-16 w-14 cursor-pointer items-center justify-center text-brand-charcoal/75 transition-colors hover:bg-brand-charcoal/[0.04] hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal pc:hidden"
                    >
                        {renderAccountIcon("h-[22px] w-[22px]", "h-7 w-7")}
                    </button>
                )}

                <AnimatePresence
                    onExitComplete={() => setMenuPresent(false)}
                >
                    {showMenu && (
                        <m.div
                            key="topbar-menu"
                            ref={menuRef}
                            id={menuId}
                            role="dialog"
                            aria-modal="true"
                            aria-label={menuAriaLabel}
                            tabIndex={-1}
                            className={cn(
                                "fixed inset-x-0 bottom-0 top-[calc(4rem+env(safe-area-inset-top,0px))] z-30 flex flex-col items-center justify-start overflow-y-auto overscroll-contain bg-brand-canvas px-6 outline-none pc:top-[calc(100px+env(safe-area-inset-top,0px))] pc:justify-center",
                                menuBottomPad,
                            )}
                            variants={menuOverlayVariants}
                            initial="hidden"
                            animate="show"
                            exit="exit"
                            onClick={closeMenuWithFocus}
                        >
                            <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 top-0 h-[46%] overflow-hidden pc:hidden"
                                style={{
                                    opacity: 0.5,
                                    filter: "blur(5px)",
                                    maskImage:
                                        "linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.45) 20%, rgba(0,0,0,0.12) 34%, transparent 52%)",
                                    WebkitMaskImage:
                                        "linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.45) 20%, rgba(0,0,0,0.12) 34%, transparent 52%)",
                                }}
                            >
                                <Image
                                    src="/images/N-mobile.svg"
                                    alt=""
                                    fill
                                    unoptimized
                                    sizes="100vw"
                                    className="object-cover object-top"
                                />
                            </div>

                            <div
                                className="relative z-10 flex w-full max-w-[380px] flex-1 flex-col pc:hidden"
                                onClick={(event) => event.stopPropagation()}
                            >
                                <div className="my-auto w-full py-5">
                                    <div className="mb-3 px-1">
                                        <p className="text-[10.5px] font-medium uppercase tracking-[0.2em] text-brand-bronze-dark/80">
                                            NIHPLOD · 肌智派
                                        </p>
                                        <h2 className="mt-3 text-[24px] font-medium leading-[1.25] tracking-[0.01em] text-brand-charcoal">
                                            探索更多
                                        </h2>
                                    </div>
                                    <div className="w-full overflow-hidden rounded-[24px] border border-brand-border/60 bg-card shadow-[0_1px_2px_rgba(23,62,85,0.04),0_6px_16px_-14px_rgba(23,62,85,0.16)]">
                                        {mobileNavGroups.map((group, groupIndex) =>
                                            renderMobileGroup(group, groupIndex),
                                        )}
                                    </div>
                                    {mobileExitGroups.map((group, groupIndex) => (
                                        <m.div
                                            key={`exit-${groupIndex}`}
                                            custom={{ index: groupIndex + 1 }}
                                            variants={mobileGroupVariants}
                                            className="mt-4 flex w-full justify-center"
                                        >
                                            {group.entries.map(({ item }) => {
                                                const exitClass =
                                                    "inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full px-5 text-sm font-normal tracking-[0.02em] text-brand-ink-soft transition-colors hover:bg-card/70 hover:text-brand-charcoal active:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/20 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:text-current disabled:cursor-not-allowed disabled:opacity-50";
                                                const content = (
                                                    <>
                                                        {item.icon}
                                                        <span className="truncate">{item.label}</span>
                                                    </>
                                                );
                                                return (
                                                    <div key={item.key}>
                                                        {renderMobileItemControl(item, exitClass, content)}
                                                    </div>
                                                );
                                            })}
                                        </m.div>
                                    ))}
                                </div>
                                <div className="shrink-0 space-y-2 pb-1">
                                    {mobileUtilityGroups.map((group, groupIndex) =>
                                        renderMobileUtilityGroup(group, groupIndex + 1),
                                    )}
                                </div>
                            </div>

                            <div
                                className="relative z-10 hidden w-full max-w-[1040px] flex-col gap-4 pc:flex pc:gap-8"
                                onClick={(event) => event.stopPropagation()}
                            >
                                {pillGroups.map((group, groupIndex) => (
                                    <div
                                        key={groupIndex}
                                        className="flex w-full flex-wrap justify-center gap-3 pc:gap-x-5 pc:gap-y-7"
                                    >
                                        {group.map(({ item, index }) => {
                                            const palette =
                                                PILL_HOVER_PALETTES[index % PILL_HOVER_PALETTES.length];
                                            const pillClass = `${pillBaseClass} ${palette}`;
                                            return (
                                                <m.div
                                                    key={item.key}
                                                    custom={{ index }}
                                                    variants={menuItemVariants}
                                                    whileHover={
                                                        prefersReducedMotion
                                                            ? undefined
                                                            : {
                                                                  scale: 1.04,
                                                                  transition: {
                                                                      type: "spring",
                                                                      stiffness: 480,
                                                                      damping: 26,
                                                                  },
                                                              }
                                                    }
                                                    whileTap={prefersReducedMotion ? undefined : { scale: 0.95 }}
                                                    className={`w-full pc:w-[calc(50%-0.625rem)] ${
                                                        index % 2 === 0 ? "pc:-rotate-[1.5deg]" : "pc:rotate-[1.5deg]"
                                                    }`}
                                                >
                                                    {item.kind === "link" ? (
                                                        item.external ? (
                                                            <a
                                                                href={item.href}
                                                                onClick={() => setShowMenu(false)}
                                                                className={pillClass}
                                                            >
                                                                {item.icon}
                                                                {item.label}
                                                            </a>
                                                        ) : (
                                                            <Link
                                                                href={item.href}
                                                                onClick={() => setShowMenu(false)}
                                                                className={pillClass}
                                                            >
                                                                {item.icon}
                                                                {item.label}
                                                            </Link>
                                                        )
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleMenuAction(item.onClick)}
                                                            disabled={item.disabled}
                                                            aria-haspopup={
                                                                item.ariaHasPopup ? "dialog" : undefined
                                                            }
                                                            className={pillClass}
                                                        >
                                                            {item.icon}
                                                            {item.label}
                                                        </button>
                                                    )}
                                                </m.div>
                                            );
                                        })}
                                    </div>
                                ))}
                            </div>
                        </m.div>
                    )}
                </AnimatePresence>
            </div>
        </header>
    );
}
