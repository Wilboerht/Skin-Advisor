"use client";

import { useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { faqs } from "@/lib/faq-data";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { useIsDesktop } from "@/hooks/useMediaQuery";
import { MODAL_BODY_TEXT_CLASS, MODAL_HEADING_TEXT_CLASS } from "@/components/ui/modal-styles";

interface FaqModalProps {
    isOpen: boolean;
    onClose: () => void;
}

function MobileFaqList() {
    const [openIndex, setOpenIndex] = useState<number | null>(null);
    const reduceMotion = usePrefersReducedMotion();

    return (
        <div className="divide-y divide-border/60 [&>div:first-child>button]:pt-0">
            {faqs.map((faq, index) => {
                const open = openIndex === index;
                const panelId = `faq-mobile-panel-${index}`;
                return (
                    <div key={index}>
                        <button
                            type="button"
                            aria-expanded={open}
                            aria-controls={panelId}
                            onClick={() => setOpenIndex(open ? null : index)}
                            className="flex w-full cursor-pointer items-start justify-between gap-3 py-3.5 text-left text-[14px] font-medium leading-[1.55] tracking-[0.01em] text-brand-charcoal transition-colors active:text-brand-primary focus-visible:text-brand-primary focus-visible:outline-none"
                        >
                            <span className="min-w-0 flex-1">{faq.question}</span>
                            <span
                                aria-hidden="true"
                                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[15px] font-light leading-none transition-colors duration-200 ${
                                    open
                                        ? "bg-brand-bronze/15 text-brand-bronze-dark"
                                        : "bg-brand-selected text-brand-charcoal"
                                }`}
                            >
                                <span
                                    className={`transition-transform duration-200 motion-reduce:transition-none ${
                                        open ? "rotate-45" : ""
                                    }`}
                                >
                                    +
                                </span>
                            </span>
                        </button>
                        <AnimatePresence initial={false}>
                            {open && (
                                <m.div
                                    key="answer"
                                    id={panelId}
                                    role="region"
                                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                    animate={{ height: "auto", opacity: 1 }}
                                    exit={
                                        reduceMotion
                                            ? { opacity: 0, pointerEvents: "none" }
                                            : { height: 0, opacity: 0, pointerEvents: "none" }
                                    }
                                    transition={{
                                        duration: reduceMotion ? 0 : 0.24,
                                        ease: [0.22, 1, 0.36, 1],
                                    }}
                                    className="overflow-hidden"
                                >
                                    <p className="pb-4 pr-9 text-[13px] font-light leading-[1.8] text-brand-charcoal-light">
                                        {faq.answer}
                                    </p>
                                </m.div>
                            )}
                        </AnimatePresence>
                    </div>
                );
            })}
        </div>
    );
}

/** PC 手风琴：grid-rows 0fr→1fr 展开，答案高度平滑过渡 */
function AnimatedFaqList() {
    const [openIndex, setOpenIndex] = useState<number | null>(null);
    const reduceMotion = usePrefersReducedMotion();

    return (
        <div className="divide-y divide-brand-charcoal/10">
            {faqs.map((faq, index) => {
                const open = openIndex === index;
                const panelId = `faq-panel-${index}`;
                return (
                    <div key={index}>
                        <button
                            type="button"
                            aria-expanded={open}
                            aria-controls={panelId}
                            onClick={() => setOpenIndex(open ? null : index)}
                            className={`flex w-full cursor-pointer items-center justify-between gap-6 rounded-md py-[19px] text-left transition-colors hover:text-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/30 ${MODAL_HEADING_TEXT_CLASS}`}
                        >
                            <span>{faq.question}</span>
                            <span
                                aria-hidden="true"
                                className={`shrink-0 text-[26px] font-light leading-none text-brand-charcoal-light transition-transform duration-200 motion-reduce:transition-none ${
                                    open ? "rotate-45" : ""
                                }`}
                            >
                                +
                            </span>
                        </button>
                        <AnimatePresence initial={false}>
                            {open && (
                                <m.div
                                    key="answer"
                                    id={panelId}
                                    role="region"
                                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                                    animate={{ height: "auto", opacity: 1 }}
                                    exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { height: 0, opacity: 0, pointerEvents: "none" }}
                                    transition={{ duration: reduceMotion ? 0 : 0.3, ease: [0.22, 1, 0.36, 1] }}
                                    className="overflow-hidden"
                                >
                                    <p className={`pb-5 pr-10 ${MODAL_BODY_TEXT_CLASS}`}>
                                        {faq.answer}
                                    </p>
                                </m.div>
                            )}
                        </AnimatePresence>
                    </div>
                );
            })}
        </div>
    );
}

/**
 * FaqModal — 首页“常见问题”入口
 * - PC：设计稿 1.6 沉浸式弹层（外部大标题 + 大卡手风琴 + 底部渐隐）
 * - 移动/平板：统一 ResponsiveDialog
 */
export function FaqModal({ isOpen, onClose }: FaqModalProps) {
    const isDesktop = useIsDesktop();

    if (isDesktop) {
        return (
            <ShowcaseDialog
                open={isOpen}
                onOpenChange={(open) => {
                    if (!open) onClose();
                }}
                title="常见问题"
                cardWidth={706}
                cardHeight={676}
                bodyClassName="px-12 py-10"
                footer={<div aria-hidden="true" />}
                footerClassName="pointer-events-none absolute inset-x-0 bottom-0 h-16 border-0 bg-gradient-to-t from-brand-dialog via-brand-dialog/85 to-transparent px-0 py-0"
            >
                <AnimatedFaqList />
            </ShowcaseDialog>
        );
    }

    return (
        <ResponsiveDialog
            open={isOpen}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title="常见问题"
            description="关于测肤、照片隐私与会员权益的常见疑问"
            size="lg"
            className="h-[min(82dvh,680px)]"
            bodyClassName="px-6 pb-6 pt-3.5"
        >
            <MobileFaqList />
        </ResponsiveDialog>
    );
}
