"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ArrowDown, ArrowRight, Gift, Loader2 } from "lucide-react";
import TearTicket from "@/components/ui/TearTicket";
import { getCharacterImage, matchCharacterIP, type IPMatchParams } from "@/lib/result-utils";
import { getSkinTypeByIpKey } from "@/lib/result-content";
import { buildReportShareUrl, createReportQrDataUrl } from "@/lib/report-qr";
import { FOOTER_TYPE_CLASS } from "@/components/website/footer-styles";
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

function TicketSharePrompt({
    mobile = false,
    disabled,
    loading,
    percentileLoading,
    onClick,
    onGift,
}: {
    mobile?: boolean;
    disabled: boolean;
    loading: boolean;
    percentileLoading: boolean;
    onClick: () => void;
    onGift?: () => void;
}) {
    return (
        <div className={cn("flex flex-col items-start", mobile ? "gap-2" : "gap-2.5")}>
            <button
                type="button"
                onClick={onGift}
                disabled={!onGift}
                className={cn(
                    "flex items-center gap-2 tracking-[0.02em] text-[#8E4D55]",
                    mobile ? "text-[12px]" : "text-[16px]",
                    onGift ? "cursor-pointer hover:text-[#173E59]" : "cursor-default",
                )}
            >
                <Gift className={mobile ? "h-4 w-4" : "h-5 w-5"} strokeWidth={1.7} aria-hidden="true" />
                晒证书赢好礼：
            </button>
            <button
                type="button"
                onClick={onClick}
                disabled={disabled}
                aria-busy={disabled}
                className={cn(
                    "inline-flex items-center justify-center gap-2 rounded-full bg-[#AD5565] font-medium tracking-[0.04em] text-white shadow-[0_5px_14px_rgba(143,70,80,0.16)] transition-colors",
                    "hover:bg-[#9C4A59] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173E59]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FBF8F1] disabled:cursor-not-allowed disabled:opacity-65",
                    mobile ? "h-10 px-5 text-[13px]" : "h-[54px] min-w-[220px] px-8 text-[16px]",
                )}
            >
                {disabled && <Loader2 className={cn("animate-spin", mobile ? "h-3.5 w-3.5" : "h-4 w-4")} strokeWidth={2} aria-hidden="true" />}
                {loading ? "生成中..." : percentileLoading ? "排名计算中..." : "点击分享证书"}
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

function Percentile({ percentile, mobile = false }: { percentile: number | null; mobile?: boolean }) {
    if (percentile === null) return null;
    return (
        <div className={cn("w-full", mobile ? "max-w-[220px]" : "max-w-[340px]")}>
            <div className={cn(
                "overflow-hidden rounded-full bg-[#D8DEE4]",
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
    sessionId,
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
    const hasPercentile = typeof percentile === "number" && Number.isFinite(percentile);
    const percentileValue = hasPercentile ? Math.round(percentile) : null;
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
                ctx.fillStyle = "#E9E6E4";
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
        const target = buildReportShareUrl(sessionId);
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
    }, [sessionId]);

    const openReport = () => onOpenReport?.();

    const renderDesktopBody = (imageSrc: string, staticExport = false) => (
        <div className="relative h-full w-full text-[#173E59]">
            <div className="pointer-events-none absolute inset-[22px] rounded-[38px] border border-dashed border-[#173E59]/35" />

            <div className="absolute left-[72px] top-[54px] h-[414px] w-[338px]">
                <div
                    className="absolute inset-0 overflow-hidden rounded-t-[174px] rounded-b-[20px] bg-[#E9E6E4]"
                    style={{ backgroundColor: "#E9E6E4" }}
                >
                    {characterReady && !characterFailed && (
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
                {intro}
            </p>

            <div className="absolute right-[60px] top-[54px]">
                <TicketSharePrompt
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
            <div className="pointer-events-none absolute inset-[19px] rounded-[35px] border border-dashed border-white/40" />

            <div className="absolute left-[58px] top-[62px]">
                <p className="text-[18px] font-medium leading-[1.5] tracking-[0.04em]">
                    拖动撕下票根
                </p>
                <p className="mt-0.5 text-[13.5px] font-light leading-[1.5] tracking-[0.04em] text-white/70">
                    查看完整报告
                </p>
                <ArrowRight className="stub-arrow-right mt-4 h-8 w-8" strokeWidth={1.5} aria-hidden="true" />
            </div>

            <div className="absolute bottom-[46px] left-[58px]">
                <p className="mb-2 text-[11px] font-light tracking-[0.06em] text-white/70">
                    扫码查看
                </p>
                <div className="h-[132px] w-[132px] rounded-[10px] border border-white/20 bg-white p-3">
                    {qrDataUrl && (
                        <Image
                            src={qrDataUrl}
                            alt="扫码查看完整报告"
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
                <span className="[writing-mode:vertical-rl] text-[13px] tracking-[0.32em] text-white/75">
                    SKIN ANALYSIS
                </span>
                <span className="[writing-mode:vertical-rl] text-[32px] font-semibold tracking-[0.1em] text-white">
                    SKIN REPORT
                </span>
            </div>

            <div aria-hidden="true" className="absolute bottom-[46px] right-[48px] flex h-[58px] items-end gap-[2px] opacity-50">
                {BARCODE_BARS.map((width, index) => (
                    <span
                        key={`${width}-${index}`}
                        className="block bg-white/60"
                        style={{ width, height: `${(index % 3 === 0 ? 100 : index % 2 === 0 ? 82 : 68)}%` }}
                    />
                ))}
            </div>


        </div>
    );

    const mobileBody = (
        <div className="relative h-full w-full overflow-hidden text-[#173E59]">
            <div className="pointer-events-none absolute inset-[13px] rounded-[27px] border border-dashed border-[#173E59]/35" />

            <p className="absolute left-[26px] top-[24px] w-[218px] truncate text-[11px] tracking-[0.03em] text-[#173E59]/75">
                {nickname || "用户"}的风格契合报告
            </p>
            <h2 className="absolute left-[22px] top-[45px] w-[236px] text-[42px] font-semibold leading-[0.98] tracking-[-0.055em] text-[#173E59]">
                「{characterName}」
            </h2>

            <div className="absolute right-[17px] top-[48px] h-[190px] w-[146px] overflow-hidden rounded-t-[76px] rounded-b-[12px] bg-[#E9E6E4]">
                {characterReady && !characterFailed && (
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
                        className="absolute bottom-[-1px] left-1/2 h-[104%] w-auto -translate-x-1/2 object-contain"
                    />
                )}
            </div>

            <p className="absolute left-[26px] top-[146px] line-clamp-4 w-[220px] text-[11.5px] leading-[1.65] tracking-[0.01em] text-[#173E59]/75">
                {intro}
            </p>

            <div className="absolute bottom-[108px] left-[26px]">
                <TicketSharePrompt
                    mobile
                    disabled={disabled}
                    loading={isPosterLoading}
                    percentileLoading={isPercentileLoading}
                    onClick={onDownloadPoster}
                    onGift={onGift}
                />
            </div>

            <div className="absolute bottom-[25px] left-[26px]">
                <Percentile percentile={percentileValue} mobile />
            </div>

            <div className="absolute bottom-[20px] right-[22px]">
                <ScoreBadge score={score} mobile />
            </div>


        </div>
    );

    const mobileStub = (
        <div className="relative h-full w-full overflow-hidden text-[#F9F6EE]">
            <div className="pointer-events-none absolute inset-[13px] rounded-[23px] border border-dashed border-white/40" />
            <div className="absolute inset-x-[28px] inset-y-[16px] flex items-center justify-between gap-4">
                <div className="min-w-0">
                    <p className="text-[14px] font-medium leading-[1.45] tracking-[0.03em]">
                        拖动撕下票根
                    </p>
                    <p className="mt-0.5 text-[12px] font-light leading-[1.5] tracking-[0.03em] text-white/70">
                        查看完整报告
                    </p>
                    <ArrowDown className="stub-arrow-down mt-2 h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
                </div>
                <div className="flex shrink-0 flex-col items-center">
                    <div className="h-[88px] w-[88px] rounded-[8px] bg-white p-2">
                        {qrDataUrl && (
                            <Image
                                src={qrDataUrl}
                                alt="扫码查看完整报告"
                                width={416}
                                height={416}
                                unoptimized
                                data-ticket-qr
                                className="h-full w-full rounded-[2px] object-contain"
                            />
                        )}
                    </div>
                    <p className="mt-1 text-[10px] font-light tracking-[0.04em] text-white/70">
                        扫码查看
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
                    className="[filter:drop-shadow(0_24px_42px_rgba(23,62,85,0.16))]"
                    stub={desktopStub}
                >
                    {desktopBody}
                </TearTicket>

                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -left-[29px] top-1/2 h-[58px] w-[58px] -translate-y-1/2 rounded-full bg-brand-canvas"
                />
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-[29px] top-1/2 h-[58px] w-[58px] -translate-y-1/2 rounded-full bg-brand-canvas"
                />

                {onOpenReport && (
                    <button
                        type="button"
                        onClick={openReport}
                        // 按钮在票根外侧：只有视口宽度足够（页面内边距 + 最大卡片宽度 + 按钮外扩）
                        // 时才显示，避免 2xl 常见宽度下被 overflow-x:hidden 裁切。
                        className="absolute -right-[148px] top-1/2 hidden -translate-y-1/2 items-center gap-3 text-[14px] font-medium tracking-[0.03em] text-[#173E59] transition-opacity hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173E59]/40 focus-visible:ring-offset-2 min-[1896px]:flex"
                    >
                        查看完整报告
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#173E59] text-white">
                            <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                        </span>
                    </button>
                )}
            </div>

            <div className="relative mx-auto w-full max-w-[420px] xl:hidden">
                <TearTicket
                    width={420}
                    height={650}
                    stubSize={140}
                    orientation="vertical"
                    radius={30}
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
                    stubBackground="#173E59"
                    border={false}
                    recenter
                    ariaLabel="拖动撕下票根，查看完整报告"
                    onTear={openReport}
                    className="[filter:drop-shadow(0_18px_34px_rgba(23,62,85,0.15))]"
                    stub={mobileStub}
                >
                    {mobileBody}
                </TearTicket>

                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -left-[24px] top-[45%] h-[46px] w-[46px] -translate-y-1/2 rounded-full bg-brand-canvas"
                />
            </div>

            {onOpenReport && (
                <div className="mt-6 flex justify-center xl:hidden">
                    <button
                        type="button"
                        onClick={openReport}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-[#173E59]/25 bg-[#FBF8F1] px-6 text-[13px] font-medium tracking-[0.04em] text-[#173E59] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173E59]/40 focus-visible:ring-offset-2"
                    >
                        查看完整报告
                        <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    </button>
                </div>
            )}

            <div
                id="certificate-ticket-export"
                aria-hidden="true"
                inert
                data-export-character={!characterReady || exportCharacterSrc ? "ready" : "pending"}
                className="pointer-events-none fixed left-[-10000px] top-0 z-[-1] w-[1610px] bg-[#F4F1E8] p-10"
            >
                <div className="relative w-[1530px]">
                    <div className="relative flex h-[505px] w-[1530px] overflow-hidden rounded-[48px] shadow-[0_24px_42px_rgba(23,62,85,0.16)]">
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
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -left-[29px] top-1/2 h-[58px] w-[58px] -translate-y-1/2 rounded-full bg-[#F4F1E8]"
                    />
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-[29px] top-1/2 h-[58px] w-[58px] -translate-y-1/2 rounded-full bg-[#F4F1E8]"
                    />
                </div>
                <p className="mt-7 text-[14px] leading-[1.7] tracking-[0.02em] text-[#173E59]/75">
                    *AI 图像分析结果仅供参考，不构成医疗诊断、治疗建议或处方
                    {certificateMeta ? ` · ${certificateMeta}` : ""}
                </p>
            </div>
        </div>
    );
}

export function CertificateFooter({
    testDate,
    reportId,
    percentileSampleSize,
}: {
    testDate?: string;
    reportId?: string;
    percentileSampleSize?: number;
}) {
    const date = formatCertificateDate(testDate);
    const shortId = shortCertificateReportId(reportId);
    const sampleSize =
        typeof percentileSampleSize === "number" && percentileSampleSize > 0
            ? percentileSampleSize
            : null;
    const meta = [
        date ? `测肤日期 ${date}` : null,
        shortId ? `报告编号 ${shortId}` : null,
        sampleSize ? `样本 ${sampleSize} 位用户` : null,
    ]
        .filter(Boolean)
        .join(" · ");
    return (
        <footer className="mt-auto w-full">
            {/* 与证书票面共用同一套左右留白 + 内容最大宽度，页脚说明左缘/法律链接右缘与票面对齐 */}
            <div className="px-[var(--result-rail-w)]">
                <div className={`mx-auto max-w-[1530px] pb-5 pt-8 text-left leading-[1.7] text-[#173E59]/75 ${FOOTER_TYPE_CLASS}`}>
                    *AI 图像分析结果仅供参考，不构成医疗诊断、治疗建议或处方
                    {meta ? ` · ${meta}` : ""}
                </div>
            </div>
            <div className="w-full bg-[#FFFDF8]">
                <div className="px-[var(--result-rail-w)]">
                    <nav
                        aria-label="法律信息"
                        className={`mx-auto flex max-w-[1530px] flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-4 pb-[var(--chrome-edge-gutter)] text-[#173E59]/75 lg:justify-end ${FOOTER_TYPE_CLASS}`}
                    >
                        <a href="https://nihplod.cn/privacy" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-[#173E59]">
                            隐私政策
                        </a>
                        <span aria-hidden="true" className="text-[#173E59]/25">|</span>
                        <a href="https://nihplod.cn/terms" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-[#173E59]">
                            服务条款
                        </a>
                        <span aria-hidden="true" className="text-[#173E59]/25">|</span>
                        <a href="/faq" className="transition-colors hover:text-[#173E59]">
                            常见问题
                        </a>
                        <span aria-hidden="true" className="text-[#173E59]/25">|</span>
                        <span suppressHydrationWarning>© {new Date().getFullYear()} NIHPLOD. All Rights Reserved.</span>
                    </nav>
                </div>
            </div>
        </footer>
    );
}
