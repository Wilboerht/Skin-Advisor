"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Brush, Droplets, Info, Palette, ScanFace, Smile, Sun } from "lucide-react";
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
        <div className="flex min-h-0 w-full flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto flex min-h-full w-full max-w-[1100px] flex-col items-center justify-start px-6 pb-32 pt-[64px] md:px-10 md:pb-8 md:pt-[80px] pc:pt-[150px]">
                <h1 className="text-center text-[28px] font-light tracking-[0.04em] text-brand-primary md:text-[36px]">
                    开始面部扫描
                </h1>

                {previousError && (
                    <div className="mt-5 w-full max-w-md rounded-xl border border-brand-warning/30 bg-brand-warning/10 px-4 py-3 text-left text-[12px] leading-relaxed text-brand-bronze-dark">
                        <p className="font-medium">上次分析未通过面部校验</p>
                        <p className="mt-1 text-brand-ink-soft">{previousError}</p>
                        <p className="mt-1 text-brand-ink-soft">请摘掉口罩、眼镜，确保单人、正对镜头、光线均匀后重拍。</p>
                    </div>
                )}

                {/* 标题下方：左右提示环绕中央扫描图标（设计稿 5） */}
                <div className="mt-8 grid w-full max-w-[1000px] grid-cols-1 items-center gap-4 md:mt-6 md:grid-cols-[minmax(220px,1fr)_auto_minmax(220px,1fr)] md:gap-8">
                    <div className="flex flex-col gap-3 md:items-end">
                        <Tip text={TIPS[0]} />
                        <Tip text={TIPS[2]} />
                    </div>
                    <div className="order-first mx-auto flex h-[132px] w-[132px] items-center justify-center rounded-full bg-brand-dialog shadow-[0_18px_42px_-20px_rgba(0,38,62,0.24)] md:order-none md:h-[164px] md:w-[164px]">
                        <ScanFace className="h-16 w-16 text-brand-azure md:h-20 md:w-20" strokeWidth={1.15} aria-hidden="true" />
                    </div>
                    <div className="flex flex-col gap-3 md:items-start">
                        <Tip text={TIPS[1]} />
                        <Tip text={TIPS[3]} />
                    </div>
                </div>

                <div className="mt-9 w-full md:mt-12">
                    <p className="text-center text-[16px] font-light tracking-[0.02em] text-brand-primary md:text-[18px]">
                        请选择您的面部状态：
                    </p>

                    <div
                        role="radiogroup"
                        aria-label="拍摄时肌肤状态"
                        onKeyDown={(e) => {
                            if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                                e.preventDefault();
                                moveSelection(1);
                            } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                                e.preventDefault();
                                moveSelection(-1);
                            }
                        }}
                        className="mx-auto mt-4 grid w-full max-w-[660px] grid-cols-5 gap-2 md:gap-3"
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
                                        "flex min-h-[72px] cursor-pointer touch-manipulation flex-col items-center justify-center gap-1.5 rounded-[14px] border px-1 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25",
                                        selected
                                            ? "border-transparent bg-brand-selected"
                                            : "border-brand-charcoal/[0.10] bg-card hover:border-brand-charcoal/25",
                                    )}
                                >
                                    <Icon
                                        className={cn("h-[24px] w-[24px]", selected ? "text-brand-charcoal" : "text-muted-foreground")}
                                        strokeWidth={1.7}
                                        aria-hidden="true"
                                    />
                                    <span className={cn("text-[12px] tracking-[0.02em]", selected ? "font-medium text-foreground" : "text-muted-foreground")}>
                                        {CHIP_LABELS[option.value]}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {isMakeup && (
                        <p className="mx-auto mt-3 flex max-w-[720px] items-start gap-1.5 rounded-xl border border-brand-warning/30 bg-brand-warning/10 px-3 py-2 text-left text-[12px] font-light leading-[1.7] text-brand-bronze-dark">
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            <span>带妆会掩盖色斑与泛红，相关结论仅供参考。</span>
                        </p>
                    )}
                </div>

                <p className="mt-12 text-center text-[12px] font-light leading-relaxed tracking-[0.02em] text-muted-foreground md:mt-14">
                    照片仅用于本次分析，分析完成后即删除
                    <span className="mt-1 block text-[11px] text-muted-foreground/80">异常中断时本地最多保留 6 小时</span>
                </p>

                <button
                    type="button"
                    onClick={handleConfirm}
                    className="mt-10 hidden h-[68px] w-full max-w-[280px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-bronze px-8 text-[16px] font-medium tracking-[0.06em] text-white transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-brand-bronze-dark active:translate-y-0 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/50 focus-visible:ring-offset-2 md:mt-12 md:inline-flex md:max-w-[232px]"
                >
                    开始扫描
                    <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                </button>
            </div>

            {/* 移动端主操作固定可见，避免 390/320 首屏看不到 CTA */}
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border/60 bg-brand-canvas/95 px-5 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] pt-3 backdrop-blur-sm md:hidden">
                <button
                    type="button"
                    onClick={handleConfirm}
                    className="mx-auto flex h-[56px] w-full max-w-[320px] cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-bronze px-8 text-[16px] font-medium tracking-[0.06em] text-white transition-transform active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/50 focus-visible:ring-offset-2"
                >
                    开始扫描
                    <ArrowRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                </button>
            </div>
        </div>
    );
}

function Tip({ text }: { text: string }) {
    return (
        <p className="flex min-h-[44px] items-center rounded-[16px] bg-card/65 px-4 py-2.5 text-[12px] leading-[1.55] tracking-[0.01em] text-muted-foreground shadow-[0_8px_22px_-18px_rgba(0,38,62,0.20)] md:px-5 md:text-[13px]">
            {text}
        </p>
    );
}
