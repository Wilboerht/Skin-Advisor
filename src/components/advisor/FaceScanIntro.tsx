"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Brush, Check, Droplets, Info, Palette, ScanFace, ShieldCheck, Smile, Sun } from "lucide-react";
import type { LucideIcon } from "lucide-react";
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

const TIPS = [
    "摘掉眼镜、口罩，确保单人入镜",
    "面向光源，避免逆光或强阴影",
    "头发不遮挡额头与脸颊",
    "接下来会引导完成 4 个角度拍摄",
];

export function FaceScanIntro({ onConfirm, initialSkinState, previousError }: FaceScanIntroProps) {
    const [skinState, setSkinState] = useState<SkinStateValue>(initialSkinState ?? DEFAULT_SKIN_STATE);

    useEffect(() => {
        if (initialSkinState) setSkinState(initialSkinState);
    }, [initialSkinState]);

    const isMakeup = isMakeupState(skinState);

    const moveSelection = (dir: 1 | -1) => {
        const idx = SKIN_STATE_OPTIONS.findIndex((o) => o.value === skinState);
        const next = (idx + dir + SKIN_STATE_OPTIONS.length) % SKIN_STATE_OPTIONS.length;
        setSkinState(SKIN_STATE_OPTIONS[next].value);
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

    return (
        <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
            <div className="mx-auto flex min-h-0 w-full max-w-[560px] flex-1 flex-col overflow-y-auto overscroll-contain px-6 pb-[calc(6.25rem+env(safe-area-inset-bottom,0px))] pt-5 md:pb-10 md:pt-8">
                {/* 紧凑页头：图标 + 标题 + 说明，左对齐减少零散留白 */}
                <div className="flex w-full items-start gap-3.5">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-surface-warm/70 text-brand-bronze-dark ring-1 ring-brand-border/60">
                        <ScanFace className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 pt-0.5">
                        <h1 className="text-[22px] font-medium leading-[1.35] tracking-[0.02em] text-brand-charcoal md:text-[24px]">
                            开始面部扫描
                        </h1>
                        <p className="mt-1 text-[12.5px] font-light leading-[1.7] text-brand-ink-soft md:text-[13px]">
                            保持正对镜头、光线充足，按提示完成 4 个角度拍摄
                        </p>
                    </div>
                </div>

                {previousError && (
                    <div className="mt-4 flex w-full items-start gap-2.5 rounded-[16px] border border-brand-warning/20 bg-brand-warning/10 px-4 py-3 text-left text-[12px] leading-relaxed text-brand-bronze-dark">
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

                {/* 单一主卡片：准备清单 + 面部状态，用细分割线区分，避免多卡片堆叠阴影 */}
                <div className="mt-5 w-full overflow-hidden rounded-[20px] border border-brand-border/70 bg-brand-surface-warm/55 shadow-[0_1px_2px_rgba(23,62,85,0.05)]">
                    <section className="p-4">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="text-[12.5px] font-medium text-brand-charcoal">拍摄前准备</h2>
                            <span className="text-[11px] font-light text-brand-ink-soft/70">4 个角度</span>
                        </div>
                        <ul className="mt-3 space-y-2.5">
                            {TIPS.map((tip) => (
                                <li
                                    key={tip}
                                    className="flex items-start gap-2.5 text-[12.5px] font-light leading-[1.65] text-brand-charcoal-light"
                                >
                                    <Check
                                        className="mt-[3px] h-3.5 w-3.5 shrink-0 text-brand-bronze-dark"
                                        strokeWidth={1.9}
                                        aria-hidden="true"
                                    />
                                    <span>{tip}</span>
                                </li>
                            ))}
                        </ul>
                    </section>

                    <div className="mx-4 border-t border-brand-border/60" />

                    <section className="p-4">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="text-[12.5px] font-medium text-brand-charcoal">拍摄时面部状态</h2>
                            <span className="text-[11px] font-light text-brand-ink-soft/70">点击选择</span>
                        </div>
                        <div
                            role="radiogroup"
                            aria-label="拍摄时面部状态"
                            onKeyDown={(e) => {
                                if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                                    e.preventDefault();
                                    moveSelection(1);
                                } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                                    e.preventDefault();
                                    moveSelection(-1);
                                }
                            }}
                            className="mt-3 grid grid-cols-5 gap-1 rounded-[16px] border border-brand-border/60 bg-white/55 p-1"
                        >
                            {SKIN_STATE_OPTIONS.map((option) => {
                                const selected = skinState === option.value;
                                const Icon = STATE_ICONS[option.value];
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        aria-label={option.label}
                                        onClick={() => setSkinState(option.value)}
                                        className={cn(
                                            "flex h-[54px] cursor-pointer touch-manipulation flex-col items-center justify-center gap-1 rounded-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/20 active:scale-[0.97]",
                                            selected
                                                ? "bg-card text-brand-charcoal shadow-[0_1px_2px_rgba(23,62,85,0.08)] ring-1 ring-brand-charcoal/10"
                                                : "text-brand-ink-soft hover:bg-white/70",
                                        )}
                                    >
                                        <Icon
                                            className={cn(
                                                "h-[17px] w-[17px]",
                                                selected ? "text-brand-charcoal" : "text-brand-ink-soft/70",
                                            )}
                                            strokeWidth={1.7}
                                            aria-hidden="true"
                                        />
                                        <span
                                            className={cn(
                                                "text-[11px] leading-none tracking-[0.01em] transition-colors",
                                                selected ? "font-medium text-brand-charcoal" : "font-light",
                                            )}
                                        >
                                            {CHIP_LABELS[option.value]}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        {isMakeup && (
                            <p className="mt-2.5 flex items-start gap-1.5 text-[11.5px] font-light leading-[1.6] text-brand-bronze-dark">
                                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                <span>带妆会掩盖色斑与泛红，相关结论仅供参考。</span>
                            </p>
                        )}
                    </section>
                </div>

                <div className="mt-3 flex w-full items-start gap-2 px-1 text-left">
                    <ShieldCheck
                        className="mt-[1px] h-3.5 w-3.5 shrink-0 text-brand-ink-soft/60"
                        strokeWidth={1.6}
                        aria-hidden="true"
                    />
                    <p className="text-[11px] font-light leading-[1.65] text-brand-ink-soft/75">
                        照片仅用于本次分析，分析完成后即删除；异常中断时本地最多保留 6 小时
                    </p>
                </div>

                <button
                    type="button"
                    onClick={handleConfirm}
                    className="mt-5 hidden h-12 w-full max-w-[260px] cursor-pointer self-center items-center justify-center gap-2 rounded-full bg-brand-charcoal px-8 text-[14px] font-medium tracking-[0.04em] text-white shadow-[0_1px_2px_rgba(23,62,85,0.16)] transition-[background-color,transform] hover:bg-brand-primary active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/40 focus-visible:ring-offset-2 md:inline-flex"
                >
                    开始扫描
                    <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                </button>
            </div>

            {/* 移动端主操作固定可见（与打卡抽屉底部主按钮一致） */}
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border/50 bg-brand-canvas/95 px-6 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] pt-3 backdrop-blur-md md:hidden">
                <button
                    type="button"
                    onClick={handleConfirm}
                    className="mx-auto flex h-12 w-full max-w-[400px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-charcoal px-8 text-[14px] font-medium tracking-[0.04em] text-white shadow-[0_1px_2px_rgba(23,62,85,0.16)] transition-[background-color,transform] hover:bg-brand-primary active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/40 focus-visible:ring-offset-2"
                >
                    开始扫描
                    <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                </button>
            </div>
        </div>
    );
}
