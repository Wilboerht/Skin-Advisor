"use client";

import {
    ReactNode,
    useCallback,
    useEffect,
    useLayoutEffect,
    useState,
    useSyncExternalStore,
} from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Globe, QrCode } from "lucide-react";
import { shouldShowPcGate } from "@/lib/pc-gate";
import { createReportQrDataUrl } from "@/lib/report-qr";

const FallingText = dynamic(() => import("@/components/website/FallingText"), { ssr: false });

const MINIPROGRAM_QR_SRC =
    process.env.NEXT_PUBLIC_MINIPROGRAM_QR_SRC || "/images/miniprogram-qr.png";

const ALL_FALLING_IMAGES = [
    "oily_female",
    "oily_male",
    "combination_female",
    "combination_male",
    "desert_female",
    "desert_male",
    "minimalist_female",
    "minimalist_male",
    "guardian_female",
    "guardian_male",
    "sensitive_female",
    "sensitive_male",
    "luxury_female",
    "luxury_male",
    "ageless_female",
    "ageless_male",
].map((name) => ({
    src: `/images/character-stickers-outlined/${name}.webp`,
    alt: "肌智派人物形象",
}));

function shuffleFallingImages() {
    const list = [...ALL_FALLING_IMAGES];
    for (let i = list.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
}

const subscribeNoop = () => () => {};
const getServerSnapshot = () => false;

function WeChatIcon({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
            <path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z" />
        </svg>
    );
}

export function PcGateContent({ children }: { children: ReactNode }) {
    const pathname = usePathname();
    const getSnapshot = useCallback(
        () =>
            typeof navigator === "undefined"
                ? false
                : shouldShowPcGate({
                      userAgent: navigator.userAgent,
                      maxTouchPoints: navigator.maxTouchPoints ?? 0,
                      pathname,
                  }),
        [pathname],
    );
    const showPcGate = useSyncExternalStore(subscribeNoop, getSnapshot, getServerSnapshot);

    useLayoutEffect(() => {
        const root = document.documentElement;
        const gate = shouldShowPcGate({
            userAgent: navigator.userAgent,
            maxTouchPoints: navigator.maxTouchPoints ?? 0,
            pathname,
        });
        if (gate) root.setAttribute("data-pc-gate", "on");
        else root.removeAttribute("data-pc-gate");
    }, [pathname]);

    if (showPcGate) return null;
    return <>{children}</>;
}

export function PcGuide() {
    const pathname = usePathname();
    const [siteQr, setSiteQr] = useState<string | null>(null);
    const [siteHost, setSiteHost] = useState("");
    const [mpQrStatus, setMpQrStatus] = useState<"loading" | "ready" | "missing">("loading");
    const [featureTextReady, setFeatureTextReady] = useState(false);
    const [fallingImages, setFallingImages] = useState<typeof ALL_FALLING_IMAGES | null>(null);
    const [fallingReplayKey, setFallingReplayKey] = useState(0);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const active = shouldShowPcGate({
            userAgent: navigator.userAgent,
            maxTouchPoints: navigator.maxTouchPoints ?? 0,
            pathname,
        });
        setFeatureTextReady(active);
        setFallingImages(active ? shuffleFallingImages() : null);
        if (!active) return;

        let cancelled = false;
        setSiteHost(window.location.host);

        const probe = new window.Image();
        probe.onload = () => {
            if (!cancelled) setMpQrStatus("ready");
        };
        probe.onerror = () => {
            if (!cancelled) setMpQrStatus("missing");
        };
        probe.src = MINIPROGRAM_QR_SRC;

        const targetUrl = `${window.location.origin}${window.location.pathname}${window.location.search}`;
        createReportQrDataUrl(targetUrl)
            .then((dataUrl) => {
                if (!cancelled) setSiteQr(dataUrl);
            })
            .catch(() => {});

        return () => {
            cancelled = true;
            probe.onload = null;
            probe.onerror = null;
        };
    }, [pathname]);

    return (
        <div className="pc-guide-root fixed inset-0 z-[var(--z-pc-guide)] overflow-hidden bg-brand-canvas text-brand-charcoal">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                <div
                    className="absolute left-1/2 top-[46%] w-auto min-w-[150vw] max-w-[2800px] -translate-x-1/2 -translate-y-1/2"
                    style={{ opacity: 0.055, filter: "blur(2px)" }}
                >
                    <Image
                        src="/images/N-web.svg"
                        alt=""
                        width={2800}
                        height={800}
                        unoptimized
                        style={{ objectFit: "contain" }}
                        className="h-auto w-full"
                    />
                </div>
            </div>

            {featureTextReady && fallingImages && (
                <div
                    className="pc-falling-layer pointer-events-auto absolute inset-0 z-[5] text-[18px] font-medium tracking-[0.04em] text-brand-charcoal-light/55 2k:text-[26px]"
                    onClick={(event) => {
                        const target = event.target as HTMLElement;
                        if (target.closest("[data-piece]")) return;
                        setFallingImages(shuffleFallingImages());
                        setFallingReplayKey((key) => key + 1);
                    }}
                >
                    <FallingText
                        key={fallingReplayKey}
                        text="专业 AI 测肤|专属顾问|护肤档案 & 计划"
                        separator="|"
                        images={fallingImages}
                        split="words"
                        trigger="auto"
                        variant="text"
                        gravity={1}
                        bounciness={0.2}
                        scatter={0.45}
                        stagger={0.06}
                        draggable
                        cursorPush={0.85}
                        mouseConstraintStiffness={0.35}
                        dropFromAbove
                        randomSpread
                        theme="light"
                        accentColor="#2E4D9E"
                        className="h-full w-full"
                        style={{ fontSize: "inherit" }}
                    />
                </div>
            )}

            <div className="pc-guide-shell pointer-events-none relative z-10 flex h-dvh flex-col">
                <div className="pc-guide-main flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-8 text-[13px] 2k:text-[15px]">
                <div className="flex items-end gap-3">
                    <Image
                        src="/NIHPLOD-logo.svg"
                        alt="NIHPLOD"
                        width={166}
                        height={47}
                        className="h-[40px] w-auto sm:h-[44px] 2k:h-[54px]"
                    />
                    <span aria-hidden="true" className="mb-[7px] h-7 w-px bg-brand-tan/70 sm:mb-[8px] 2k:mb-[10px] 2k:h-8" />
                    <Image
                        src="/images/jzp-eyebrow.png"
                        alt="肌智派"
                        width={256}
                        height={156}
                        className="h-[58px] w-auto object-contain sm:h-[64px] 2k:h-[78px]"
                    />
                </div>

                <h1 className="mt-9 text-center text-[clamp(24px,2.4vw,34px)] font-semibold leading-[1.3] tracking-[0.04em] text-brand-primary 2k:mt-11 2k:text-[clamp(34px,2.2vw,42px)]">
                    手机扫码，<span className="text-brand-royal">开启专属护肤体验</span>
                </h1>

                <div className="mt-9 grid grid-cols-1 justify-items-center gap-5 sm:grid-cols-2 2k:mt-11 2k:gap-7">
                    <div className="w-[clamp(260px,18vw,330px)] rounded-[28px] border border-brand-border/80 bg-brand-dialog p-5 shadow-[0_1px_2px_rgba(23,62,85,0.06),0_10px_22px_-18px_rgba(23,62,85,0.28)] 2k:rounded-[32px] 2k:p-6">
                        <div className="flex items-center justify-between gap-2 px-0.5">
                            <div className="flex items-center gap-2.5">
                                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-selected text-brand-charcoal 2k:h-10 2k:w-10">
                                    <WeChatIcon className="h-[18px] w-[18px] 2k:h-5 2k:w-5" />
                                </span>
                                <h2 className="text-[16px] font-medium tracking-[0.03em] text-brand-charcoal 2k:text-[18px]">
                                    微信小程序
                                </h2>
                            </div>
                            <span className="text-[11px] font-medium tracking-[0.08em] text-brand-bronze-dark 2k:text-[12px]">
                                推荐
                            </span>
                        </div>
                        <div className="relative mx-auto mt-4 aspect-square w-full overflow-hidden rounded-[22px] border border-brand-border bg-white p-3.5 2k:mt-5 2k:p-4">
                            {mpQrStatus === "ready" ? (
                                <Image
                                    src={MINIPROGRAM_QR_SRC}
                                    alt="微信小程序「肌智派」二维码"
                                    fill
                                    unoptimized
                                    sizes="(min-width: 1920px) 282px, 230px"
                                    className="object-contain"
                                />
                            ) : mpQrStatus === "missing" ? (
                                <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl bg-brand-surface-warm px-2 text-center">
                                    <QrCode className="h-11 w-11 text-brand-bronze 2k:h-12 2k:w-12" strokeWidth={1.4} />
                                    <p className="text-[13px] font-medium text-brand-charcoal 2k:text-[14px]">
                                        微信搜索小程序
                                    </p>
                                    <p className="text-[15px] font-semibold text-brand-primary 2k:text-[16px]">
                                        「肌智派」
                                    </p>
                                </div>
                            ) : (
                                <div className="flex h-full w-full items-center justify-center rounded-xl bg-brand-surface-warm">
                                    <QrCode className="h-12 w-12 text-brand-tan opacity-60 2k:h-14 2k:w-14" strokeWidth={1.4} />
                                </div>
                            )}
                        </div>
                        <div className="mt-4 text-center 2k:mt-5">
                            <p className="text-[13px] font-medium tracking-[0.02em] text-brand-charcoal 2k:text-[14px]">
                                打开微信「扫一扫」
                            </p>
                            <p className="mt-0.5 text-[11.5px] font-light tracking-[0.02em] text-brand-ink-soft 2k:text-[12.5px]">
                                进入「肌智派」小程序
                            </p>
                        </div>
                    </div>

                    <div className="w-[clamp(260px,18vw,330px)] rounded-[28px] border border-brand-border/80 bg-brand-dialog p-5 shadow-[0_1px_2px_rgba(23,62,85,0.06),0_10px_22px_-18px_rgba(23,62,85,0.28)] 2k:rounded-[32px] 2k:p-6">
                        <div className="flex items-center justify-between gap-2 px-0.5">
                            <div className="flex items-center gap-2.5">
                                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-selected text-brand-charcoal 2k:h-10 2k:w-10">
                                    <Globe className="h-[18px] w-[18px] 2k:h-5 2k:w-5" strokeWidth={1.7} />
                                </span>
                                <h2 className="text-[16px] font-medium tracking-[0.03em] text-brand-charcoal 2k:text-[18px]">
                                    手机网页版
                                </h2>
                            </div>
                        </div>
                        <div className="relative mx-auto mt-4 aspect-square w-full overflow-hidden rounded-[22px] border border-brand-border bg-white p-3.5 2k:mt-5 2k:p-4">
                            {siteQr ? (
                                <Image
                                    src={siteQr}
                                    alt="NIHPLOD 肌智派手机版网页二维码"
                                    width={416}
                                    height={416}
                                    unoptimized
                                    className="h-full w-full object-contain"
                                />
                            ) : (
                                <div className="flex h-full w-full items-center justify-center rounded-xl bg-brand-surface-warm">
                                    <QrCode className="h-12 w-12 text-brand-tan opacity-60 2k:h-14 2k:w-14" strokeWidth={1.4} />
                                </div>
                            )}
                        </div>
                        <div className="mt-4 text-center 2k:mt-5">
                            <p className="text-[13px] font-medium tracking-[0.02em] text-brand-charcoal 2k:text-[14px]">
                                手机打开当前页面
                            </p>
                            <p className="mt-0.5 truncate text-[11.5px] font-light tracking-[0.02em] text-brand-ink-soft 2k:text-[12.5px]">
                                {siteHost || "手机相机或浏览器扫码"}
                            </p>
                        </div>
                    </div>
                    </div>

                </div>

                <footer className="pointer-events-auto flex shrink-0 flex-col items-center gap-1.5 px-6 py-3.5 text-center text-xs font-light tracking-[0.06em] text-brand-ink-soft/60">
                    <p className="text-brand-ink-soft/80">
                        *肌智派是 NIHPLOD 面向消费者提供的面部测肤及护肤顾问平台
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
                        <a
                            href="http://www.beian.gov.cn/portal/registerSystemInfo"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 transition-colors hover:text-brand-ink-soft/80"
                        >
                            <Image src="/images/beian.webp" alt="" width={12} height={12} className="h-3 w-3 opacity-50" />
                            <span>沪公网安备31010702010178号</span>
                        </a>
                        <span aria-hidden="true" className="text-brand-tan/45">|</span>
                        <a
                            href="https://beian.miit.gov.cn/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="transition-colors hover:text-brand-ink-soft/80"
                        >
                            沪ICP备2026014764号-1
                        </a>
                    </div>
                </footer>
            </div>
        </div>
    );
}
