"use client";

import { createElement, memo, useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { FlowChrome } from "@/components/advisor/FlowChrome";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { getSkinTypeByIpKey } from "@/lib/result-content";
import { getFactionIcon } from "@/components/website/faction-icons";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { cn } from "@/lib/utils";

/**
 * 分析等待页（设计稿 7）：
 * - 等待时以错落双卡展示派系角色（左图右文 / 左文右图），定时轮换 4 组派系
 * - 底部左对齐：了解 8 大肌肤派系入口 + 进度条 + 状态文案
 * - 全站统一顶栏 / 页脚
 */
interface AnalysisPersona {
    key: "desert" | "oily" | "guardian" | "sensitive" | "minimalist" | "luxury" | "ageless" | "combination";
    name: string;
    desc: string;
    icon: ReturnType<typeof getFactionIcon>;
}

const PERSONA_KEYS: AnalysisPersona["key"][] = [
    "desert",
    "oily",
    "guardian",
    "sensitive",
    "minimalist",
    "luxury",
    "ageless",
    "combination",
];

const FALLBACK_NAMES: Record<AnalysisPersona["key"], string> = {
    desert: "沙漠派",
    oily: "油条派",
    guardian: "守护派",
    sensitive: "敏敏派",
    minimalist: "极简派",
    luxury: "奢华派",
    ageless: "冻龄派",
    combination: "混合派",
};

const PERSONAS: AnalysisPersona[] = PERSONA_KEYS.map((key) => {
    const data = getSkinTypeByIpKey(key);
    return {
        key,
        name: data?.typeName || FALLBACK_NAMES[key],
        desc: data?.m1?.persona || "",
        icon: getFactionIcon(key),
    };
});

const getPersona = (key: AnalysisPersona["key"]) =>
    PERSONAS.find((persona) => persona.key === key) ?? PERSONAS[0];

/** 每组两人：首屏与设计稿一致（沙漠派 / 油条派） */
const ANALYSIS_PAIRS: [AnalysisPersona, AnalysisPersona][] = [
    [getPersona("desert"), getPersona("oily")],
    [getPersona("guardian"), getPersona("sensitive")],
    [getPersona("minimalist"), getPersona("luxury")],
    [getPersona("ageless"), getPersona("combination")],
];

const PERSONA_ROTATE_MS = 6500;

interface AnalyzingOverlayProps {
    progress: number;
    /** 分析阶段：用于阶段清单与进度文案，避免仅凭模拟进度判断 */
    status?: "idle" | "preparing" | "analyzing_face" | "analyzing_skin" | "completed" | "error";
    onCancel?: () => void;
    queuePosition?: number;
    queueWaitSeconds?: number;
    /** 等待时了解派系入口：打开派系介绍弹层 */
    onShowSkinTypes?: () => void;
    /** 嵌套弹层（派系介绍/离开确认）打开时暂停外层焦点圈定，避免与内层抢焦点 */
    focusTrapEnabled?: boolean;
}

export function AnalyzingOverlay({
    progress,
    status,
    onCancel,
    queuePosition,
    queueWaitSeconds,
    onShowSkinTypes,
    focusTrapEnabled = true,
}: AnalyzingOverlayProps) {
    const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
    const [showExitHint, setShowExitHint] = useState(false);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [isExiting, setIsExiting] = useState(false);
    const [gender, setGender] = useState<"female" | "male">("female");
    const [pairIndex, setPairIndex] = useState(0);
    const prefersReducedMotion = usePrefersReducedMotion();
    const overlayRef = useFocusTrap<HTMLDivElement>(focusTrapEnabled && !showLeaveConfirm);

    useEffect(() => {
        const startedAt = Date.now();
        const timer = setInterval(() => {
            setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
        }, 1000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEYS.ADVISOR_GENDER);
            if (saved === "male" || saved === "female") setGender(saved);
        } catch {
            /* ignore */
        }
    }, []);

    // 定时轮换派系组，避免等待过程静态枯燥
    useEffect(() => {
        if (prefersReducedMotion) return;
        const timer = setInterval(() => {
            setPairIndex((current) => (current + 1) % ANALYSIS_PAIRS.length);
        }, PERSONA_ROTATE_MS);
        return () => clearInterval(timer);
    }, [prefersReducedMotion]);

    // 预取下一组角色图片，切换时无空窗
    useEffect(() => {
        const nextPair = ANALYSIS_PAIRS[(pairIndex + 1) % ANALYSIS_PAIRS.length];
        for (const persona of nextPair) {
            const image = new globalThis.Image();
            image.src = `/images/character/${persona.key}/${persona.key}_${gender}.webp`;
        }
    }, [pairIndex, gender]);

    useEffect(() => {
        if (!isExiting) return;
        const timeout = setTimeout(() => setIsExiting(false), 8000);
        return () => clearTimeout(timeout);
    }, [isExiting]);

    useEffect(() => {
        if (!onCancel) return;
        const timer = setTimeout(() => setShowExitHint(true), 20000);
        return () => clearTimeout(timer);
    }, [onCancel]);

    const getStatusText = useCallback((p: number) => {
        if (p < 45) return "正在阅读您的肌肤故事...";
        if (p < 60) return "正在为您匹配最合适的护理方案...";
        if (p < 75) return "正在梳理专属于您的护肤建议...";
        if (p < 90) return "AI 顾问正在深入分析您的肌肤数据...";
        if (p < 100) return "正在生成您的专属护肤报告...";
        return "报告已就绪，即将呈现...";
    }, []);

    const [firstPersona, secondPersona] = ANALYSIS_PAIRS[pairIndex];

    const handleExit = () => {
        if (!onCancel || isExiting) return;
        setShowLeaveConfirm(true);
    };

    return (
        <div
            ref={overlayRef}
            role="dialog"
            aria-modal="true"
            aria-label="正在生成专属护肤报告"
            aria-busy="true"
            tabIndex={-1}
            className="fixed inset-0 z-[200] bg-brand-canvas outline-none"
        >
            <span tabIndex={0} className="sr-only">
                分析等待页
            </span>
            <FlowChrome
                onExit={onCancel ? handleExit : undefined}
                exitDisabled={isExiting}
                showFooter
                className="bg-brand-canvas"
            >
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6 pt-4 md:px-10 md:pb-8 md:pt-6">
                    <div className="mx-auto flex w-full max-w-[430px] flex-1 flex-col md:max-w-[460px]">
                        {/* 派系错落展示：左图右文 / 左文右图 */}
                        <div
                            key={pairIndex}
                            className="flex flex-1 flex-col justify-center py-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500 md:py-8"
                            aria-label="肌肤派系角色"
                        >
                            <div className="flex items-center justify-between gap-3 md:gap-5">
                                <PersonaFigure
                                    persona={firstPersona}
                                    gender={gender}
                                    className="w-[43%] max-w-[190px]"
                                />
                                <PersonaCopy persona={firstPersona} />
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-3 md:mt-2 md:gap-5">
                                <PersonaCopy persona={secondPersona} />
                                <PersonaFigure
                                    persona={secondPersona}
                                    gender={gender}
                                    className="w-[43%] max-w-[190px]"
                                />
                            </div>
                        </div>

                        {/* 底部：入口 + 进度 + 状态 */}
                        <div className="mt-auto w-full shrink-0 pt-6 md:pt-8">
                            <button
                                type="button"
                                onClick={onShowSkinTypes}
                                aria-haspopup="dialog"
                                className="block cursor-pointer text-left text-[12.5px] font-light tracking-[0.02em] text-muted-foreground transition-colors hover:text-foreground hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[13px]"
                            >
                                等待时，了解 8 大肌肤派系
                            </button>

                            <div
                                role="progressbar"
                                aria-valuenow={Math.round(progress)}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label="分析进度"
                                className="mt-2.5 h-[5px] w-full overflow-hidden rounded-full bg-brand-border/70"
                            >
                                <div
                                    className="h-full w-full origin-left rounded-full bg-brand-progress transition-transform duration-500 ease-out"
                                    style={{
                                        transform: `scaleX(${Math.max(0, Math.min(100, progress)) / 100})`,
                                    }}
                                />
                            </div>

                            <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1" aria-live="polite">
                                <p className="text-[16px] font-normal leading-[1.5] tracking-[0.02em] text-brand-charcoal-light md:text-[17px]">
                                    {getStatusText(status === "completed" ? 100 : progress)}
                                </p>
                                {elapsedSeconds >= 8 && (
                                    <span className="text-[11px] tabular-nums text-muted-foreground">
                                        已等待 {elapsedSeconds} 秒
                                    </span>
                                )}
                            </div>

                            {queuePosition !== undefined && queuePosition > 0 && (
                                <p className="mt-1 text-left text-[11.5px] text-muted-foreground">
                                    当前使用人数较多
                                    {queueWaitSeconds ? `，预计还需约 ${queueWaitSeconds} 秒` : ""}
                                </p>
                            )}

                            <p className="mt-3 text-[11px] font-light leading-[1.65] tracking-[0.01em] text-muted-foreground/80">
                                您的面部图像数据仅用于本次分析，不会被用于展示或提供给第三方。
                                <span className="block">分析成功后立即删除；异常中断时最长保留 6 小时。</span>
                            </p>
                            {showExitHint && onCancel && (
                                <button
                                    type="button"
                                    onClick={handleExit}
                                    disabled={isExiting}
                                    className="mt-2 cursor-pointer text-[11px] text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {isExiting ? "正在离开..." : "离开此页"}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </FlowChrome>

            <ConfirmModal
                isOpen={showLeaveConfirm}
                onClose={() => setShowLeaveConfirm(false)}
                onConfirm={() => {
                    if (isExiting) return;
                    setShowLeaveConfirm(false);
                    setIsExiting(true);
                    onCancel?.();
                }}
                title="离开分析页面？"
                message="离开后本页将停止等待；分析可能仍在后台完成，可在历史报告中查看。"
                confirmText="离开并停止等待"
                cancelText="继续等待"
                variant="warning"
            />
        </div>
    );
}

const PersonaFigure = memo(function PersonaFigure({
    persona,
    gender,
    className,
}: {
    persona: AnalysisPersona;
    gender: "female" | "male";
    className?: string;
}) {
    return (
        <figure className={cn("relative h-[176px] shrink-0 md:h-[230px]", className)}>
            <Image
                src={`/images/character/${persona.key}/${persona.key}_${gender}.webp`}
                alt={persona.name}
                fill
                sizes="(min-width: 768px) 190px, 160px"
                className="object-contain object-bottom drop-shadow-[0_12px_22px_rgba(0,38,62,0.08)]"
            />
        </figure>
    );
});

function PersonaCopy({ persona }: { persona: AnalysisPersona }) {
    return (
        <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
                {createElement(persona.icon, {
                    className: "h-[18px] w-[18px] shrink-0 text-brand-primary/70 md:h-5 md:w-5",
                    strokeWidth: 1.5,
                    "aria-hidden": true,
                })}
                <h2 className="text-[20px] font-medium leading-[1.3] tracking-[0.02em] text-brand-primary md:text-[23px]">
                    {persona.name}
                </h2>
            </div>
            <p className="mt-2.5 text-[12.5px] font-light leading-[1.8] tracking-[0.01em] text-muted-foreground md:text-[14px]">
                {persona.desc}
            </p>
        </div>
    );
}
