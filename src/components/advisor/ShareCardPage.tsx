"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ArrowDown, ArrowRight, Gift, Loader2 } from "lucide-react";
import TearTicket from "@/components/ui/TearTicket";
import { getCharacterImage, matchCharacterIP, type IPMatchParams } from "@/lib/result-utils";
import { getSkinTypeByIpKey } from "@/lib/result-content";
import { buildReportShareUrl, createReportQrDataUrl } from "@/lib/report-qr";
import { fallbackPercentileForScore } from "@/lib/score-percentile";
import { FOOTER_TEXT_CLASS } from "@/components/website/footer-styles";
import { cn } from "@/lib/utils";

interface ShareCardPageProps {
    nickname: string;
    score?: number;
    percentile?: number | null;
    skinType: string;
    budget?: string;
    skincareFrequency?: string;
    persona?: string;
    gender?: string;
    summary?: string;
    sessionId?: string;
    testDate?: string;
    reportId?: string;
    percentileSampleSize?: number;
    onDownloadPoster: () => void;
    isPosterLoading?: boolean;
    isPercentileLoading?: boolean;
    onOpenReport?: () => void;
    onGift?: () => void;
}

const CHARACTER_FALLBACK = "/images/character/combination/combination_female.webp";

const BARCODE_BARS = [
    2, 1, 3, 1, 2, 4, 1, 2, 1, 3, 2, 1, 4, 1, 2, 3, 1, 2, 4, 1, 2, 1, 3, 2,
];

const TICKET_ACCENT_STYLES: Record<string, { bg: string; hover: string; shadow: string }> = {
    sensitive: {
        bg: "bg-[#9B5A68]",
        hover: "hover:bg-[#8A5160]",
        shadow: "shadow-[0_6px_16px_rgba(155,90,104,0.28)]",
    },
    minimalist: {
        bg: "bg-[#496A7C]",
        hover: "hover:bg-[#3E5B6B]",
        shadow: "shadow-[0_6px_16px_rgba(73,106,124,0.28)]",
    },
    luxury: {
        bg: "bg-[#7E3F55]",
        hover: "hover:bg-[#6E3649]",
        shadow: "shadow-[0_6px_16px_rgba(126,63,85,0.28)]",
    },
    ageless: {
        bg: "bg-[#3E7A6E]",
        hover: "hover:bg-[#356A5F]",
        shadow: "shadow-[0_6px_16px_rgba(62,122,110,0.28)]",
    },
    desert: {
        bg: "bg-[#9A6044]",
        hover: "hover:bg-[#88543B]",
        shadow: "shadow-[0_6px_16px_rgba(154,96,68,0.28)]",
    },
    oily: {
        bg: "bg-[#2F747D]",
        hover: "hover:bg-[#28646C]",
        shadow: "shadow-[0_6px_16px_rgba(47,116,125,0.28)]",
    },
    combination: {
        bg: "bg-[#6E5B85]",
        hover: "hover:bg-[#605074]",
        shadow: "shadow-[0_6px_16px_rgba(110,91,133,0.28)]",
    },
    guardian: {
        bg: "bg-[#416B54]",
        hover: "hover:bg-[#385C48]",
        shadow: "shadow-[0_6px_16px_rgba(65,107,84,0.28)]",
    },
};

function formatCertificateDate(value?: string): string | null {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

function shortCertificateReportId(value?: string): string | null {
    if (!value) return null;
    const compact = value.replace(/[^a-zA-Z0-9]/g, "");
    return compact ? compact.slice(-8).toUpperCase() : null;
}

function firstSentence(text: string): string {
    const trimmed = text.trim();
    const match = trimmed.match(/^[^。！？!?]+[。！？!?]?/);
    return (match?.[0] ?? trimmed).trim();
}

function TicketSharePrompt({
    mobile = false,
    accent,
    disabled,
    loading,
    percentileLoading,
    onClick,
    onGift,
}: {
    mobile?: boolean;
    accent?: string;
    disabled: boolean;
    loading: boolean;
    percentileLoading: boolean;
    onClick: () => void;
    onGift?: () => void;
}) {
    const accentStyle = TICKET_ACCENT_STYLES[accent ?? ""] ?? TICKET_ACCENT_STYLES.sensitive;
    return (
        <div className={cn("flex flex-col", mobile ? "items-center gap-2" : "items-start gap-2.5")}>
            <button
                type="button"
                onClick={onGift}
                disabled={!onGift}
                className={cn(
                    "flex items-center gap-2 tracking-[0.02em] text-[#6F5A41]",
                    mobile ? "text-[17px]" : "text-[16px]",
                    onGift ? "cursor-pointer hover:text-[#173E59]" : "cursor-default",
                )}
            >
                <Gift className={mobile ? "h-[18px] w-[18px]" : "h-5 w-5"} strokeWidth={1.7} aria-hidden="true" />
                晒证书赢好礼
            </button>
            <button
                type="button"
                onClick={onClick}
                disabled={disabled}
                aria-busy={disabled}
                className={cn(
                    "inline-flex items-center justify-center gap-2 rounded-full font-medium tracking-[0.04em] text-[#FBF8F1] transition-colors",
                    accentStyle.bg,
                    accentStyle.hover,
                    accentStyle.shadow,
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173E59]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FBF8F1] disabled:cursor-not-allowed disabled:opacity-65",
                    mobile ? "h-[62px] min-w-[268px] px-9 text-[18px]" : "h-[54px] min-w-[220px] px-8 text-[16px]",
                )}
            >
                {disabled && <Loader2 className={cn("animate-spin", mobile ? "h-[18px] w-[18px]" : "h-4 w-4")} strokeWidth={2} aria-hidden="true" />}
                {loading ? "生成中..." : percentileLoading ? "计算排名中..." : "点击分享证书"}
            </button>
        </div>
    );
}

function ScoreBadge({
    score,
    mobile = false,
}: {
    score?: number;
    mobile?: boolean;
}) {
    return (
        <div className={cn("flex flex-col", mobile ? "items-start" : "items-end")}>
            <p className={cn(
                "tracking-[0.08em] text-[#173E59]/75",
                mobile ? "text-[11px]" : "text-[17px]",
            )}>
                综合评分
            </p>
            <span className={cn(
                "font-semibold leading-none tracking-[-0.045em] tabular-nums text-[#173E59]",
                mobile ? "mt-1 text-[54px]" : "mt-2 text-[92px]",
            )}>
                {typeof score === "number" ? Math.round(score) : "—"}
            </span>
        </div>
    );
}

function Percentile({ percentile, mobile = false }: { percentile: number; mobile?: boolean }) {
    return (
        <div className={cn("w-full", mobile ? "max-w-[220px]" : "max-w-[340px]")}>
            <div className={cn(
                "overflow-hidden rounded-full bg-[#173E59]/12",
                mobile ? "h-[7px] w-[150px]" : "h-[9px] w-[150px]",
            )}>
                <div
                    className="h-full rounded-full bg-[#173E59] transition-[width] duration-700 motion-reduce:transition-none"
                    style={{ width: `${Math.max(2, Math.min(100, percentile))}%` }}
                />
            </div>
            <p className={cn(
                "mt-2.5 flex flex-wrap items-baseline gap-x-1.5 text-[#173E59]",
                mobile ? "text-[12px]" : "text-[17px]",
            )}>
                击败了全国
                <span className={cn("font-semibold tabular-nums", mobile ? "text-[23px]" : "text-[34px]")}>
                    {percentile}%
                </span>
                的用户
            </p>
        </div>
    );
}

export default function ShareCardPage({
    nickname,
    score,
    percentile = null,
    skinType,
    budget,
    skincareFrequency,
    persona,
    gender,
    summary,
    testDate,
    reportId,
    percentileSampleSize,
    onDownloadPoster,
    onGift,
    isPosterLoading = false,
    isPercentileLoading = false,
    onOpenReport,
}: ShareCardPageProps) {
    const ipParams: IPMatchParams = {
        score: score ?? 80,
        skinType,
        budget,
        skincareFrequency,
        persona,
    };
    const characterIp = matchCharacterIP(ipParams);
    const characterName = characterIp.name;
    const characterImage = getCharacterImage({
        ...ipParams,
        gender: gender === "male" ? "male" : "female",
    });
    const faction = getSkinTypeByIpKey(characterIp.key);
    const intro = faction?.m1.intro || faction?.m1.persona || summary || "详细分析见完整报告。";
    const posterIntro = firstSentence(intro);
    const percentileValue =
        typeof percentile === "number" && Number.isFinite(percentile)
            ? Math.round(percentile)
            : fallbackPercentileForScore(typeof score === "number" ? score : 80);
    const disabled = isPosterLoading || isPercentileLoading;
    const characterReady = gender === "male" || gender === "female";

    const [characterSrc, setCharacterSrc] = useState(characterImage);
    const [characterFailed, setCharacterFailed] = useState(false);
    const [exportCharacterSrc, setExportCharacterSrc] = useState<string | null>(null);
    const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
    const certificateDate = formatCertificateDate(testDate);
    const certificateReportId = shortCertificateReportId(reportId);
    const certificateSampleSize =
        typeof percentileSampleSize === "number" && percentileSampleSize > 0
            ? percentileSampleSize
            : null;
    const certificateMeta = [
        certificateDate ? `测肤日期 ${certificateDate}` : null,
        certificateReportId ? `报告编号 ${certificateReportId}` : null,
        certificateSampleSize ? `样本 ${certificateSampleSize} 位用户` : null,
    ]
        .filter(Boolean)
        .join(" · ");

    useEffect(() => {
        setCharacterSrc(characterImage);
        setCharacterFailed(false);
    }, [characterImage]);

    // html-to-image 在部分浏览器中会把透明 WebP 的透明区渲染成黑色；
    // 导出票面使用预先压平到拱形底色的 PNG，页面仍保留透明原图。
    useEffect(() => {
        if (!characterReady || characterFailed) {
            setExportCharacterSrc(null);
            return undefined;
        }
        let active = true;
        let attempts = 0;
        let frame = 0;

        const flatten = () => {
            if (!active) return;
            const image = document.querySelector<HTMLImageElement>(
                "#certificate-ticket-export img[data-character-image]"
            );
            if (!image || !image.complete || !image.naturalWidth) {
                attempts += 1;
                if (attempts < 80) frame = requestAnimationFrame(flatten);
                return;
            }
            try {
                const canvas = document.createElement("canvas");
                canvas.width = 960;
                canvas.height = 1280;
                const ctx = canvas.getContext("2d");
                if (!ctx) return;
                ctx.fillStyle = "#EDE7DC";
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
                if (active) setExportCharacterSrc(canvas.toDataURL("image/png"));
            } catch {
                if (active) setExportCharacterSrc(null);
            }
        };

        frame = requestAnimationFrame(flatten);
        return () => {
            active = false;
            cancelAnimationFrame(frame);
        };
    }, [characterReady, characterFailed, characterSrc]);

    useEffect(() => {
        const target = buildReportShareUrl();
        if (!target) {
            setQrDataUrl(null);
            return undefined;
        }
        let active = true;
        createReportQrDataUrl(target)
            .then((url) => {
                if (active) setQrDataUrl(url);
            })
            .catch(() => {
                if (active) setQrDataUrl(null);
            });
        return () => {
            active = false;
        };
    }, []);

    const openReport = () => onOpenReport?.();

    const renderDesktopBody = (imageSrc: string, staticExport = false) => (
        <div className="relative h-full w-full text-[#173E59]">
            <div className="pointer-events-none absolute inset-[22px] rounded-[38px] border border-dashed border-[#173E59]/25" />

            <div className="absolute left-[72px] top-[54px] h-[414px] w-[338px]">
                <div
                    className="absolute inset-0 overflow-hidden rounded-t-[174px] rounded-b-[20px] bg-[#EDE7DC]"
                    style={{ backgroundColor: "#EDE7DC" }}
                >
                    {!characterFailed && (
                        <Image
                            src={imageSrc}
                            alt={characterName}
                            width={480}
                            height={640}
                            priority
                            data-character-image
                            onError={() => {
                                if (characterSrc !== CHARACTER_FALLBACK) setCharacterSrc(CHARACTER_FALLBACK);
                                else setCharacterFailed(true);
                            }}
                            className="absolute bottom-[-1px] left-1/2 h-[104%] w-auto -translate-x-1/2 object-contain"
                        />
                    )}
                </div>
                <Image
                    src="/images/jzp-eyebrow.png"
                    alt="肌智派"
                    width={256}
                    height={156}
                    className="absolute -bottom-1 left-[190px] h-auto w-[154px]"
                />
            </div>

            <div className="absolute left-[470px] top-[58px] w-[470px]">
                <p className="truncate text-[17px] tracking-[0.035em] text-[#173E59]/75">
                    {nickname || "用户"}的风格契合报告
                </p>
                <h2 className="mt-3 text-[68px] font-semibold leading-[0.98] tracking-[-0.055em] text-[#173E59]">
                    「{characterName}」
                </h2>
            </div>

            <p className="absolute left-[470px] top-[226px] line-clamp-3 w-[470px] text-[16px] leading-[1.62] tracking-[0.012em] text-[#173E59]/78">
                {posterIntro}
            </p>

            <div className="absolute right-[60px] top-[54px]">
                <TicketSharePrompt
                    accent={characterIp.key}
                    disabled={staticExport ? false : disabled}
                    loading={staticExport ? false : isPosterLoading}
                    percentileLoading={staticExport ? false : isPercentileLoading}
                    onClick={onDownloadPoster}
                    onGift={onGift}
                />
            </div>

            <div className="absolute bottom-[60px] left-[470px]">
                <Percentile percentile={percentileValue} />
            </div>

            <div className="absolute bottom-[48px] right-[62px]">
                <ScoreBadge score={score} />
            </div>


        </div>
    );

    const desktopBody = renderDesktopBody(characterSrc);

    const desktopStub = (
        <div className="relative h-full w-full overflow-hidden text-[#F9F6EE]">
            <div className="pointer-events-none absolute inset-[19px] rounded-[35px] border border-dashed border-[#C9A86C]/40" />

            <div className="absolute left-[58px] top-[62px]">
                <p className="text-[18px] font-medium leading-[1.5] tracking-[0.04em]">
                    拖动撕下票根
                </p>
                <p className="mt-0.5 text-[13.5px] font-light leading-[1.5] tracking-[0.04em] text-white/75">
                    查看完整报告
                </p>
                <ArrowRight className="stub-arrow-right mt-4 h-8 w-8" strokeWidth={1.5} aria-hidden="true" />
            </div>

            <div className="absolute bottom-[46px] left-[58px]">
                <p className="mb-2 text-[11px] font-light tracking-[0.06em] text-white/75">
                    肌智派
                </p>
                <div className="h-[132px] w-[132px] rounded-[10px] border border-white/20 bg-white p-3">
                    {qrDataUrl && (
                        <Image
                            src={qrDataUrl}
                            alt="扫码打开肌智派首页"
                            width={416}
                            height={416}
                            unoptimized
                            data-ticket-qr
                            className="h-full w-full rounded-[2px] object-contain"
                        />
                    )}
                </div>
            </div>

            <div className="absolute right-[48px] top-[60px] flex gap-4">
                <span className="[writing-mode:vertical-rl] text-[13px] tracking-[0.32em] text-[#C9A86C]/90">
                    SKIN ANALYSIS
                </span>
                <span className="[writing-mode:vertical-rl] text-[32px] font-semibold tracking-[0.1em] text-[#F9F6EE]">
                    SKIN REPORT
                </span>
            </div>

            <div aria-hidden="true" className="absolute bottom-[46px] right-[48px] flex h-[58px] items-end gap-[2px] opacity-60">
                {BARCODE_BARS.map((width, index) => (
                    <span
                        key={`${width}-${index}`}
                        className="block bg-[#C9A86C]/80"
                        style={{ width, height: `${(index % 3 === 0 ? 100 : index % 2 === 0 ? 82 : 68)}%` }}
                    />
                ))}
            </div>


        </div>
    );

    const mobileBody = (
        <div className="relative h-full w-full overflow-hidden text-[#173E59]">
            <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                viewBox="0 0 420 672"
                preserveAspectRatio="none"
                aria-hidden="true"
            >
                <rect
                    x="13"
                    y="13"
                    width="394"
                    height="646"
                    rx="55"
                    ry="55"
                    fill="none"
                    stroke="#173E59"
                    strokeOpacity="0.28"
                    strokeWidth="1.5"
                    strokeDasharray="7 7"
                />
            </svg>

            <div className="absolute left-0 top-0 z-10 h-[156px] w-[176px] text-white">
                <svg className="absolute inset-0 h-full w-full" viewBox="0 0 176 156" aria-hidden="true">
                    <path d="M0 0 H176 C176 122 137 156 0 156 Z" fill="#173E59" />
                </svg>
                <div className="absolute left-[80px] top-[71px] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center">
                    <p className="text-[16px] leading-none tracking-[0.08em] text-white/80">综合评分</p>
                    <span className="mt-3.5 block text-[52px] font-medium leading-none tracking-[-0.02em] tabular-nums">
                        {typeof score === "number" ? Math.round(score) : "—"}
                    </span>
                </div>
            </div>

            <p className="absolute right-[36px] top-[57px] z-10 flex items-baseline justify-end gap-2 whitespace-nowrap text-[15px] leading-none text-[#173E59]/85">
                击败了全国
                <span className="text-[27px] font-semibold leading-none tabular-nums text-[#173E59]">
                    {percentileValue}%
                </span>
                的用户
            </p>

            <div className="flex h-full w-full flex-col items-center px-[36px] pb-[26px] pt-[156px] text-center">
                <div className="relative flex h-[256px] w-[236px] shrink-0 items-end justify-center">
                    <div
                        aria-hidden="true"
                        className="absolute inset-0 rounded-t-[118px] rounded-b-[20px] bg-[#EDE7DC]"
                    />
                    {!characterFailed && (
                        <Image
                            src={characterSrc}
                            alt={characterName}
                            width={480}
                            height={640}
                            priority
                            onError={() => {
                                if (characterSrc !== CHARACTER_FALLBACK) setCharacterSrc(CHARACTER_FALLBACK);
                                else setCharacterFailed(true);
                            }}
                            className="pointer-events-none absolute bottom-0 left-1/2 z-10 h-[126%] w-auto -translate-x-1/2 translate-y-[4px] object-contain"
                        />
                    )}
                    <Image
                        src="/images/jzp-eyebrow.png"
                        alt="肌智派"
                        width={256}
                        height={156}
                        className="pointer-events-none absolute z-20 -bottom-1 -right-2 h-auto w-[110px]"
                    />
                </div>

                <div className="flex w-full flex-1 flex-col items-center justify-center">
                    <h2 className="text-[40px] font-semibold leading-[0.98] tracking-[-0.045em] text-[#173E59]">
                        「{characterName}」
                    </h2>

                    <p className="mt-3 line-clamp-2 text-balance text-[17px] leading-[1.7] tracking-[0.01em] text-[#173E59]/85">
                        {posterIntro}
                    </p>
                </div>

                <div>
                    <TicketSharePrompt
                        mobile
                        accent={characterIp.key}
                        disabled={disabled}
                        loading={isPosterLoading}
                        percentileLoading={isPercentileLoading}
                        onClick={onDownloadPoster}
                        onGift={onGift}
                    />
                </div>
            </div>
        </div>
    );

    const mobileStub = (
        <div className="relative h-full w-full overflow-hidden text-[#F9F6EE]">
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                    WebkitMaskImage: "radial-gradient(circle 32px at 50% 100%, transparent 0 32px, #000 33px)",
                    maskImage: "radial-gradient(circle 32px at 50% 100%, transparent 0 32px, #000 33px)",
                }}
            >
                <div className="absolute inset-0 bg-[#173E59]" />
                <div className="absolute inset-[13px] rounded-[55px] border border-dashed border-[#C9A86C]/35" />
            </div>
            <div className="absolute inset-x-[36px] bottom-[34px] top-[16px] flex items-center justify-between gap-3 text-left">
                <div className="flex min-w-0 flex-1 flex-col items-start">
                    <p className="flex items-center gap-1.5 text-[20px] font-medium leading-[1.45] tracking-[0.02em]">
                        拖动撕下票根
                        <ArrowDown className="stub-arrow-down h-[20px] w-[20px]" strokeWidth={1.6} aria-hidden="true" />
                    </p>
                    <p className="mt-1.5 text-[18px] font-light leading-[1.5] tracking-[0.02em] text-white/75">
                        查看完整报告
                    </p>
                </div>
                <div aria-hidden="true" className="h-[64px] w-px shrink-0 bg-white/10" />
                <div className="flex shrink-0 flex-col items-center">
                    <div className="h-[108px] w-[108px] rounded-[10px] bg-white p-2">
                        {qrDataUrl && (
                            <Image
                                src={qrDataUrl}
                                alt="扫码打开肌智派首页"
                                width={416}
                                height={416}
                                unoptimized
                                data-ticket-qr
                                className="h-full w-full rounded-[2px] object-contain"
                            />
                        )}
                    </div>
                    <p className="mt-1.5 text-[14px] font-light leading-none tracking-[0.06em] text-white/75">
                        肌智派
                    </p>
                </div>
            </div>
        </div>
    );

    return (
        <div className="w-full" aria-label={`${nickname || "用户"}的肌智派证书`}>
            <div className="relative mx-auto hidden w-full max-w-[1530px] xl:block">
                <TearTicket
                    width={1530}
                    height={505}
                    initialFit={0.78}
                    stubSize={350}
                    radius={48}
                    holes={23}
                    holeSize={3}
                    notch={24}
                    roughness={0.55}
                    tearAngle={20}
                    stretch={32}
                    resistance={0.3}
                    rotate={0}
                    tilt={false}
                    parallax={0}
                    background="#FBF8F1"
                    stubBackground="#173E59"
                    border={false}
                    recenter
                    ariaLabel="拖动撕下票根，查看完整报告"
                    onTear={openReport}
                    className="[filter:drop-shadow(0_24px_42px_rgba(43,35,25,0.14))]"
                    stub={desktopStub}
                >
                    {desktopBody}
                </TearTicket>

            </div>

            <div className="relative mx-auto w-[min(calc(100vw_-_112px),336px)] xl:hidden">
                <TearTicket
                    width={420}
                    height={872}
                    initialFit={0.64}
                    stubSize={200}
                    orientation="vertical"
                    radius={68}
                    holes={17}
                    holeSize={4}
                    notch={17}
                    roughness={0.45}
                    tearAngle={20}
                    stretch={28}
                    resistance={0.32}
                    rotate={0}
                    tilt={false}
                    parallax={0}
                    background="#FBF8F1"
                    stubBackground="transparent"
                    border={false}
                    recenter
                    ariaLabel="拖动撕下票根，查看完整报告"
                    onTear={openReport}
                    className="[filter:drop-shadow(0_18px_34px_rgba(43,35,25,0.13))]"
                    stub={mobileStub}
                >
                    {mobileBody}
                </TearTicket>
            </div>

            <div
                id="certificate-ticket-export"
                aria-hidden="true"
                inert
                data-export-character={!characterReady || exportCharacterSrc ? "ready" : "pending"}
                className="pointer-events-none fixed left-[-10000px] top-0 z-[-1] w-[1610px] bg-[#F4F1E7] p-10"
            >
                <div className="relative w-[1530px]">
                    <div className="relative flex h-[505px] w-[1530px] overflow-hidden rounded-[48px] shadow-[0_24px_42px_rgba(43,35,25,0.14)]">
                        <div className="relative h-full w-[1180px] shrink-0 bg-[#FBF8F1]">
                            {renderDesktopBody(exportCharacterSrc || characterSrc, true)}
                        </div>
                        <div className="relative h-full w-[350px] shrink-0 bg-[#173E59]">
                            {desktopStub}
                        </div>
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-[22px] left-[1179px] top-[22px] w-px border-l border-dashed border-white/45"
                        />
                    </div>
                </div>
                <p className="mt-7 text-[14px] leading-[1.7] tracking-[0.02em] text-[#173E59]/75">
                    *AI 图像分析结果仅供参考，不构成医疗诊断、治疗建议或处方
                    {certificateMeta ? ` · ${certificateMeta}` : ""}
                </p>
            </div>
        </div>
    );
}

export function CertificateFooter() {
    return (
        <footer className="mt-auto w-full bg-card">
            <div className="mx-auto flex w-full max-w-[1200px] items-center justify-center px-4 pb-[calc(var(--chrome-edge-gutter)+env(safe-area-inset-bottom,0px))] pt-[var(--chrome-edge-gutter)] text-center sm:px-6 md:px-10 pc:px-12">
                <p suppressHydrationWarning className={FOOTER_TEXT_CLASS}>
                    © {new Date().getFullYear()} NIHPLOD. All Rights Reserved.
                </p>
            </div>
        </footer>
    );
}
