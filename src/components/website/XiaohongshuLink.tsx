"use client";

import { useEffect, useRef, useState } from "react";

interface XiaohongshuLinkProps {
  categoryName: string;
  className?: string;
}

/**
 * 小红书搜索链接
 * - 桌面端：直接打开 Web 搜索页
 * - 移动端：优先用 xhsdiscover scheme 唤起小红书 App 搜索
 *   （移动端 Web 搜索页会拒绝直接浏览，显示“当前笔记暂时无法浏览”）
 *   未能唤起 App 时展示手动搜索提示
 */
export function XiaohongshuLink({ categoryName, className }: XiaohongshuLinkProps) {
  const keyword = `NIHPLOD ${categoryName}`;
  const encodedKeyword = encodeURIComponent(keyword);
  const webUrl = `https://www.xiaohongshu.com/search_result?keyword=${encodedKeyword}`;
  const schemeUrl = `xhsdiscover://search/result?keyword=${encodedKeyword}`;
  const fallbackTimerRef = useRef<number | null>(null);
  const [showManualHint, setShowManualHint] = useState(false);

  useEffect(() => () => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (typeof navigator === "undefined") return;
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    if (!isMobile) return;

    // 移动端 Web 搜索页不可用：改为唤起 App 搜索
    event.preventDefault();
    let leftPage = false;
    const onVisibilityChange = () => {
      if (document.hidden) leftPage = true;
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
    }
    setShowManualHint(false);
    window.location.href = schemeUrl;

    fallbackTimerRef.current = window.setTimeout(() => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      fallbackTimerRef.current = null;
      // 页面未进入后台，说明未安装或未成功唤起 App
      if (!leftPage && !document.hidden) {
        setShowManualHint(true);
      }
    }, 1600);
  };

  return (
    <div className={className ?? "flex flex-col gap-1"}>
      <a
        href={webUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        className="group inline-flex h-7 min-h-0 min-w-0 items-center gap-1 rounded-sm text-xs font-light leading-[1.8] tracking-[0.08em] text-foreground transition-opacity hover:opacity-70 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:tracking-[0.12em]"
      >
        <span>去小红书了解更多</span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-3 w-3 transition-transform group-hover:translate-x-1 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
        >
          <path d="M5 12h14" />
          <path d="m12 5 7 7-7 7" />
        </svg>
      </a>
      {showManualHint && (
        <p className="text-[11px] font-light leading-[1.6] text-brand-ink-soft">
          未能打开小红书 App，请在小红书内搜索「{keyword}」
        </p>
      )}
    </div>
  );
}
