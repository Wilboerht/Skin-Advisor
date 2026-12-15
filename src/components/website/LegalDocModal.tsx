"use client";

import { useEffect, useState } from "react";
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
            <div className="space-y-6">
                {doc.sections.map((section) => (
                    <section key={section.heading}>
                        <h3
                            className={
                                isDesktop
                                    ? `mb-2 ${MODAL_HEADING_TEXT_CLASS}`
                                    : "mb-2 text-sm font-medium text-foreground"
                            }
                        >
                            {section.heading}
                        </h3>
                        {section.paragraphs.map((paragraph, index) => (
                            <p
                                key={index}
                                className={
                                    isDesktop
                                        ? `mt-2 ${MODAL_BODY_TEXT_CLASS} first:mt-0`
                                        : "mt-2 text-sm leading-relaxed text-muted-foreground first:mt-0"
                                }
                            >
                                {paragraph}
                            </p>
                        ))}
                    </section>
                ))}
            </div>

            <p
                className={`mt-8 border-t pt-5 text-center leading-relaxed text-muted-foreground ${
                    isDesktop ? "text-[14px]" : "text-xs"
                }`}
            >
                本页为摘要，完整版本以 NIHPLOD 主站为准：
                <a
                    href={doc.fullUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline underline-offset-4"
                >
                    查看完整版
                </a>
                。
            </p>
        </>
    );
}

/**
 * LegalDocModal — 隐私政策/服务条款（摘要）阅读弹层（全站唯一法务弹层）
 * - PC：ShowcaseDialog 沉浸式弹层（外部大标题 + 白卡 + 卡外关闭），与首页其他弹层一致
 * - 移动/平板：统一 ResponsiveDialog（底部 Sheet）
 * 完整版入口在正文末尾链接至 NIHPLOD 主站。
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
        >
            {content && <LegalDocContent doc={content} />}
        </ResponsiveDialog>
    );
}
