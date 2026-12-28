"use client";

import dynamic from "next/dynamic";
import { useFaqModal } from "@/components/website/FaqModalContext";
import { useLazyOpen } from "@/hooks/use-lazy-open";
import { ModalLoadingOverlay } from "@/components/ui/Spinner";

// 常见问题抽屉延迟到首次打开才加载
const FaqModal = dynamic(
  () => import("@/components/website/FaqModal").then((mod) => mod.FaqModal),
  { ssr: false, loading: () => <ModalLoadingOverlay label="正在打开常见问题..." /> },
);

/**
 * FaqModalGate — FaqModal 的懒挂载门卫（与 LegalDocModalGate 同构）
 *
 * 挂在根 layout（FaqModalProvider 内），首次打开前不渲染真实弹窗。
 */
export function FaqModalGate() {
  const { isOpen, closeFaq } = useFaqModal();
  const shouldRender = useLazyOpen(isOpen);

  if (!shouldRender) return null;
  return <FaqModal isOpen={isOpen} onClose={closeFaq} />;
}
