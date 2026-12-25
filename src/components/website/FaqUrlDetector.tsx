"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useFaqModal } from "@/components/website/FaqModalContext";

/**
 * ?faq=1 检测组件：/faq 旧链接 308 重定向到 /?faq=1 后，
 * 自动打开常见问题抽屉并清理 URL；保留其他业务查询参数。
 * 独立组件是因 useSearchParams 需要 Suspense 边界。
 */
export function FaqUrlDetector() {
  const searchParams = useSearchParams();
  const { openFaq } = useFaqModal();
  const firedRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (searchParams.get("faq") !== "1") {
      firedRef.current = false;
      return;
    }
    if (firedRef.current) return;
    firedRef.current = true;

    const url = new URL(window.location.href);
    url.searchParams.delete("faq");
    window.history.replaceState({}, "", url.toString());
    openFaq();
  }, [searchParams, openFaq]);

  return null;
}
