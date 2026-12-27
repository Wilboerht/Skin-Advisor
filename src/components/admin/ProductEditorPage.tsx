"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/admin/PageHeader";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import ProductForm from "./ProductForm";
import type { ProductFormData } from "@/types/product";

interface ProductEditorPageProps {
    product: ProductFormData;
    returnTo: string;
}

export default function ProductEditorPage({
    product,
    returnTo,
}: ProductEditorPageProps) {
    const router = useRouter();
    const [dirty, setDirty] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const [pendingHref, setPendingHref] = useState<string | null>(null);

    const leave = useCallback(() => {
        setDirty(false);
        router.push(returnTo);
        router.refresh();
    }, [returnTo, router]);

    const handleCancel = useCallback(() => {
        if (dirty) {
            setConfirmDiscard(true);
            return;
        }
        leave();
    }, [dirty, leave]);

    // 未保存保护：拦截侧边栏等站内 Link 客户端跳转（beforeunload 不会触发 SPA 路由切换）
    useEffect(() => {
        if (!dirty || submitting) return;
        const handleClick = (event: MouseEvent) => {
            if (
                event.defaultPrevented ||
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
            ) {
                return;
            }
            const target = event.target as Element | null;
            const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
            if (!anchor) return;
            if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;
            let url: URL;
            try {
                url = new URL(anchor.href, window.location.href);
            } catch {
                return;
            }
            if (url.origin !== window.location.origin) return;
            if (url.pathname === window.location.pathname && url.search === window.location.search) return;
            event.preventDefault();
            event.stopPropagation();
            setPendingHref(`${url.pathname}${url.search}${url.hash}`);
        };
        document.addEventListener("click", handleClick, true);
        return () => document.removeEventListener("click", handleClick, true);
    }, [dirty, submitting]);

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                title="编辑产品"
                description="产品基础信息由主站同步，子站维护推荐属性、上下架与精选"
                actions={
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleCancel}
                        disabled={submitting}
                        leftIcon={<ArrowLeft className="h-4 w-4" />}
                    >
                        返回列表
                    </Button>
                }
            />

            <div className="mx-auto w-full max-w-4xl">
                <ProductForm
                    key={product.id}
                    initialData={product}
                    onSuccess={leave}
                    onCancel={handleCancel}
                    onSubmittingChange={setSubmitting}
                    onDirtyChange={setDirty}
                />
            </div>

            <ConfirmModal
                isOpen={confirmDiscard}
                onClose={() => setConfirmDiscard(false)}
                onConfirm={() => {
                    setConfirmDiscard(false);
                    leave();
                }}
                title="放弃未保存的修改"
                message="当前修改尚未保存，确定要离开吗？"
                confirmText="放弃修改"
                cancelText="继续编辑"
                variant="warning"
                loading={submitting}
            />

            <ConfirmModal
                isOpen={Boolean(pendingHref)}
                onClose={() => setPendingHref(null)}
                onConfirm={() => {
                    const href = pendingHref;
                    setPendingHref(null);
                    if (!href) return;
                    setDirty(false);
                    router.push(href);
                }}
                title="放弃未保存的修改"
                message="当前产品修改尚未保存，确定要离开当前页面吗？"
                confirmText="放弃修改并离开"
                cancelText="继续编辑"
                variant="warning"
            />
        </div>
    );
}
