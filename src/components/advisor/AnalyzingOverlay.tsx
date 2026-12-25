"use client";

import { createElement, memo, useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { AnimatePresence, m } from "framer-motion";
import { ChevronRight, Clock } from "lucide-react";
import { FlowChrome } from "@/components/advisor/FlowChrome";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { getFactionAccent, getFactionIcon } from "@/components/website/faction-icons";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { STORAGE_KEYS } from "@/lib/storage-keys";

/**
 * 分析等待页（设计稿 7）：
 * - 等待时以错落双卡展示派系角色（左图右文 / 左文右图），定时轮换 4 组派系
 * - 底部左对齐：了解 8 大肌肤派系入口 + 进度条 + 状态文案
 * - 全站统一顶栏 / 页脚
 */
type PersonaKey =
    | "desert"
    | "oily"
    | "guardian"
    | "sensitive"
    | "minimalist"
    | "luxury"
    | "ageless"
    | "combination";

interface AnalysisPersona {
    key: PersonaKey;
    name: string;
    /** 固定两行文案：按语义断行，避免自动换行把词拆开 */
    desc: [string, string];
    icon: ReturnType<typeof getFactionIcon>;
}

const PERSONAS: Record<PersonaKey, AnalysisPersona> = {
    desert: {
        key: "desert",
        name: "沙漠派",
        desc: ["锁水能力偏弱，肌肤易紧绷", "干燥起皮，水分流失较快。"],
        icon: getFactionIcon("desert"),
    },
    oily: {
        key: "oily",
        name: "油条派",
        desc: ["皮脂腺较为活跃，肌肤易出油", "毛孔容易堵塞，肤质偏粗糙。"],
        icon: getFactionIcon("oily"),
    },
    guardian: {
        key: "guardian",
        name: "守护派",
        desc: ["肌肤底子整体稳定，状态平稳", "很少出现明显波动。"],
        icon: getFactionIcon("guardian"),
    },
    sensitive: {
        key: "sensitive",
        name: "敏敏派",
        desc: ["肌肤处于敏感期，易泛红刺痛", "发痒，换季时更明显。"],
        icon: getFactionIcon("sensitive"),
    },
    minimalist: {
        key: "minimalist",
        name: "极简派",
        desc: ["偏爱精简护肤，流程更简单", "功效不妥协，步骤不堆叠。"],
        icon: getFactionIcon("minimalist"),
    },
    luxury: {
        key: "luxury",
        name: "奢华派",
        desc: ["追求高标准护肤体验，也享受", "细致呵护带来的仪式感。"],
        icon: getFactionIcon("luxury"),
    },
    ageless: {
        key: "ageless",
        name: "冻龄派",
        desc: ["注重长期抗初老护理，维持", "肌肤紧致有光泽。"],
        icon: getFactionIcon("ageless"),
    },
    combination: {
        key: "combination",
        name: "混合派",
        desc: ["T 区偏油、两颊偏干，需分区", "细致护理，让水油更平衡。"],
        icon: getFactionIcon("combination"),
    },
};

/** 每组两人：首屏与设计稿一致（沙漠派 / 油条派） */
const ANALYSIS_PAIRS: [AnalysisPersona, AnalysisPersona][] = [
    [PERSONAS.desert, PERSONAS.oily],
    [PERSONAS.guardian, PERSONAS.sensitive],
    [PERSONAS.minimalist, PERSONAS.luxury],
    [PERSONAS.ageless, PERSONAS.combination],
];

const PERSONA_ROTATE_MS = 6000;
const ELAPSED_REVEAL_MS = 8000;

/**
 * 各角色素材在 3:4 画布内的“人物主体”包围盒（按 alpha 最大连通域实测）：
 * aspect 画布宽高比；cx/cy 主体中心相对画布比例；bh 主体高度相对画布高度比例。
 * 用于把不同角色统一缩放到相同视觉高度并居中，避免有的显大、有的显小。
 */
const CHARACTER_BODY_METRICS: Record<string, { aspect: number; cx: number; cy: number; bw: number; bh: number }> = {
    ageless_female: { aspect: 0.75, cx: 0.55, cy: 0.5125, bw: 0.6521, bh: 0.8688 },
    ageless_male: { aspect: 0.75, cx: 0.5889, cy: 0.5354, bw: 0.575, bh: 0.8375 },
    combination_female: { aspect: 0.75, cx: 0.5625, cy: 0.5266, bw: 0.7615, bh: 0.8406 },
    combination_male: { aspect: 0.7488, cx: 0.5917, cy: 0.4961, bw: 0.5906, bh: 0.8612 },
    desert_female: { aspect: 0.75, cx: 0.5146, cy: 0.5188, bw: 0.6854, bh: 0.8562 },
    desert_male: { aspect: 0.75, cx: 0.525, cy: 0.5141, bw: 0.65, bh: 0.8656 },
    guardian_female: { aspect: 0.75, cx: 0.4729, cy: 0.5016, bw: 0.5448, bh: 0.8906 },
    guardian_male: { aspect: 0.75, cx: 0.5521, cy: 0.5141, bw: 0.5813, bh: 0.8719 },
    luxury_female: { aspect: 0.75, cx: 0.5, cy: 0.5516, bw: 0.6833, bh: 0.8031 },
    luxury_male: { aspect: 0.75, cx: 0.4312, cy: 0.5312, bw: 0.6062, bh: 0.85 },
    minimalist_female: { aspect: 0.75, cx: 0.4479, cy: 0.5391, bw: 0.8979, bh: 0.8281 },
    minimalist_male: { aspect: 1.0, cx: 0.4466, cy: 0.5183, bw: 0.929, bh: 0.8708 },
    oily_female: { aspect: 0.75, cx: 0.5354, cy: 0.5219, bw: 0.5771, bh: 0.85 },
    oily_male: { aspect: 0.75, cx: 0.4625, cy: 0.5391, bw: 0.5312, bh: 0.8594 },
    sensitive_female: { aspect: 0.75, cx: 0.4833, cy: 0.5234, bw: 0.549, bh: 0.8469 },
    sensitive_male: { aspect: 0.75, cx: 0.5396, cy: 0.5141, bw: 0.5188, bh: 0.8719 },
};

/** 人物主体视觉高度占画框高度的比例：画框即主体边界，便于与文字按上下边缘精确对齐 */
const TARGET_BODY_HEIGHT_RATIO = 1;

function getCharacterFrame(key: PersonaKey, gender: "female" | "male", align: "left" | "right" = "left") {
    const metrics = CHARACTER_BODY_METRICS[`${key}_${gender}`] ?? {
        aspect: 0.75,
        cx: 0.5,
        cy: 0.52,
        bw: 0.6,
        bh: 0.85,
    };
    // 画框固定 3:4：按主体高度反推图片显示高度；按左右列把主体视觉边缘贴齐画框外沿
    const renderedHeightRatio = TARGET_BODY_HEIGHT_RATIO / metrics.bh;
    const widthPct = ((renderedHeightRatio * metrics.aspect) / 0.75) * 100;
    const leftPct = align === "left"
        ? -widthPct * (metrics.cx - metrics.bw / 2)
        : 100 - widthPct * (metrics.cx + metrics.bw / 2);
    const topPct = (0.5 - metrics.cy * renderedHeightRatio) * 100;
    return {
        aspect: metrics.aspect,
        centerX: leftPct + widthPct * metrics.cx,
        imageStyle: {
            width: `${widthPct}%`,
            left: `${leftPct}%`,
            top: `${topPct}%`,
            height: "auto",
        } as const,
    };
}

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
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [isExiting, setIsExiting] = useState(false);
    const [gender, setGender] = useState<"female" | "male">("female");
    const [pairIndex, setPairIndex] = useState(0);
    const prefersReducedMotion = usePrefersReducedMotion();
    const overlayRef = useFocusTrap<HTMLDivElement>(focusTrapEnabled && !showLeaveConfirm);

    // 等待 8 秒后才开始计时与每秒更新，避免前 8 秒无意义的整树重渲染
    useEffect(() => {
        const startedAt = Date.now();
        let interval: ReturnType<typeof setInterval> | undefined;
        const tick = () => setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
        const timeout = setTimeout(() => {
            tick();
            interval = setInterval(tick, 1000);
        }, ELAPSED_REVEAL_MS);
        return () => {
            clearTimeout(timeout);
            if (interval) clearInterval(interval);
        };
    }, []);

    useEffect(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEYS.ADVISOR_GENDER);
            if (saved === "male" || saved === "female") setGender(saved);
        } catch {
            /* ignore */
        }
    }, []);

    // 定时轮换派系组，避免等待过程静态枯燥；页面不可见时跳过，避免切回时闪跳
    useEffect(() => {
        if (prefersReducedMotion) return;
        const timer = setInterval(() => {
            if (typeof document !== "undefined" && document.hidden) return;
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

    const getStatusText = useCallback((p: number, phase?: AnalyzingOverlayProps["status"]) => {
        if (phase === "preparing" || phase === "idle") return "正在准备分析...";
        if (phase === "analyzing_face") return "正在识别人脸特征与肤质状态...";
        if (phase === "completed") return "报告已就绪，即将呈现...";
        if (phase === "analyzing_skin") {
            if (p < 75) return "正在为您匹配最合适的护理方案...";
            if (p < 90) return "正在梳理专属于您的护肤建议...";
            if (p < 100) return "正在生成您的专属护肤报告...";
            return "报告已就绪，即将呈现...";
        }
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
                <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-10 pb-6 pt-4 md:pb-8 md:pt-6">
                    <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col">
                        {/* 派系错落展示：左图右文 / 左文右图 */}
                        <AnimatePresence mode="wait" initial={false}>
                            <m.div
                                key={pairIndex}
                                role="group"
                                aria-label="肌肤派系角色"
                                initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                                animate={{
                                    opacity: 1,
                                    y: 0,
                                    transition: {
                                        duration: prefersReducedMotion ? 0.15 : 0.4,
                                        ease: [0.22, 1, 0.36, 1],
                                    },
                                }}
                                exit={prefersReducedMotion
                                    ? { opacity: 0, transition: { duration: 0.1 } }
                                    : { opacity: 0, y: -6, transition: { duration: 0.18, ease: "easeIn" } }}
                                className="flex flex-1 flex-col justify-center gap-10 py-4 md:gap-12 md:py-6"
                            >
                                <div className="grid grid-cols-[minmax(0,34%)_minmax(0,1fr)] items-end gap-x-4 md:grid-cols-[minmax(0,148px)_minmax(0,1fr)] md:gap-x-6">
                                    <PersonaFigure
                                        persona={firstPersona}
                                        gender={gender}
                                        priority={pairIndex === 0}
                                        align="left"
                                    />
                                    <PersonaCopy persona={firstPersona} align="end" />
                                </div>
                                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,34%)] items-end gap-x-4 md:grid-cols-[minmax(0,1fr)_minmax(0,148px)] md:gap-x-6">
                                    <PersonaCopy persona={secondPersona} />
                                    <PersonaFigure
                                        persona={secondPersona}
                                        gender={gender}
                                        priority={pairIndex === 0}
                                        align="right"
                                    />
                                </div>
                            </m.div>
                        </AnimatePresence>

                        {/* 底部：入口 + 进度 + 状态 */}
                        <div className="mt-auto w-full shrink-0 pt-5 md:pt-8">
                            <div className="flex min-h-[24px] items-center justify-between gap-3">
                                <button
                                    type="button"
                                    onClick={onShowSkinTypes}
                                    aria-haspopup="dialog"
                                    className="group inline-flex cursor-pointer items-center gap-0.5 rounded-full py-0.5 text-left text-[12.5px] font-light tracking-[0.02em] text-brand-ink-soft transition-colors hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[13px]"
                                >
                                    等待时，了解 8 大肌肤派系
                                    <ChevronRight
                                        aria-hidden="true"
                                        className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
                                        strokeWidth={1.7}
                                    />
                                </button>
                                {elapsedSeconds >= 8 && (
                                    <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-light tabular-nums text-brand-ink-soft/80">
                                        <Clock
                                            aria-hidden="true"
                                            className="h-3 w-3"
                                            strokeWidth={1.6}
                                        />
                                        已等待 {elapsedSeconds} 秒
                                    </span>
                                )}
                            </div>

                            <div
                                role="progressbar"
                                aria-valuenow={Math.round(progress)}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuetext={getStatusText(progress, status)}
                                aria-label="分析进度"
                                className="mt-2.5 h-[6px] w-full overflow-hidden rounded-full bg-brand-charcoal/[0.08]"
                            >
                                <div
                                    className="relative h-full w-full origin-left overflow-hidden rounded-full bg-gradient-to-r from-brand-charcoal to-brand-progress transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                                    style={{
                                        transform: `scaleX(${Math.max(0, Math.min(100, progress)) / 100})`,
                                    }}
                                >
                                    {progress > 0 && progress < 100 && (
                                        <span
                                            aria-hidden="true"
                                            className="analyzing-progress-sheen absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent"
                                        />
                                    )}
                                </div>
                            </div>

                            <div className="mt-2.5 flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                    <p
                                        aria-live="polite"
                                        className="text-[16px] font-normal leading-[1.5] tracking-[0.02em] text-brand-charcoal-light md:text-[17px]"
                                    >
                                        {getStatusText(progress, status)}
                                    </p>
                                    {queuePosition !== undefined && queuePosition > 0 && (
                                        <p className="mt-1.5 flex items-start gap-1.5 text-[12px] font-light leading-[1.6] text-brand-bronze-dark">
                                            <Clock
                                                aria-hidden="true"
                                                className="mt-[2.5px] h-3.5 w-3.5 shrink-0"
                                                strokeWidth={1.6}
                                            />
                                            <span>
                                                当前使用人数较多
                                                {queueWaitSeconds ? `，预计还需约 ${queueWaitSeconds} 秒` : ""}
                                            </span>
                                        </p>
                                    )}
                                </div>
                                <span className="shrink-0 pt-0.5 text-[12px] font-medium tabular-nums text-brand-ink-soft">
                                    {Math.round(Math.max(0, Math.min(100, progress)))}%
                                </span>
                            </div>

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
    priority,
    align = "left",
}: {
    persona: AnalysisPersona;
    gender: "female" | "male";
    priority?: boolean;
    align?: "left" | "right";
}) {
    const accent = getFactionAccent(persona.key);
    const frame = getCharacterFrame(persona.key, gender, align);

    return (
        <figure
            aria-hidden="true"
            className="relative isolate aspect-[3/4] w-full shrink-0"
        >
            <span
                aria-hidden="true"
                className="absolute top-1/2 -z-10 aspect-square w-[120%] -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                    left: `${frame.centerX}%`,
                    background: `radial-gradient(circle, color-mix(in srgb, ${accent} 22%, transparent) 0%, transparent 68%)`,
                }}
            />
            <Image
                src={`/images/character/${persona.key}/${persona.key}_${gender}.webp`}
                alt=""
                width={Math.round(frame.aspect * 1000)}
                height={1000}
                unoptimized
                priority={priority}
                sizes="(min-width: 768px) 176px, 40vw"
                className="pointer-events-none absolute max-w-none select-none drop-shadow-[0_12px_22px_rgba(0,38,62,0.08)]"
                style={frame.imageStyle}
            />
        </figure>
    );
});

function PersonaCopy({ persona, align = "start" }: { persona: AnalysisPersona; align?: "start" | "end" }) {
    const accent = getFactionAccent(persona.key);

    return (
        <div className={`min-w-0 w-fit max-w-full ${align === "end" ? "justify-self-end" : "justify-self-start"}`}>
            <div className="flex items-center gap-2">
                {createElement(persona.icon, {
                    className: "h-[18px] w-[18px] shrink-0 md:h-5 md:w-5",
                    style: { color: `color-mix(in srgb, ${accent} 55%, #173E55)` },
                    strokeWidth: 1.5,
                    "aria-hidden": true,
                })}
                <h2 className="text-[20px] font-medium leading-[1.3] tracking-[0.02em] text-brand-primary md:text-[23px]">
                    {persona.name}
                </h2>
            </div>
            <p className="mt-2.5 whitespace-nowrap text-[clamp(10px,3.05vw,12px)] font-light leading-[1.8] text-muted-foreground md:text-[14px]">
                <span className="block">{persona.desc[0]}</span>
                <span className="block">{persona.desc[1]}</span>
            </p>
        </div>
    );
}
