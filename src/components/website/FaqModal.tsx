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

function FaqList({ compact = false }: { compact?: boolean }) {
    return (
        <div className={compact ? "divide-y" : "divide-y divide-brand-charcoal/10"}>
            {faqs.map((faq, index) => (
                <details key={index} className="group">
                    <summary
                        className={
                            compact
                                ? "flex cursor-pointer list-none items-center justify-between gap-4 rounded-md py-4 text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/30 [&::-webkit-details-marker]:hidden"
                                : `flex cursor-pointer list-none items-center justify-between gap-6 py-[19px] transition-colors hover:text-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/30 [&::-webkit-details-marker]:hidden ${MODAL_HEADING_TEXT_CLASS}`
                        }
                    >
                        <span>{faq.question}</span>
                        <span
                            aria-hidden="true"
                            className={
                                compact
                                    ? "shrink-0 text-lg leading-none text-muted-foreground transition-transform group-open:rotate-45 motion-reduce:transition-none"
                                    : "shrink-0 text-[26px] font-light leading-none text-brand-charcoal-light transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none"
                            }
                        >
                            +
                        </span>
                    </summary>
                    <p
                        className={
                            compact
                                ? "pb-4 text-sm leading-relaxed text-muted-foreground"
                                : `pb-5 pr-10 ${MODAL_BODY_TEXT_CLASS}`
                        }
                    >
                        {faq.answer}
                    </p>
                </details>
            ))}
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
            size="lg"
        >
            <FaqList compact />
        </ResponsiveDialog>
    );
}
