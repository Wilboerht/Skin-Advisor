"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Loader2, MapPin, ShieldCheck, ArrowRight, LogOut, ChevronDown, ChevronRight } from "lucide-react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import Image from "next/image";
import { useToast } from "@/components/ui/Toast";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useLegalDocModal } from "@/components/website/LegalDocModalContext";
import { Checkbox } from "@/components/ui/checkbox";

const consentCheckboxClass =
    "mt-0.5 size-[22px] shrink-0 rounded-full border-control bg-transparent text-white shadow-none focus-visible:ring-ring/30 data-[state=checked]:border-transparent data-[state=checked]:bg-brand-bronze-light data-[state=checked]:text-white [&_svg]:size-3.5 pc:size-[28px] pc:[&_svg]:size-4";

interface OnboardingFlowProps {
    isOpen: boolean;
    onClose: () => void;
    nickname: string;
    setNickname: (nickname: string) => void;
    onNicknameSubmit: () => void;
    isLocating: boolean;
    onLocationAccept: () => Promise<boolean>;
    onLocationDecline: () => void;
    onSkipLocation: () => boolean | void | Promise<boolean | void>;
    onRegionSelect: (region: string) => void;
    regionOptions: { group: string; regions: string[] }[];
    isLoggedIn: boolean;
    /** 当前版本隐私同意是否已存在：已同意可跳过 legal 屏（登录用户也不例外） */
    hasConsent: boolean;
}

type LocationSubView = "main" | "region";

export function OnboardingFlowModal({
    isOpen,
    onClose,
    nickname,
    setNickname,
    onNicknameSubmit,
    isLocating,
    onLocationAccept,
    onLocationDecline,
    onSkipLocation,
    onRegionSelect,
    regionOptions,
    isLoggedIn,
    hasConsent,
}: OnboardingFlowProps) {
    const toast = useToast();
    const { openLegalDoc } = useLegalDocModal();
    // 退场动画期间继续锁定滚动/焦点，直到 AnimatePresence 退出完成
    const [presence, setPresence] = useState(isOpen);
    useEffect(() => {
        if (isOpen) setPresence(true);
    }, [isOpen]);
    useBodyScrollLock({ enabled: presence, iosSafe: true });
    // Determine which screens to show
    const hasNicknameScreen = !isLoggedIn || !nickname;
    // 登录用户也需要显式同意：换设备/清缓存后本地无同意记录时必须展示 legal 屏。
    // 之前用 !isLoggedIn 判断，导致已登录用户被静默写入同意记录但从未看到条款。
    const hasLegalScreen = !hasConsent;

    const getScreens = useCallback(() => {
        const s: string[] = [];
        if (hasNicknameScreen) s.push("nickname");
        s.push("location");
        if (hasLegalScreen) s.push("legal");
        return s;
    }, [hasNicknameScreen, hasLegalScreen]);

    const [activeIndex, setActiveIndex] = useState(0);
    const [locationView, setLocationView] = useState<LocationSubView>("main");
    const [isAgreed, setIsAgreed] = useState(false);
    const [isSensitiveAgreed, setIsSensitiveAgreed] = useState(false);
    const [isFinishing, setIsFinishing] = useState(false);
    // 切屏动画进行中（0.9s）：展示加载提示并禁用当前屏交互，避免"点了没反应"
    const [isAdvancing, setIsAdvancing] = useState(false);
    const [maxVisitedIndex, setMaxVisitedIndex] = useState(0);
    const prefersReducedMotion = useReducedMotion();
    const screens = getScreens();
    const totalScreens = screens.length;
    const safeActiveIndex = totalScreens > 0 ? Math.min(activeIndex, totalScreens - 1) : 0;
    const currentScreen = screens[safeActiveIndex];
    const onCloseRef = useRef(onClose);
    const activeIndexRef = useRef(activeIndex);
    const currentScreenRef = useRef(currentScreen);
    const isOpenRef = useRef(isOpen);
    const finishingRef = useRef(false);
    // 切屏有 0.9s 动画；锁定一次推进，防止双击跳过 legal 屏
    const advancingRef = useRef(false);
    const advanceUnlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // 定位请求互斥锁：防止连点触发多次 geolocation
    const locationBusyRef = useRef(false);
    // 焦点圈定：Tab 在弹层内循环、关闭后焦点归还触发元素（原实现只 focus 容器，Tab 会跑到背景页）
    const modalRef = useFocusTrap<HTMLDivElement>(presence);

    // 切屏/打开后把焦点移到当前可见 slide，避免键盘焦点停留在上一屏或背景
    useEffect(() => {
        if (!presence || !currentScreen) return;
        const frame = window.requestAnimationFrame(() => {
            const root = modalRef.current;
            const activeSlide = root?.querySelector<HTMLElement>('[data-onboarding-slide="true"]');
            if (!activeSlide) return;
            const isTouch = window.matchMedia("(hover: none)").matches;
            const input =
                currentScreen === "nickname" && !isTouch
                    ? activeSlide.querySelector<HTMLInputElement>('input[type="text"]')
                    : null;
            const heading = activeSlide.querySelector<HTMLElement>("h3");
            const target = input ?? heading;
            if (!target) return;
            if (target === heading) target.setAttribute("tabindex", "-1");
            target.focus({ preventScroll: true });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [presence, currentScreen, modalRef]);

    // 屏幕列表可能中途收缩：弹窗按游客流程打开后登录态才落地（昵称/授权屏被移除），
    // 钳制 activeIndex 防止越界渲染空白；maxVisitedIndex 由 goTo 的边界检查兜底
    useEffect(() => {
        if (activeIndex > totalScreens - 1) {
            setActiveIndex(totalScreens - 1);
        }
    }, [activeIndex, totalScreens]);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);
    useEffect(() => {
        activeIndexRef.current = activeIndex;
        currentScreenRef.current = currentScreen;
        isOpenRef.current = isOpen;
    }, [activeIndex, currentScreen, isOpen]);

    useEffect(() => () => {
        if (advanceUnlockTimerRef.current) {
            clearTimeout(advanceUnlockTimerRef.current);
            advanceUnlockTimerRef.current = null;
        }
    }, []);

    // 推进/提交中禁止关闭：避免异步回调完成时在弹层已关闭的情况下继续跳转
    const requestClose = useCallback(() => {
        if (finishingRef.current || advancingRef.current) return;
        onCloseRef.current();
    }, []);

    // Keyboard support: Escape to close (except on legal step)
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && currentScreen !== "legal") {
                requestClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, currentScreen, requestClose]);

    const goTo = (index: number) => {
        if (index < 0 || index >= totalScreens) return;
        const targetScreen = screens[index];
        // Reset location sub-view when navigating back to the location step
        if (targetScreen === "location" && currentScreen !== "location") {
            setLocationView("main");
        }
        // 同步更新 ref：定位回包可能在同一事件循环内读到旧索引
        activeIndexRef.current = index;
        currentScreenRef.current = targetScreen;
        setActiveIndex(index);
        setMaxVisitedIndex(prev => Math.max(prev, index));
    };

    const clearAdvanceLock = () => {
        advancingRef.current = false;
        if (advanceUnlockTimerRef.current) {
            clearTimeout(advanceUnlockTimerRef.current);
            advanceUnlockTimerRef.current = null;
        }
        setIsAdvancing(false);
    };

    const beginAdvance = () => {
        if (advancingRef.current || finishingRef.current) return false;
        advancingRef.current = true;
        setIsAdvancing(true);
        if (advanceUnlockTimerRef.current) clearTimeout(advanceUnlockTimerRef.current);
        // 与 slide transform 0.9s 对齐；减弱动效下瞬时切换，短暂展示反馈即可
        const lockMs = prefersReducedMotion ? 200 : 950;
        advanceUnlockTimerRef.current = setTimeout(() => {
            advancingRef.current = false;
            advanceUnlockTimerRef.current = null;
            setIsAdvancing(false);
        }, lockMs);
        return true;
    };

    const advanceToNext = () => goTo(activeIndexRef.current + 1);
    const goNext = () => {
        if (!beginAdvance()) return;
        advanceToNext();
    };

    const finish = async () => {
        if (finishingRef.current) return;
        finishingRef.current = true;
        setIsFinishing(true);
        // 收尾阶段由 isFinishing 接管加载态；清掉切屏锁，失败时可立即重试
        clearAdvanceLock();
        try {
            const result = await onSkipLocation();
            if (result === false) {
                finishingRef.current = false;
                setIsFinishing(false);
                toast.error("同意记录同步失败，请检查网络后重试");
            }
        } catch {
            finishingRef.current = false;
            setIsFinishing(false);
            toast.error("同意记录同步失败，请检查网络后重试");
        }
    };

    /** 最后一屏直接完成，否则进入下一屏（不再按 isLoggedIn 跳过 legal 屏） */
    const advanceOrFinish = () => {
        if (finishingRef.current || !beginAdvance()) return;
        if (activeIndexRef.current >= totalScreens - 1) {
            finish();
        } else {
            advanceToNext();
        }
    };

    /* ---- Nickname handlers ---- */
    const handleNicknameNext = () => {
        if (!nickname.trim() || finishingRef.current || advancingRef.current) return;
        onNicknameSubmit();
        goNext();
    };

    /* ---- Location handlers ---- */
    const handleLocationAcceptWrapper = async () => {
        if (locationBusyRef.current || finishingRef.current || advancingRef.current) return;
        locationBusyRef.current = true;
        const requestIndex = activeIndexRef.current;
        try {
            const accepted = await onLocationAccept();
            if (!accepted) return;
            // 定位回包可能晚于用户跳过/选择地区/关闭弹窗：只有仍停留在原定位屏才推进
            if (
                isOpenRef.current
                && activeIndexRef.current === requestIndex
                && currentScreenRef.current === "location"
            ) {
                advanceOrFinish();
            }
        } catch {
            if (
                isOpenRef.current
                && activeIndexRef.current === requestIndex
                && currentScreenRef.current === "location"
            ) {
                toast.warning("无法获取位置信息，请手动选择所在地区");
                setLocationView("region");
            }
        } finally {
            locationBusyRef.current = false;
        }
    };

    const handleDecline = () => {
        if (finishingRef.current || advancingRef.current) return;
        onLocationDecline();
        advanceOrFinish();
    };

    /* ---- Region select handlers ---- */
    const handleRegionOption = (region: string) => {
        if (finishingRef.current || advancingRef.current) return;
        onRegionSelect(region);
        advanceOrFinish();
    };

    const handleSkipRegion = () => {
        if (finishingRef.current || advancingRef.current) return;
        advanceOrFinish();
    };


    /* ---- Legal handlers ---- */
    const handleLegalSubmit = () => {
        if (!isAgreed || !isSensitiveAgreed || isFinishing || finishingRef.current) return;
        setIsFinishing(true);
        void finish();
    };

    // Unified background color for all screens
    const getBgColor = () => "var(--color-brand-canvas)";

    // Content entrance animation variants (horizontal to match slide direction)
    const contentVariants = prefersReducedMotion
        ? { hidden: { opacity: 0 }, visible: { opacity: 1, transition: { duration: 0 } } }
        : {
            hidden: { opacity: 0, x: 20 },
            visible: { opacity: 1, x: 0, transition: { duration: 0.6, delay: 0.35, ease: "easeOut" as const } },
        };

    // Slide transition style (horizontal, vw-based to avoid subpixel jitter)
    const slideContainerStyle: React.CSSProperties = {
        width: `${totalScreens * 100}vw`,
        transform: `translateX(-${safeActiveIndex * 100}vw)`,
        transition: prefersReducedMotion ? "none" : "transform 0.9s cubic-bezier(0.32, 0.72, 0, 1)",
        willChange: prefersReducedMotion ? undefined : "transform",
        backfaceVisibility: "hidden",
    };

    return (
        <AnimatePresence onExitComplete={() => setPresence(false)}>
            {isOpen && (
                <m.div
                    ref={modalRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="onboarding-modal-title"
                    tabIndex={-1}
                    className="fixed inset-0 z-[100002] overflow-hidden"
                    initial={prefersReducedMotion ? { opacity: 0 } : { y: "100%" }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={
                        prefersReducedMotion
                            ? { opacity: 0, pointerEvents: "none" }
                            : { y: "100%", pointerEvents: "none" }
                    }
                    transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.42, ease: [0.65, 0, 0.35, 1] }}
                >
                    <div id="onboarding-modal-title" className="sr-only">肌肤测试引导</div>

                    {/* ---- App Bar / Header ---- */}
                    <header className="fixed top-0 left-0 right-0 z-[100003] flex items-center justify-between px-6 md:px-12 lg:px-20 pt-[calc(1.5rem+env(safe-area-inset-top,0px))] pb-6 md:pt-[calc(1.75rem+env(safe-area-inset-top,0px))] md:pb-7 bg-brand-canvas/95 border-b border-brand-charcoal/10">
                        <div className="flex items-center">
                            <Image
                                src="/NIHPLOD-logo.svg"
                                alt="NIHPLOD"
                                width={120}
                                height={36}
                                className="h-7 w-auto object-contain opacity-80 md:h-9"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={requestClose}
                            disabled={isFinishing || isAdvancing}
                            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border-none bg-transparent text-muted-foreground transition-colors hover:bg-text-primary/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                            aria-label="退出测评"
                        >
                            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.6} />
                        </button>
                    </header>

                    {/* ---- Slides Wrapper ---- */}
                    <div className="h-full flex relative z-10" style={slideContainerStyle}>
                        {/* Slide: Nickname */}
                        {screens.includes("nickname") && (
                            <div
                                data-onboarding-slide={currentScreen === "nickname"}
                                aria-hidden={currentScreen !== "nickname"}
                                inert={currentScreen !== "nickname" ? true : undefined}
                                className="h-full flex flex-col items-center justify-center overflow-y-auto overscroll-contain px-6 relative"
                                style={{ backgroundColor: getBgColor(), flex: "0 0 100vw", backfaceVisibility: "hidden" }}
                            >
                                {/* Subtle texture overlay */}
                                <div
                                    className="absolute inset-0 opacity-[0.03] pointer-events-none"
                                    style={{
                                        backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`
                                    }}
                                />
                                <m.div
                                    className="relative z-10 w-full max-w-lg text-center"
                                    variants={contentVariants}
                                    initial="hidden"
                                    animate="visible"
                                >
                                    <div className="flex justify-center mb-8 text-olive">
                                        <Image
                                            src="/images/hi.svg"
                                            alt="Wave"
                                            width={48}
                                            height={48}
                                            priority
                                        />
                                    </div>

                                    <h3 className="mb-5 text-2xl md:text-3xl font-sans font-light text-foreground tracking-[0.02em]">
                                        您好，请问怎么称呼？
                                    </h3>

                                    <p className="mb-7 text-sm md:text-base text-foreground/75 font-light leading-relaxed tracking-[0.06em] md:tracking-[0.12em]">
                                        输入昵称，让报告更有温度
                                    </p>

                                    <input
                                        type="text"
                                        value={nickname}
                                        onChange={(e) => setNickname(e.target.value)}
                                        placeholder="输入您的昵称"
                                        maxLength={10}
                                        className="w-full bg-transparent border-0 border-b border-control rounded-none py-4 px-0 mb-7 text-center text-foreground focus:outline-none focus:border-brand-bronze transition-colors placeholder:text-muted-foreground text-[16px] tracking-wide"
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter") handleNicknameNext();
                                        }}
                                    />

                                    <button
                                        onClick={handleNicknameNext}
                                        disabled={!nickname.trim() || isAdvancing || isFinishing}
                                        aria-busy={isAdvancing || undefined}
                                        className="group relative inline-flex items-center justify-center gap-3 px-12 py-4 sm:px-16 border border-brand-bronze-dark text-brand-bronze-dark bg-transparent rounded-lg text-[13px] sm:text-[14px] tracking-[0.1em] font-medium disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors duration-500 hover:bg-brand-bronze hover:text-white"
                                    >
                                        {isAdvancing ? (
                                            <>
                                                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                                <span>正在进入...</span>
                                            </>
                                        ) : (
                                            <>
                                                <span>下一步</span>
                                                <ArrowRight className="w-4 h-4 transition-transform duration-500 group-hover:translate-x-2" />
                                            </>
                                        )}
                                    </button>
                                </m.div>
                            </div>
                        )}

                        {/* Slide: Location */}
                        {screens.includes("location") && (
                        <div
                            data-onboarding-slide={currentScreen === "location"}
                            aria-hidden={currentScreen !== "location"}
                            inert={currentScreen !== "location" ? true : undefined}
                            className="h-full flex flex-col items-center justify-center overflow-y-auto overscroll-contain px-6 relative"
                            style={{ backgroundColor: getBgColor(), flex: "0 0 100vw", backfaceVisibility: "hidden" }}
                        >
                            <div
                                className="absolute inset-0 opacity-[0.03] pointer-events-none"
                                style={{
                                    backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`
                                }}
                            />

                            <AnimatePresence mode="wait" initial={false}>
                                {locationView === "main" ? (
                                    <m.div
                                        key="location-main"
                                        className="relative z-10 w-full max-w-lg text-center"
                                        initial={prefersReducedMotion ? false : { opacity: 0, x: -20 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        exit={prefersReducedMotion ? { opacity: 0, pointerEvents: "none" } : { opacity: 0, x: -20, pointerEvents: "none" }}
                                        transition={{ duration: prefersReducedMotion ? 0 : 0.3 }}
                                    >
                                        <div className="flex justify-center mb-8 text-brand-bronze">
                                            <MapPin className="h-10 w-10 md:h-12 md:w-12 opacity-90" strokeWidth={1.2} />
                                        </div>

                                        <h3 className="mb-5 text-2xl md:text-3xl font-sans font-light text-foreground tracking-[0.02em]">
                                            定位（可选）
                                        </h3>

                                        <p className="mb-7 text-sm md:text-base text-foreground/75 font-light leading-relaxed tracking-[0.06em] md:tracking-[0.12em]">
                                            授权后可结合当地气候生成更贴合的建议；跳过将使用默认气候参数，不影响完成测肤。
                                        </p>

                                        <div className="grid w-full grid-cols-1 gap-4 text-left">
                                            <button
                                                type="button"
                                                onClick={handleLocationAcceptWrapper}
                                                disabled={isLocating || isFinishing || isAdvancing}
                                                aria-busy={(isLocating || isAdvancing || isFinishing) || undefined}
                                                className="flex min-h-[76px] w-full cursor-pointer items-center justify-between gap-4 rounded-[24px] bg-card px-5 py-4 text-card-foreground transition-colors hover:bg-brand-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70 pc:h-[104px] pc:min-h-0 pc:rounded-[32px] pc:px-8 pc:py-0"
                                            >
                                                <span className="text-sm leading-5 font-normal text-foreground pc:text-[18px] pc:leading-[1.5]">
                                                    {isLocating ? "正在定位..." : "允许定位"}
                                                </span>
                                                <span
                                                    aria-hidden="true"
                                                    className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-bronze-dark pc:size-[28px]"
                                                >
                                                    {isLocating ? (
                                                        <Loader2 className="size-3.5 animate-spin pc:size-4" />
                                                    ) : (
                                                        <ArrowRight className="size-3.5 pc:size-4" strokeWidth={1.8} />
                                                    )}
                                                </span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={handleDecline}
                                                disabled={isFinishing || isAdvancing}
                                                aria-busy={(isFinishing || isAdvancing) || undefined}
                                                className="flex min-h-[76px] w-full cursor-pointer items-center justify-between gap-4 rounded-[24px] bg-card px-5 py-4 text-card-foreground transition-colors hover:bg-brand-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60 pc:h-[104px] pc:min-h-0 pc:rounded-[32px] pc:px-8 pc:py-0"
                                            >
                                                <span className="text-sm leading-5 font-normal text-foreground pc:text-[18px] pc:leading-[1.5]">
                                                    跳过，使用默认气候参数
                                                </span>
                                                <span
                                                    aria-hidden="true"
                                                    className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft pc:size-[28px]"
                                                >
                                                    <ChevronRight className="size-3.5 pc:size-4" strokeWidth={1.8} />
                                                </span>
                                            </button>
                                        </div>

                                        {isFinishing && (
                                            <p
                                                role="status"
                                                aria-live="polite"
                                                className="mt-5 flex shrink-0 items-center justify-center gap-2 text-sm text-brand-ink-soft md:mt-6"
                                            >
                                                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                                                正在进入问卷...
                                            </p>
                                        )}
                                    </m.div>
                                ) : (
                                    <m.div
                                        key="location-region"
                                        className="relative z-10 mx-auto flex h-full w-full max-w-lg flex-col justify-center"
                                        initial={prefersReducedMotion ? false : { opacity: 0, x: 40 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        exit={prefersReducedMotion ? { opacity: 0, pointerEvents: "none" } : { opacity: 0, x: 40, pointerEvents: "none" }}
                                        transition={{ duration: prefersReducedMotion ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }}
                                    >
                                        {/* Region Select Header */}
                                        <div className="shrink-0 pb-7 text-center md:pb-9">
                                            <h3 className="text-2xl font-sans font-light tracking-[0.02em] text-foreground md:text-3xl">选择所在地区</h3>
                                            <p className="mt-4 text-sm font-light leading-relaxed tracking-[0.06em] text-foreground/75 md:text-base md:tracking-[0.12em]">结合当地气候情况，为您提供更精准的分析建议</p>
                                        </div>

                                        {/* Province Select：直接使用系统原生下拉菜单 */}
                                        <div className="shrink-0">
                                            <label htmlFor="onboarding-region" className="sr-only">
                                                选择所在地区
                                            </label>
                                            <div className="relative">
                                                <select
                                                    id="onboarding-region"
                                                    aria-label="选择所在地区"
                                                    defaultValue=""
                                                    disabled={isFinishing || isAdvancing}
                                                    aria-busy={(isFinishing || isAdvancing) || undefined}
                                                    onChange={(event) => {
                                                        if (event.target.value) {
                                                            handleRegionOption(event.target.value);
                                                        }
                                                    }}
                                                    className="h-12 w-full cursor-pointer appearance-none rounded-xl border border-input bg-card/70 pl-4 pr-10 text-base text-foreground outline-none transition-colors focus:border-ring focus:ring-[3px] focus:ring-ring/30 disabled:cursor-wait disabled:opacity-60"
                                                >
                                                    <option value="" disabled>
                                                        选择省份
                                                    </option>
                                                    {regionOptions
                                                        .filter((group) => group.regions.length > 0)
                                                        .map((group) => (
                                                            <optgroup key={group.group} label={group.group}>
                                                                {group.regions.map((region) => (
                                                                    <option key={region} value={region}>
                                                                        {region}
                                                                    </option>
                                                                ))}
                                                            </optgroup>
                                                        ))}
                                                </select>
                                                <ChevronDown
                                                    aria-hidden="true"
                                                    className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-ink-soft/80"
                                                    strokeWidth={1.8}
                                                />
                                            </div>
                                        </div>

                                        {/* Skip / completion status */}
                                        {isFinishing || isAdvancing ? (
                                            <p
                                                role="status"
                                                aria-live="polite"
                                                className="mt-5 flex shrink-0 items-center justify-center gap-2 text-sm text-brand-ink-soft md:mt-6"
                                            >
                                                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                                                {isFinishing ? "正在进入问卷..." : "正在进入下一步..."}
                                            </p>
                                        ) : (
                                            <div className="mt-5 shrink-0 text-center md:mt-6">
                                                <button
                                                    type="button"
                                                    onClick={handleSkipRegion}
                                                    className="inline-flex cursor-pointer items-center gap-1 rounded-sm px-3 py-2 text-sm text-brand-ink-soft transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                >
                                                    暂不提供
                                                    <ChevronRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                                                </button>
                                            </div>
                                        )}
                                    </m.div>
                                )}
                            </AnimatePresence>
                        </div>
                        )}

                        {/* Slide: Legal */}
                        {hasLegalScreen && (
                            <div
                                data-onboarding-slide={currentScreen === "legal"}
                                aria-hidden={currentScreen !== "legal"}
                                inert={currentScreen !== "legal" ? true : undefined}
                                className="h-full flex flex-col items-center overflow-y-auto overscroll-contain px-6 py-24 md:py-28 relative"
                                style={{ backgroundColor: getBgColor(), flex: "0 0 100vw", backfaceVisibility: "hidden" }}
                            >
                                <div
                                    className="absolute inset-0 opacity-[0.03] pointer-events-none"
                                    style={{
                                        backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`
                                    }}
                                />
                                <m.div
                                    className="relative z-10 my-auto w-full max-w-lg text-center"
                                    variants={contentVariants}
                                    initial="hidden"
                                    animate="visible"
                                >
                                    <div className="mb-6 flex justify-center text-brand-bronze">
                                        <ShieldCheck className="h-10 w-10 opacity-90 md:h-12 md:w-12" strokeWidth={1.2} />
                                    </div>

                                    <h3 className="mb-6 text-2xl font-sans font-light tracking-[0.02em] text-foreground md:text-3xl">
                                        服务确认与授权
                                    </h3>

                                    <div className="space-y-3.5">
                                        <label
                                            className={`block cursor-pointer rounded-[24px] px-5 py-4 text-left transition-colors pc:rounded-[32px] pc:px-7 pc:py-6 ${
                                                isAgreed
                                                    ? "bg-brand-selected hover:bg-brand-selected"
                                                    : "bg-card hover:bg-brand-surface-warm"
                                            }`}
                                        >
                                            <div className="flex items-start gap-3.5 md:gap-4">
                                                <Checkbox
                                                    id="legal-agree"
                                                    checked={isAgreed}
                                                    onCheckedChange={(checked) =>
                                                        setIsAgreed(checked === true)
                                                    }
                                                    className={consentCheckboxClass}
                                                />
                                                <span className="min-w-0 flex-1 select-none">
                                                    <span className="block text-[14.5px] font-medium leading-[1.5] text-brand-charcoal">
                                                        年龄与条款确认
                                                    </span>
                                                    <span className="mt-1 block text-[13px] leading-[1.75] text-muted-foreground md:text-sm md:leading-[1.75]">
                                                        根据相关法律法规，请确认您已年满 14 周岁，且已阅读并同意我们的
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                openLegalDoc("privacy");
                                                            }}
                                                            className="mx-1 font-medium text-brand-charcoal underline decoration-brand-charcoal/25 underline-offset-[3px] transition-colors hover:text-brand-primary cursor-pointer"
                                                        >
                                                            隐私政策
                                                        </button>
                                                        与
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                openLegalDoc("terms");
                                                            }}
                                                            className="mx-1 font-medium text-brand-charcoal underline decoration-brand-charcoal/25 underline-offset-[3px] transition-colors hover:text-brand-primary cursor-pointer"
                                                        >
                                                            服务条款
                                                        </button>
                                                        。
                                                    </span>
                                                </span>
                                            </div>
                                        </label>

                                        <label
                                            className={`block cursor-pointer rounded-[24px] px-5 py-4 text-left transition-colors pc:rounded-[32px] pc:px-7 pc:py-6 ${
                                                isSensitiveAgreed
                                                    ? "bg-brand-selected hover:bg-brand-selected"
                                                    : "bg-card hover:bg-brand-surface-warm"
                                            }`}
                                        >
                                            <div className="flex items-start gap-3.5 md:gap-4">
                                                <Checkbox
                                                    id="legal-sensitive-agree"
                                                    checked={isSensitiveAgreed}
                                                    onCheckedChange={(checked) =>
                                                        setIsSensitiveAgreed(checked === true)
                                                    }
                                                    className={consentCheckboxClass}
                                                />
                                                <span className="min-w-0 flex-1 select-none">
                                                    <span className="block text-[14.5px] font-medium leading-[1.5] text-brand-charcoal">
                                                        敏感信息处理授权
                                                    </span>
                                                    <span className="mt-1 block text-[13px] leading-[1.75] text-muted-foreground md:text-sm md:leading-[1.75]">
                                                        我单独同意处理我的面部照片、肤质与健康状况，并用于第三方 AI 服务（DeepSeek/Qwen）分析。
                                                        我理解此类信息属于敏感个人信息；如拒绝，将无法使用 AI 测肤，但不影响其他服务。
                                                    </span>
                                                </span>
                                            </div>
                                        </label>
                                    </div>

                                    <div className="mt-7 flex w-full flex-col items-center gap-2.5">
                                        <button
                                            type="button"
                                            onClick={handleLegalSubmit}
                                            disabled={!isAgreed || !isSensitiveAgreed || isFinishing}
                                            className="flex min-h-[76px] w-full cursor-pointer items-center justify-between gap-4 rounded-[24px] bg-card px-5 py-4 text-left text-card-foreground transition-colors hover:bg-brand-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 pc:h-[104px] pc:min-h-0 pc:rounded-[32px] pc:px-8 pc:py-0"
                                        >
                                            <span className="text-sm leading-5 font-normal text-foreground pc:text-[18px] pc:leading-[1.5]">
                                                {isFinishing ? "处理中..." : "开始测试"}
                                            </span>
                                            <span
                                                aria-hidden="true"
                                                className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-bronze-dark pc:size-[28px]"
                                            >
                                                {isFinishing ? (
                                                    <Loader2 className="size-3.5 animate-spin pc:size-4" />
                                                ) : (
                                                    <ArrowRight className="size-3.5 pc:size-4" strokeWidth={1.8} />
                                                )}
                                            </span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={requestClose}
                                            disabled={isFinishing || isAdvancing}
                                            className="inline-flex cursor-pointer items-center rounded-sm px-3 py-2 text-sm text-brand-ink-soft transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                                        >
                                            暂不测试
                                        </button>
                                    </div>
                                </m.div>
                            </div>
                        )}
                    </div>

                    {/* 切屏推进中的统一即时反馈（slide 动画期间显示；地区选择页用原位状态行） */}
                    {isAdvancing && !isFinishing && !(currentScreen === "location" && locationView === "region") && (
                        <div
                            role="status"
                            aria-live="polite"
                            className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] left-1/2 z-[100004] flex -translate-x-1/2 items-center gap-2 rounded-full bg-brand-charcoal/90 px-4 py-2 text-[12px] font-light tracking-[0.03em] text-white shadow-dialog md:bottom-16"
                        >
                            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                            正在进入下一步...
                        </div>
                    )}

                    {/* ---- Progress Indicators (minimal text) ---- */}
                    <div className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))] md:bottom-8 left-1/2 -translate-x-1/2 z-[110]">
                        <div className="flex items-center gap-3 md:gap-4 text-[11px] md:text-xs tracking-[0.12em]">
                                {screens.map((screen, index) => {
                                    const isActive = index === safeActiveIndex;
                                    const isCompleted = index < safeActiveIndex;
                                    const isClickable =
                                        index <= maxVisitedIndex && !isAdvancing && !isFinishing;
                                    const label = screen === "nickname" ? "称呼" : screen === "location" ? "定位" : "授权";

                                    return (
                                        <div key={screen} className="flex items-center gap-3 md:gap-4">
                                            <button
                                                onClick={() => isClickable && goTo(index)}
                                                disabled={!isClickable}
                                                aria-label={`跳转到第 ${index + 1} 步：${label}`}
                                                className={`flex items-baseline gap-1.5 transition-colors duration-500 focus:outline-none ${
                                                    isActive
                                                        ? "text-brand-bronze-dark"
                                                        : isCompleted
                                                            ? "text-brand-ink-soft hover:text-brand-bronze-dark"
                                                            : "text-muted-foreground"
                                                }`}
                                            >
                                                <span className="text-[9px] md:text-[10px] opacity-60">
                                                    {String(index + 1).padStart(2, "0")}
                                                </span>
                                                <span className={isActive ? "font-medium" : ""}>{label}</span>
                                            </button>

                                            {index < screens.length - 1 && (
                                                <span className="text-border select-none">/</span>
                                            )}
                                        </div>
                                    );
                                })}
                        </div>
                    </div>

                </m.div>
            )}
        </AnimatePresence>
    );
}
