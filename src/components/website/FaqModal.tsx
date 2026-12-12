"use client";

import { useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { MessageCircleQuestion } from "lucide-react";
import { faqs } from "@/lib/faq-data";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { useIsDesktop } from "@/hooks/useMediaQuery";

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
                                ? "flex cursor-pointer items-center justify-between gap-4 py-4 text-sm font-medium text-foreground transition-colors hover:text-primary [&::-webkit-details-marker]:hidden"
                                : "flex cursor-pointer list-none items-center justify-between gap-6 py-[19px] text-[17px] font-normal leading-[1.6] text-brand-charcoal transition-colors hover:text-brand-primary [&::-webkit-details-marker]:hidden"
                        }
                    >
                        <span>{faq.question}</span>
                        <span
                            className={
                                compact
                                    ? "shrink-0 text-lg leading-none text-muted-foreground transition-transform group-open:rotate-45"
                                    : "shrink-0 text-[26px] font-light leading-none text-brand-charcoal-light transition-transform duration-200 group-open:rotate-45"
                            }
                        >
                            +
                        </span>
                    </summary>
                    <p
                        className={
                            compact
                                ? "pb-4 text-sm leading-relaxed text-muted-foreground"
                                : "pb-5 pr-10 text-[14px] leading-[1.9] text-brand-charcoal-light"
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
    const reduceMotion = useReducedMotion();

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
                            className="flex w-full cursor-pointer items-center justify-between gap-6 rounded-md py-[19px] text-left text-[17px] font-normal leading-[1.6] text-brand-charcoal transition-colors hover:text-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bronze/30"
                        >
                            <span>{faq.question}</span>
                            <span
                                aria-hidden="true"
                                className={`shrink-0 text-[26px] font-light leading-none text-brand-charcoal-light transition-transform duration-200 ${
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
                                    exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
                                    transition={{ duration: reduceMotion ? 0 : 0.3, ease: [0.22, 1, 0.36, 1] }}
                                    className="overflow-hidden"
                                >
                                    <p className="pb-5 pr-10 text-[14px] leading-[1.9] text-brand-charcoal-light">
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
 * - PC：设计稿 1.6 沉浸式弹层（外部大标题 + 悬浮图标 + 大卡手风琴 + 底部渐隐）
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
                icon={
                    <span className="absolute left-1/2 top-7 z-10 flex h-14 w-14 -translate-x-1/2 items-center justify-center rounded-full bg-[#F1EDE6]">
                        <MessageCircleQuestion className="h-6 w-6 text-brand-primary" strokeWidth={1.5} aria-hidden="true" />
                    </span>
                }
                bodyClassName="px-12 pb-10 pt-[118px]"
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
