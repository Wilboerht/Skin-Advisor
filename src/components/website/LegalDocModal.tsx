"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import {
    PRIVACY_DOC,
    TERMS_DOC,
    type LegalDoc as LegalDocData,
} from "@/lib/legal-content";
import { useLegalDocModal, type LegalDoc } from "@/components/website/LegalDocModalContext";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { useIsDesktop } from "@/hooks/useMediaQuery";
import { MODAL_BODY_TEXT_CLASS, MODAL_HEADING_TEXT_CLASS } from "@/components/ui/modal-styles";

const DOCS: Record<LegalDoc, LegalDocData> = {
    privacy: PRIVACY_DOC,
    terms: TERMS_DOC,
};

/** 简版法律文本正文：PC 沉浸式弹层与移动端 ResponsiveDialog 共用 */
function LegalDocContent({ doc, isDesktop }: { doc: LegalDocData; isDesktop?: boolean }) {
    return (
        <>
            <div className={isDesktop ? "space-y-7" : "space-y-5"}>
                {doc.sections.map((section, sectionIndex) => (
                    <section
                        key={section.heading}
                        className={
                            sectionIndex > 0
                                ? isDesktop
                                    ? "border-t border-brand-border/50 pt-7"
                                    : "border-t border-border/60 pt-5"
                                : undefined
                        }
                    >
                        <h3
                            className={
                                isDesktop
                                    ? `mb-3 ${MODAL_HEADING_TEXT_CLASS}`
                                    : "mb-2.5 text-[15px] font-medium leading-[1.5] tracking-[0.02em] text-brand-charcoal"
                            }
                        >
                            {section.heading}
                        </h3>
                        <div className="space-y-2">
                            {section.paragraphs.map((paragraph, index) => (
                                <p
                                    key={index}
                                    className={
                                        isDesktop
                                            ? MODAL_BODY_TEXT_CLASS
                                            : "text-[13.5px] font-light leading-[1.85] tracking-[0.01em] text-brand-charcoal-light"
                                    }
                                >
                                    {paragraph}
                                </p>
                            ))}
                        </div>
                    </section>
                ))}
            </div>

            <div
                className={
                    isDesktop
                        ? "mt-9 flex flex-col gap-3 rounded-[22px] border border-brand-border/70 bg-brand-surface-warm/70 px-5 py-4 text-left sm:flex-row sm:items-center sm:justify-between"
                        : "mt-6 rounded-[18px] border border-brand-border/70 bg-brand-surface-warm/70 px-4 py-3.5 text-left"
                }
            >
                <p
                    className={
                        isDesktop
                            ? "text-[13px] leading-[1.7] text-brand-ink-soft"
                            : "text-[12px] font-light leading-[1.7] text-brand-ink-soft"
                    }
                >
                    本页为摘要，完整版本以 NIHPLOD 中国官网为准
                </p>
                <a
                    href={doc.fullUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex w-fit items-center gap-1 text-[12.5px] font-medium text-brand-charcoal underline decoration-brand-bronze/50 underline-offset-4 transition-colors hover:text-brand-primary sm:mt-0"
                >
                    查看完整版
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.8} />
                </a>
            </div>
        </>
    );
}

/**
 * LegalDocModal — 隐私政策/服务条款（摘要）阅读弹层（全站唯一法务弹层）
 * - PC：ShowcaseDialog 沉浸式弹层（外部大标题 + 白卡 + 卡外关闭），与首页其他弹层一致
 * - 移动/平板：统一 ResponsiveDialog（底部 Sheet）
 * 完整版入口在正文末尾链接至 NIHPLOD 中国官网。
 */
export function LegalDocModal() {
    const { doc, closeLegalDoc } = useLegalDocModal();
    const isDesktop = useIsDesktop();
    const isOpen = doc !== null;
    // 退出动画期间保留最后一次内容快照，避免淡出阶段标题/正文突然清空
    const [lastDoc, setLastDoc] = useState<LegalDoc | null>(null);
    useEffect(() => {
        if (doc) setLastDoc(doc);
    }, [doc]);
    const renderedDoc = doc ?? lastDoc;
    const content = renderedDoc ? DOCS[renderedDoc] : null;

    if (isDesktop) {
        return (
            <ShowcaseDialog
                open={isOpen}
                onOpenChange={(open) => {
                    if (!open) closeLegalDoc();
                }}
                title={content?.title ?? ""}
                cardWidth={760}
                bodyClassName="px-12 pt-10 pb-24"
                footer={<div aria-hidden="true" />}
                footerClassName="pointer-events-none absolute inset-x-0 bottom-0 h-16 border-0 bg-gradient-to-t from-brand-dialog via-brand-dialog/85 to-transparent px-0 py-0"
            >
                {content && <LegalDocContent doc={content} isDesktop />}
            </ShowcaseDialog>
        );
    }

    return (
        <ResponsiveDialog
            open={isOpen}
            onOpenChange={(open) => {
                if (!open) closeLegalDoc();
            }}
            title={content?.title}
            size="lg"
            bodyClassName="px-6 pb-6 pt-5"
        >
            {content && <LegalDocContent doc={content} />}
        </ResponsiveDialog>
    );
}
