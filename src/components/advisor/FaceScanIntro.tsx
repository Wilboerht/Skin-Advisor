"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Brush, Droplets, Info, Palette, ShieldCheck, Smile, Sun } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { SKIN_STATE_OPTIONS, DEFAULT_SKIN_STATE, isMakeupState, type SkinStateValue } from "@/lib/skin-state";

interface FaceScanIntroProps {
    onConfirm: (skinState: SkinStateValue) => void;
    initialSkinState?: SkinStateValue;
    previousError?: string | null;
}

const CHIP_LABELS: Record<SkinStateValue, string> = {
    bare: "素颜",
    sunscreen: "防晒",
    washed: "刚洗脸",
    light_makeup: "淡妆",
    heavy_makeup: "浓妆",
};

const STATE_ICONS: Record<SkinStateValue, LucideIcon> = {
    bare: Smile,
    sunscreen: Sun,
    washed: Droplets,
    light_makeup: Brush,
    heavy_makeup: Palette,
};

export function FaceScanIntro({ onConfirm, initialSkinState, previousError }: FaceScanIntroProps) {
    const [skinState, setSkinState] = useState<SkinStateValue>(initialSkinState ?? DEFAULT_SKIN_STATE);
    const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const prefersReducedMotion = useReducedMotion();

    useEffect(() => {
        if (initialSkinState) setSkinState(initialSkinState);
    }, [initialSkinState]);

    const isMakeup = isMakeupState(skinState);

    const moveSelection = (dir: 1 | -1) => {
        const idx = SKIN_STATE_OPTIONS.findIndex((o) => o.value === skinState);
        const next = (idx + dir + SKIN_STATE_OPTIONS.length) % SKIN_STATE_OPTIONS.length;
        setSkinState(SKIN_STATE_OPTIONS[next].value);
        optionRefs.current[next]?.focus();
    };

    const handleConfirm = () => {
        if (typeof window !== "undefined" && window.speechSynthesis) {
            try {
                const utterance = new SpeechSynthesisUtterance("");
                utterance.volume = 0;
                window.speechSynthesis.speak(utterance);
            } catch {
                /* iOS speech unlock is best-effort */
            }
        }
        onConfirm(skinState);
    };

    const actionCardClass =
        "group flex min-h-[76px] w-full cursor-pointer items-center justify-between gap-4 rounded-[24px] bg-card px-5 py-4 text-left text-card-foreground transition-colors hover:bg-brand-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99] motion-reduce:transition-none pc:h-[104px] pc:min-h-0 pc:rounded-[32px] pc:px-8 pc:py-0";
    const actionLabelClass =
        "text-sm leading-5 font-normal text-foreground pc:text-[18px] pc:leading-[1.5]";
    const actionIconClass =
        "flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-bronze-dark pc:size-[28px]";
    const actionContent = (
        <>
            <span className={actionLabelClass}>开始扫描</span>
            <span aria-hidden="true" className={actionIconClass}>
                <ArrowRight
                    className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none pc:size-4"
                    strokeWidth={1.8}
                />
            </span>
        </>
    );

    return (
        <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
            <div className="mx-auto flex min-h-0 w-full max-w-[560px] flex-1 flex-col overflow-y-auto overscroll-contain px-6 pb-8 pt-14 md:pb-10 pc:pt-24">
                <div className="my-auto w-full">
                {/* 页头：避让顶栏返回按钮，保持简洁 */}
                <div className="w-full text-center">
                    <h1 className="text-2xl font-sans font-light leading-[1.35] tracking-[0.02em] text-foreground md:text-3xl">
                        准备开始面部扫描
                    </h1>
                    <p className="mt-3 text-sm font-light leading-relaxed tracking-[0.04em] text-foreground/75 md:text-base">
                        正对镜头，摘掉眼镜口罩，保持光线充足
                    </p>
                </div>

                {previousError && (
                    <div className="mt-5 flex w-full items-start gap-2.5 rounded-[18px] border border-brand-warning/20 bg-brand-warning/10 px-4 py-3 text-left text-[12px] leading-relaxed text-brand-bronze-dark">
                        <Info className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} aria-hidden="true" />
                        <div>
                            <p className="font-medium">上次分析未通过面部校验</p>
                            <p className="mt-1 text-brand-ink-soft">{previousError}</p>
                            <p className="mt-1 text-brand-ink-soft">
                                请摘掉口罩、眼镜，确保单人、正对镜头、光线均匀后重拍。
                            </p>
                        </div>
                    </div>
                )}

                <section className="mt-7 w-full rounded-[24px] bg-card px-5 py-4 pc:rounded-[32px] pc:px-8 pc:py-5">
                    <h2 className="text-[14.5px] font-medium leading-[1.5] tracking-[0.01em] text-brand-charcoal">
                        拍摄时面部状态
                    </h2>
                    <div
                        role="radiogroup"
                        aria-label="拍摄时面部状态"
                        aria-describedby={isMakeup ? "face-scan-makeup-note" : undefined}
                        onKeyDown={(e) => {
                            if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                                e.preventDefault();
                                moveSelection(1);
                            } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                                e.preventDefault();
                                moveSelection(-1);
                            }
                        }}
                        className="mt-3.5 grid grid-cols-5 gap-1 rounded-[20px] border border-brand-border/60 p-1.5"
                    >
                        {SKIN_STATE_OPTIONS.map((option, index) => {
                            const selected = skinState === option.value;
                            const Icon = STATE_ICONS[option.value];
                            return (
                                <button
                                    key={option.value}
                                    ref={(node) => {
                                        optionRefs.current[index] = node;
                                    }}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    aria-label={option.label}
                                    tabIndex={selected ? 0 : -1}
                                    onClick={() => setSkinState(option.value)}
                                    className={cn(
                                        "flex h-[62px] cursor-pointer touch-manipulation flex-col items-center justify-center gap-1 rounded-[16px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/20 active:scale-[0.97]",
                                        selected
                                            ? "bg-brand-selected text-brand-charcoal"
                                            : "text-brand-ink-soft hover:bg-brand-surface-warm/60",
                                    )}
                                >
                                    <Icon
                                        className={cn(
                                            "h-[18px] w-[18px]",
                                            selected ? "text-brand-charcoal" : "text-brand-ink-soft/70",
                                        )}
                                        strokeWidth={1.7}
                                        aria-hidden="true"
                                    />
                                    <span
                                        className={cn(
                                            "text-[11.5px] leading-none tracking-[0.01em] transition-colors",
                                            selected ? "font-medium text-brand-charcoal" : "font-light",
                                        )}
                                    >
                                        {CHIP_LABELS[option.value]}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                    <AnimatePresence initial={false}>
                        {isMakeup && (
                            <m.div
                                key="face-scan-makeup-note"
                                id="face-scan-makeup-note"
                                role="status"
                                aria-live="polite"
                                initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
                                animate={{
                                    height: "auto",
                                    opacity: 1,
                                    transition: prefersReducedMotion
                                        ? { duration: 0 }
                                        : {
                                              height: { duration: 0.26, ease: [0.22, 1, 0.36, 1] },
                                              opacity: { duration: 0.18, ease: "easeOut", delay: 0.05 },
                                          },
                                }}
                                exit={{
                                    height: 0,
                                    opacity: 0,
                                    transition: prefersReducedMotion
                                        ? { duration: 0 }
                                        : {
                                              height: { duration: 0.2, ease: [0.4, 0, 1, 1] },
                                              opacity: { duration: 0.12, ease: "easeIn" },
                                          },
                                }}
                                className="overflow-hidden"
                            >
                                <p className="flex items-start gap-1.5 pt-3 text-[12px] font-light leading-[1.7] text-brand-bronze-dark">
                                    <Info
                                        className="mt-[3px] h-3.5 w-3.5 shrink-0"
                                        strokeWidth={1.75}
                                        aria-hidden="true"
                                    />
                                    <span>带妆会掩盖色斑与泛红，相关结论仅供参考。</span>
                                </p>
                            </m.div>
                        )}
                    </AnimatePresence>
                </section>

                <button
                    type="button"
                    onClick={handleConfirm}
                    className={cn(actionCardClass, "mt-6")}
                >
                    {actionContent}
                </button>

                <div className="mt-3.5 hidden w-full items-start gap-2 px-1 text-left sm:flex">
                    <ShieldCheck
                        className="mt-[2px] h-3.5 w-3.5 shrink-0 text-brand-success/85"
                        strokeWidth={1.6}
                        aria-hidden="true"
                    />
                    <p className="text-xs leading-[1.6] tracking-[0.03em] text-brand-ink-soft/90">
                        <span className="block font-normal">照片仅用于本次分析，完成后即删除</span>
                        <span className="mt-0.5 block text-[11px] font-light text-brand-ink-soft/75">
                            异常中断时本地最多保留 6 小时
                        </span>
                    </p>
                </div>
                </div>
            </div>

            <footer className="shrink-0 bg-card px-6 pb-[calc(var(--chrome-edge-gutter)+env(safe-area-inset-bottom,0px))] pt-[var(--chrome-edge-gutter)] sm:hidden">
                <div className="mx-auto flex max-w-[420px] flex-col items-center gap-1 text-center">
                    <p className="relative inline-flex items-center justify-center text-xs font-normal leading-[1.6] tracking-[0.03em] text-muted-foreground">
                        <ShieldCheck
                            className="absolute right-full top-1/2 mr-1.5 h-3.5 w-3.5 -translate-y-1/2 text-brand-success/85"
                            strokeWidth={1.6}
                            aria-hidden="true"
                        />
                        <span>照片仅用于本次分析，完成后即删除</span>
                    </p>
                    <p className="text-[11px] font-light leading-[1.6] tracking-[0.03em] text-muted-foreground/75">
                        异常中断时本地最多保留 6 小时
                    </p>
                </div>
            </footer>
        </div>
    );
}
