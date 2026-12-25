"use client";

import Image from "next/image";
import { m } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

/**
 * 进入问卷统一全屏加载页
 * 首页过渡、/questions 路由 loading 与问卷页准备阶段共用同一视觉，避免多个加载状态轮番切换。
 */
export function QuestionEntryLoadingScreen() {
    const prefersReducedMotion = usePrefersReducedMotion();

    return (
        <div
            role="status"
            aria-live="polite"
            className="fixed inset-0 z-[var(--z-loading)] flex flex-col items-center justify-center overflow-hidden bg-brand-canvas px-6"
        >
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(201,168,108,0.14),transparent_56%)]"
            />
            <div className="relative z-10 flex flex-col items-center text-center">
                <Image
                    src="/images/jzp-eyebrow.png"
                    alt="肌智派"
                    width={256}
                    height={156}
                    priority
                    className="h-12 w-auto object-contain pc:h-14"
                />
                <p className="mt-5 text-[16px] font-medium tracking-[0.05em] text-brand-charcoal">
                    即将进入 AI 问卷
                </p>
                <p className="mt-2 text-[12.5px] font-light leading-[1.7] tracking-[0.03em] text-brand-ink-soft/85">
                    正在准备你的专属测肤问题，请稍候
                </p>
                <div
                    aria-hidden="true"
                    className="mt-6 h-[3px] w-24 overflow-hidden rounded-full bg-brand-selected/80"
                >
                    <m.span
                        className="block h-full w-1/2 rounded-full bg-brand-bronze/70"
                        initial={{ x: "-110%" }}
                        animate={prefersReducedMotion ? { x: "50%" } : { x: ["-110%", "210%"] }}
                        transition={
                            prefersReducedMotion
                                ? { duration: 0 }
                                : { duration: 1.25, repeat: Infinity, ease: "easeInOut" }
                        }
                    />
                </div>
            </div>
        </div>
    );
}
