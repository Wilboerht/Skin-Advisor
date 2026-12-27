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
import { ArrowLeftRight, Globe, Link2, QrCode, ScanLine } from "lucide-react";
import { shouldShowPcGate } from "@/lib/pc-gate";
import BorderGlow from "@/components/website/BorderGlow";

const SideRays = dynamic(() => import("@/components/website/SideRays"), { ssr: false });

const MINIPROGRAM_QR_SRC = process.env.NEXT_PUBLIC_MINIPROGRAM_QR_SRC || "";

const subscribeNoop = () => () => {};
const getServerSnapshot = () => false;

function QrCenterLogo() {
    return (
        <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
            <span className="flex w-[24%] items-center justify-center bg-white p-1">
                <Image
                    src="/images/pc-gate-qr-logo.jpg"
                    alt=""
                    width={640}
                    height={640}
                    unoptimized
                    draggable={false}
                    className="h-auto w-full object-contain"
                />
            </span>
        </span>
    );
}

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
    const [showWeb, setShowWeb] = useState(false);
    const [gateActive, setGateActive] = useState(false);

    const handleFlip = () => {
        setShowWeb((prev) => !prev);
    };


    useEffect(() => {
        if (typeof window === "undefined") return;
        const active = shouldShowPcGate({
            userAgent: navigator.userAgent,
            maxTouchPoints: navigator.maxTouchPoints ?? 0,
            pathname,
        });
        setGateActive(active);
        if (!active) return;

        let cancelled = false;
        setSiteHost(window.location.host);

        let probe: HTMLImageElement | null = null;
        if (MINIPROGRAM_QR_SRC) {
            probe = new window.Image();
            probe.onload = () => {
                if (!cancelled) setMpQrStatus("ready");
            };
            probe.onerror = () => {
                if (!cancelled) setMpQrStatus("missing");
            };
            probe.src = MINIPROGRAM_QR_SRC;
        } else {
            setMpQrStatus("missing");
        }

        const targetUrl = `${window.location.origin}${window.location.pathname}${window.location.search}`;
        void import("@/lib/report-qr")
            .then(({ createReportQrDataUrl }) =>
                createReportQrDataUrl(targetUrl, { margin: 0, errorCorrectionLevel: "H" }),
            )
            .then((dataUrl) => {
                if (!cancelled) setSiteQr(dataUrl);
            })
            .catch(() => {});

        return () => {
            cancelled = true;
            if (probe) {
                probe.onload = null;
                probe.onerror = null;
            }
        };
    }, [pathname]);

    return (
        <div className="pc-guide-root fixed inset-0 z-[var(--z-pc-guide)] overflow-y-auto overflow-x-hidden bg-[#EDE9DF] text-brand-charcoal">
            <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 left-0 z-0 h-[clamp(240px,42vh,460px)] w-[clamp(400px,58vw,900px)] max-w-full"
                style={{
                    backgroundImage: "radial-gradient(rgba(23,62,85,0.2) 1px, transparent 1px)",
                    backgroundSize: "18px 18px",
                    WebkitMaskImage:
                        "radial-gradient(ellipse 92% 92% at 0% 100%, #000 0%, rgba(0,0,0,0.55) 42%, transparent 76%)",
                    maskImage:
                        "radial-gradient(ellipse 92% 92% at 0% 100%, #000 0%, rgba(0,0,0,0.55) 42%, transparent 76%)",
                }}
            />
            <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 z-0 h-[clamp(240px,42vh,460px)] w-[clamp(400px,58vw,900px)] max-w-full"
                style={{
                    backgroundImage: "radial-gradient(rgba(23,62,85,0.2) 1px, transparent 1px)",
                    backgroundSize: "18px 18px",
                    WebkitMaskImage:
                        "radial-gradient(ellipse 92% 92% at 100% 100%, #000 0%, rgba(0,0,0,0.55) 42%, transparent 76%)",
                    maskImage:
                        "radial-gradient(ellipse 92% 92% at 100% 100%, #000 0%, rgba(0,0,0,0.55) 42%, transparent 76%)",
                }}
            />
            {gateActive && (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute right-0 top-0 z-0 h-[min(78vh,780px)] w-[min(52vw,820px)] overflow-hidden"
                    style={{
                        WebkitMaskImage:
                            "radial-gradient(ellipse 100% 100% at 100% 0%, #000 0%, #000 30%, rgba(0,0,0,0.62) 60%, transparent 100%)",
                        maskImage:
                            "radial-gradient(ellipse 100% 100% at 100% 0%, #000 0%, #000 30%, rgba(0,0,0,0.62) 60%, transparent 100%)",
                    }}
                >
                    <SideRays
                        rayColor1="#EBD9BD"
                        rayColor2="#9FB5DE"
                        rayColor3="#D8B98B"
                        rayColor4="#C8D4EC"
                        blend={0.48}
                        origin="top-right"
                        speed={0.75}
                        intensity={2.0}
                        spread={2.8}
                        density={3.4}
                        sharpness={0.42}
                        falloff={1.0}
                        glow={0.32}
                        saturation={0.98}
                        dust={0.18}
                        followMouse={false}
                        intro
                        lightMode
                        opacity={0.72}
                        maxDevicePixelRatio={2}
                        className="h-full w-full"
                    />
                    </div>
            )}

            <div className="pc-guide-shell pointer-events-none relative z-10 flex min-h-dvh flex-col">
                <div className="pc-guide-main flex flex-1 flex-col items-center justify-center px-6 py-8 text-[13px] 2k:text-[15px]">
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

                <h1 className="mt-9 whitespace-nowrap text-center leading-[1.3] tracking-[0.03em] 2k:mt-11">
                    <span className="text-[clamp(13px,4.6vw,21px)] font-medium text-brand-primary 2k:text-[clamp(30px,1.9vw,38px)]">
                        手机扫码，
                    </span>
                    <span className="text-[clamp(16px,5.8vw,26px)] font-semibold text-brand-royal 2k:text-[clamp(38px,2.4vw,48px)]">
                        开启专属您的护肤体验
                    </span>
                </h1>

                <div className="pointer-events-auto mt-7 flex flex-col items-center 2k:mt-9">
                    <BorderGlow
                        className="group w-[min(92vw,420px)] p-4 sm:w-[min(92vw,580px)] sm:p-5 2k:w-[min(92vw,640px)] 2k:p-6"
                        backgroundColor="#FBF8F1"
                        borderRadius={28}
                        edgeSensitivity={24}
                        glowColor="215 60 72"
                        glowRadius={24}
                        glowIntensity={0.9}
                        coneSpread={28}
                        colors={["#2E4D9E", "#C9A46A", "#173E59"]}
                        fillOpacity={0.06}
                        idleGlow={0.24}
                        animated={gateActive}
                    >
                        <div className="[perspective:1400px]">
                            <div
                                role="button"
                                tabIndex={0}
                                aria-label={
                                    showWeb
                                        ? "当前显示手机网页版二维码，点击翻转查看微信小程序二维码"
                                        : "当前显示微信小程序二维码，点击翻转查看手机网页版二维码"
                                }
                                onClick={handleFlip}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                        event.preventDefault();
                                        handleFlip();
                                    }
                                }}
                                className="relative grid cursor-pointer select-none rounded-[20px] outline-none motion-safe:transition-transform motion-safe:duration-200 motion-safe:active:scale-[0.995] focus-visible:ring-2 focus-visible:ring-brand-royal/40 focus-visible:ring-offset-2"
                            >
                                <div
                                    className="col-start-1 row-start-1 grid grid-cols-1 [transform-style:preserve-3d] motion-safe:transition-transform motion-safe:duration-[560ms] motion-safe:ease-[cubic-bezier(0.45,0,0.2,1)] will-change-transform"
                                    style={{
                                        transform: showWeb ? "rotateY(180deg)" : "rotateY(0deg)",
                                        transformStyle: "preserve-3d",
                                    }}
                                >
                                <div
                                    aria-hidden={showWeb}
                                    inert={showWeb ? true : undefined}
                                    className={`col-start-1 row-start-1 [backface-visibility:hidden] ${showWeb ? "pointer-events-none" : ""}`}
                                    style={{
                                        transform: "rotateY(0deg)",
                                        backfaceVisibility: "hidden",
                                        WebkitBackfaceVisibility: "hidden",
                                    }}
                                >
                                    <div className="grid grid-cols-1 items-stretch gap-5 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-7 2k:grid-cols-[240px_minmax(0,1fr)]">
                                        <div className="relative mx-auto aspect-square w-full max-w-[220px] self-start overflow-hidden rounded-[24px] border border-brand-border/80 bg-white p-[22px] shadow-[inset_0_1px_2px_rgba(23,62,85,0.04)] sm:mx-0 sm:max-w-none 2k:rounded-[28px]">
                                            {mpQrStatus === "ready" ? (
                                                <Image
                                                    src={MINIPROGRAM_QR_SRC}
                                                    alt="微信小程序「肌智派」二维码"
                                                    fill
                                                    unoptimized
                                                    draggable={false}
                                                    sizes="(min-width: 1920px) 208px, 190px"
                                                    className="object-contain"
                                                />
                                            ) : mpQrStatus === "missing" ? (
                                                <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 rounded-[18px] bg-brand-surface-warm/60 px-3 text-center">
                                                    <span className="mb-1 flex h-9 w-9 items-center justify-center rounded-full bg-brand-dialog text-brand-bronze ring-1 ring-brand-border/70">
                                                        <QrCode className="h-[18px] w-[18px]" strokeWidth={1.5} />
                                                    </span>
                                                    <p className="text-[11.5px] font-medium text-brand-charcoal">微信搜索小程序</p>
                                                    <p className="text-[16px] font-semibold text-brand-primary">「肌智派」</p>
                                                </div>
                                            ) : (
                                                <div className="flex h-full w-full items-center justify-center rounded-[18px] bg-brand-surface-warm">
                                                    <QrCode className="h-10 w-10 text-brand-tan opacity-60" strokeWidth={1.4} />
                                                </div>
                                            )}
                                            {mpQrStatus === "ready" && <QrCenterLogo />}
                                        </div>
                                        <div className="flex min-w-0 flex-col sm:py-[22px]">
                                            <div className="flex items-center gap-2">
                                                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-selected text-brand-charcoal ring-1 ring-brand-border/50">
                                                    <WeChatIcon className="h-4 w-4" />
                                                </span>
                                                <span className="text-[13px] font-medium tracking-[0.02em] text-brand-charcoal">
                                                    微信小程序
                                                </span>
                                                <span className="ml-1 rounded-full border border-brand-bronze/25 bg-brand-bronze/[0.06] px-2 py-0.5 text-[10px] font-medium tracking-[0.06em] text-brand-bronze-dark">
                                                    专属顾问
                                                </span>
                                            </div>
                                            <h2 className="mt-4 text-[clamp(21px,1.8vw,25px)] font-semibold leading-[1.3] tracking-[0.02em] text-brand-primary">
                                                打开微信「扫一扫」
                                            </h2>
                                            <p className="mt-2.5 text-[12.5px] font-light leading-[1.85] tracking-[0.01em] text-muted-foreground">
                                                <span className="block">扫描二维码，进入「肌智派」小程序</span>
                                                <span className="block">开启 AI 测肤与专属护肤体验</span>
                                            </p>
                                            <div className="mt-auto flex items-center justify-between gap-3 pt-4 text-[11px] font-light tracking-[0.02em] text-muted-foreground">
                                                <span className="inline-flex min-w-0 items-center gap-1.5 text-brand-ink-soft/80">
                                                    <ScanLine className="h-3 w-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                                                    <span className="truncate">微信扫一扫</span>
                                                </span>
                                                <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-brand-bronze-dark">
                                                    查看手机网页版
                                                    <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div
                                    aria-hidden={!showWeb}
                                    inert={!showWeb ? true : undefined}
                                    className={`col-start-1 row-start-1 [backface-visibility:hidden] ${!showWeb ? "pointer-events-none" : ""}`}
                                    style={{
                                        transform: "rotateY(180deg)",
                                        backfaceVisibility: "hidden",
                                        WebkitBackfaceVisibility: "hidden",
                                    }}
                                >
                                    <div className="grid grid-cols-1 items-stretch gap-5 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-7 2k:grid-cols-[240px_minmax(0,1fr)]">
                                        <div className="relative mx-auto aspect-square w-full max-w-[220px] self-start overflow-hidden rounded-[24px] border border-brand-border/80 bg-white p-[22px] shadow-[inset_0_1px_2px_rgba(23,62,85,0.04)] sm:mx-0 sm:max-w-none 2k:rounded-[28px]">
                                            {siteQr ? (
                                                <Image
                                                    src={siteQr}
                                                    alt="NIHPLOD 肌智派手机版网页二维码"
                                                    width={416}
                                                    height={416}
                                                    unoptimized
                                                    draggable={false}
                                                    className="h-full w-full object-contain"
                                                />
                                            ) : (
                                                <div className="flex h-full w-full items-center justify-center rounded-[18px] bg-brand-surface-warm">
                                                    <QrCode className="h-10 w-10 text-brand-tan opacity-60" strokeWidth={1.4} />
                                                </div>
                                            )}
                                            {siteQr && <QrCenterLogo />}
                                        </div>
                                        <div className="flex min-w-0 flex-col sm:py-[22px]">
                                            <div className="flex items-center gap-2">
                                                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-selected text-brand-charcoal ring-1 ring-brand-border/50">
                                                    <Globe className="h-4 w-4" strokeWidth={2} />
                                                </span>
                                                <span className="text-[13px] font-medium tracking-[0.02em] text-brand-charcoal">
                                                    手机网页版
                                                </span>
                                                <span className="ml-1 rounded-full border border-brand-bronze/25 bg-brand-bronze/[0.06] px-2 py-0.5 text-[10px] font-medium tracking-[0.06em] text-brand-bronze-dark">
                                                    打卡有礼
                                                </span>
                                            </div>
                                            <h2 className="mt-4 text-[clamp(21px,1.8vw,25px)] font-semibold leading-[1.3] tracking-[0.02em] text-brand-primary">
                                                手机打开当前页面
                                            </h2>
                                            <p className="mt-2.5 text-[12.5px] font-light leading-[1.85] tracking-[0.01em] text-muted-foreground">
                                                <span className="block">扫描二维码，用手机浏览器打开</span>
                                                <span className="block">继续专属测肤体验</span>
                                            </p>
                                            <div className="mt-auto flex items-center justify-between gap-3 pt-4 text-[11px] font-light tracking-[0.02em] text-muted-foreground">
                                                <span
                                                    className="inline-flex min-w-0 items-center gap-1.5 text-brand-ink-soft/80"
                                                    title={siteHost || undefined}
                                                >
                                                    <Link2 className="h-3 w-3 shrink-0" strokeWidth={1.7} aria-hidden="true" />
                                                    <span className="truncate">{siteHost || "当前页面"}</span>
                                                </span>
                                                <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-brand-bronze-dark">
                                                    查看微信小程序
                                                    <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                </div>
                            </div>
                        </div>
                    </BorderGlow>
                </div>

                </div>

                <footer className="pointer-events-auto mt-auto flex shrink-0 flex-col items-center gap-1.5 px-6 py-3.5 text-center text-xs font-light tracking-[0.06em] text-brand-ink-soft/60">
                    <p className="text-brand-ink-soft/80">
                        *肌智派是 NIHPLOD 面向消费者提供的面部测肤及护肤顾问平台
                    </p>
                    <nav
                        aria-label="备案与法律信息"
                        className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1"
                    >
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
                        <span aria-hidden="true" className="text-brand-tan/45">|</span>
                        <a
                            href="https://nihplod.cn/privacy"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="transition-colors hover:text-brand-ink-soft/80"
                        >
                            隐私政策
                        </a>
                        <span aria-hidden="true" className="text-brand-tan/45">|</span>
                        <a
                            href="https://nihplod.cn/terms"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="transition-colors hover:text-brand-ink-soft/80"
                        >
                            服务条款
                        </a>
                    </nav>
                </footer>
            </div>
        </div>
    );
}
