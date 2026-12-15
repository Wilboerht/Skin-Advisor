"use client";

import { memo, useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { FlowChrome } from "@/components/advisor/FlowChrome";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { cn } from "@/lib/utils";

/**
 * 分析等待页（设计稿 7）：
 * - 等待时轮播三位派系角色，左右箭头切换
 * - 进度条 + 四阶段状态 + 已等待时长
 * - 全站统一顶栏 / 页脚，不再使用独立品牌头
 */
const ANALYSIS_PERSONAS = [
    { key: "desert", name: "沙漠派" },
    { key: "sensitive", name: "敏敏派" },
    { key: "combination", name: "混合派" },
    { key: "oily", name: "油条派" },
    { key: "minimalist", name: "极简派" },
    { key: "guardian", name: "守护派" },
    { key: "ageless", name: "冻龄派" },
    { key: "luxury", name: "奢华派" },
] as const;

const STAGES = ["准备", "视觉分析", "报告生成", "保存"];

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
    const [centerIndex, setCenterIndex] = useState(1);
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

    // 预取左右两侧下一组角色，切换时无空窗
    useEffect(() => {
        const nextKeys = [
            ANALYSIS_PERSONAS[(centerIndex + 2) % ANALYSIS_PERSONAS.length].key,
            ANALYSIS_PERSONAS[(centerIndex - 2 + ANALYSIS_PERSONAS.length) % ANALYSIS_PERSONAS.length].key,
        ];
        for (const key of nextKeys) {
            const image = new globalThis.Image();
            image.src = `/images/character/${key}/${key}_${gender}.webp`;
        }
    }, [centerIndex, gender]);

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

    // 当前进行中的阶段（0..3）；4 表示全部完成。优先使用真实 status，避免模拟进度与阶段错位
    const currentStage = status
        ? status === "preparing"
            ? 0
            : status === "analyzing_face"
              ? 1
              : status === "analyzing_skin"
                ? 2
                : status === "completed"
                  ? 4
                  : Math.min(3, Math.max(0, progress < 45 ? 0 : progress < 60 ? 1 : progress < 100 ? 2 : 3))
        : progress < 45
          ? 0
          : progress < 60
            ? 1
            : progress < 100
              ? 2
              : 4;
    const leftPersona = ANALYSIS_PERSONAS[(centerIndex - 1 + ANALYSIS_PERSONAS.length) % ANALYSIS_PERSONAS.length];
    const centerPersona = ANALYSIS_PERSONAS[centerIndex];
    const rightPersona = ANALYSIS_PERSONAS[(centerIndex + 1) % ANALYSIS_PERSONAS.length];

    const movePersona = (direction: 1 | -1) => {
        setCenterIndex((current) => (current + direction + ANALYSIS_PERSONAS.length) % ANALYSIS_PERSONAS.length);
    };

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
                <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pb-5 pt-6 md:px-10 md:pt-8">
                    <div className="flex w-full flex-1 flex-col items-center justify-start pt-4 md:pt-[25px]">
                        <button
                            type="button"
                            onClick={onShowSkinTypes}
                            aria-haspopup="dialog"
                            className="cursor-pointer text-center text-[18px] font-light tracking-[0.02em] text-muted-foreground transition-colors hover:text-foreground hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[20px]"
                        >
                            等待时，了解 8 大肌肤派系
                        </button>

                        <div className="mt-4 flex w-full max-w-[780px] items-end justify-center gap-3 md:mt-6 md:gap-8" aria-label="肌肤派系角色">
                            <button
                                type="button"
                                onClick={() => movePersona(-1)}
                                aria-label="上一位派系"
                                className="mb-[62px] flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-brand-tan transition-colors hover:bg-brand-charcoal/[0.04] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:mb-[92px]"
                            >
                                <ChevronLeft className="h-7 w-7" strokeWidth={1.4} />
                            </button>

                            <PersonaFigure persona={leftPersona} gender={gender} size="side" />
                            <PersonaFigure persona={centerPersona} gender={gender} size="center" />
                            <PersonaFigure persona={rightPersona} gender={gender} size="side" />

                            <button
                                type="button"
                                onClick={() => movePersona(1)}
                                aria-label="下一位派系"
                                className="mb-[62px] flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-brand-tan transition-colors hover:bg-brand-charcoal/[0.04] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:mb-[92px]"
                            >
                                <ChevronRight className="h-7 w-7" strokeWidth={1.4} />
                            </button>
                        </div>

                        <div className="mt-10 flex min-h-8 items-center justify-center text-center md:mt-16" aria-live="polite">
                            <p className="text-[21px] font-light tracking-[0.02em] text-brand-primary md:text-[24px]">
                                {getStatusText(progress)}
                            </p>
                        </div>

                        <div
                            role="progressbar"
                            aria-valuenow={Math.round(progress)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label="分析进度"
                            className="mt-4 h-1 w-full max-w-[440px] overflow-hidden rounded-full bg-brand-border/80"
                        >
                            <div
                                className="h-full w-full origin-left rounded-full bg-brand-progress transition-transform duration-500 ease-out"
                                style={{ transform: `scaleX(${Math.max(0, Math.min(100, progress)) / 100})` }}
                            />
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12px] text-muted-foreground">
                            {STAGES.map((stage, index) => (
                                <span key={stage} className="inline-flex items-center gap-1.5">
                                    {index < currentStage ? (
                                        <Check className="h-3.5 w-3.5 text-brand-success" strokeWidth={2.4} aria-hidden="true" />
                                    ) : (
                                        <span
                                            className={cn(
                                                "h-1.5 w-1.5 rounded-full",
                                                index === currentStage ? "bg-brand-progress" : "bg-brand-border",
                                            )}
                                            aria-hidden="true"
                                        />
                                    )}
                                    <span className={index < currentStage ? "text-brand-charcoal" : undefined}>{stage}</span>
                                </span>
                            ))}
                        </div>

                        {elapsedSeconds >= 8 && (
                            <p className="mt-2 text-[12px] tabular-nums text-muted-foreground">已等待 {elapsedSeconds} 秒</p>
                        )}

                        {queuePosition !== undefined && queuePosition > 0 && (
                            <p className="mt-2 text-center text-[12px] text-muted-foreground">
                                当前使用人数较多
                                {queueWaitSeconds ? `，预计还需约 ${queueWaitSeconds} 秒` : ""}
                            </p>
                        )}
                    </div>

                    <div className="mt-6 w-full max-w-[620px] text-center">
                        <p className="text-[12px] leading-relaxed text-muted-foreground">
                            您的面部图像数据仅用于本次分析，不会被用于展示或提供给第三方。
                            <span className="mt-1 block text-[11px] text-muted-foreground/80">
                                分析成功后立即删除；异常中断时最长保留 6 小时。
                            </span>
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
    size,
}: {
    persona: (typeof ANALYSIS_PERSONAS)[number];
    gender: "female" | "male";
    size: "side" | "center";
}) {
    const isCenter = size === "center";
    return (
        <div className={cn("flex flex-col items-center", isCenter ? "w-[160px] md:w-[210px]" : "hidden w-[95px] md:flex md:w-[135px]")}>
            <div className={cn("relative w-full", isCenter ? "h-[170px] md:h-[250px]" : "h-[110px] md:h-[168px]")}>
                <Image
                    src={`/images/character/${persona.key}/${persona.key}_${gender}.webp`}
                    alt={persona.name}
                    fill
                    sizes={isCenter ? "(min-width: 768px) 210px, 160px" : "(min-width: 768px) 135px, 95px"}
                    className="object-contain drop-shadow-[0_12px_22px_rgba(0,38,62,0.08)]"
                />
            </div>
            <span
                className={cn(
                    "mt-2 whitespace-nowrap text-center tracking-[0.02em]",
                    isCenter ? "text-[14px] text-brand-charcoal md:text-[15px]" : "text-[12px] text-muted-foreground md:text-[13px]",
                )}
            >
                {persona.name}
            </span>
        </div>
    );
});
