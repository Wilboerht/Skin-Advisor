"use client";

import type { LegalDoc } from "@/lib/legal-content";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { ShowcaseDialog } from "@/components/ui/ShowcaseDialog";
import { useIsDesktop } from "@/hooks/useMediaQuery";

interface LegalModalProps {
    isOpen: boolean;
    onClose: () => void;
    doc: LegalDoc;
}

/** 简版法律文本正文：PC 沉浸式弹层与移动端 ResponsiveDialog 共用 */
function LegalDocContent({ doc }: { doc: LegalDoc }) {
    return (
        <>
            <div className="space-y-6">
                {doc.sections.map((section) => (
                    <section key={section.heading}>
                        <h3 className="mb-2 text-sm font-medium text-foreground">
                            {section.heading}
                        </h3>
                        {section.paragraphs.map((paragraph, index) => (
                            <p
                                key={index}
                                className="mt-2 text-sm leading-relaxed text-muted-foreground first:mt-0"
                            >
                                {paragraph}
                            </p>
                        ))}
                    </section>
                ))}
            </div>

            <p className="mt-8 border-t pt-5 text-center text-xs leading-relaxed text-muted-foreground">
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
 * LegalModal — 页脚「隐私政策 / 服务条款」简版法律文本
 * - PC：ShowcaseDialog 沉浸式弹层（外部大标题 + 白卡 + 卡外关闭），与首页其他弹层一致
 * - 移动/平板：统一 ResponsiveDialog（底部 Sheet）
 */
export function LegalModal({ isOpen, onClose, doc }: LegalModalProps) {
    const isDesktop = useIsDesktop();

    if (isDesktop) {
        return (
            <ShowcaseDialog
                open={isOpen}
                onOpenChange={(open) => {
                    if (!open) onClose();
                }}
                title={doc.title}
                cardWidth={760}
                bodyClassName="px-12 pb-10 pt-12"
            >
                <LegalDocContent doc={doc} />
            </ShowcaseDialog>
        );
    }

    return (
        <ResponsiveDialog
            open={isOpen}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={doc.title}
            size="lg"
        >
            <LegalDocContent doc={doc} />
        </ResponsiveDialog>
    );
}
