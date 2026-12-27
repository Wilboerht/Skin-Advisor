"use client";

import { useEffect, useRef } from "react";

interface DeferredAnalyticsProps {
  gaId?: string;
  baiduId?: string;
}

const IDLE_TIMEOUT_MS = 3500;

/**
 * Delay third-party analytics until the main thread is idle or the user first
 * interacts. This avoids Next's afterInteractive script preload competing with
 * LCP resources (notably when googletagmanager is slow/unreachable in CN).
 */
export function DeferredAnalytics({ gaId = "", baiduId = "" }: DeferredAnalyticsProps) {
  const injectedRef = useRef(false);

  useEffect(() => {
    if (injectedRef.current || (!gaId && !baiduId)) return;

    let idleHandle: number | null = null;
    let timeoutHandle: number | null = null;
    const interactionEvents: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "touchstart",
      "scroll",
    ];

    const inject = () => {
      if (injectedRef.current) return;
      injectedRef.current = true;

      cleanup();

      if (gaId) {
        const win = window as unknown as {
          dataLayer?: unknown[];
          gtag?: (...args: unknown[]) => void;
        };
        win.dataLayer = win.dataLayer || [];
        if (!win.gtag) {
          win.gtag = (...args: unknown[]) => {
            win.dataLayer?.push(args);
          };
        }
        win.gtag("js", new Date());
        win.gtag("config", gaId);
        const script = document.createElement("script");
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
        document.head.appendChild(script);
      }

      if (baiduId) {
        const win = window as unknown as { _hmt?: unknown[] };
        win._hmt = win._hmt || [];
        const script = document.createElement("script");
        script.async = true;
        script.src = `https://hm.baidu.com/hm.js?${encodeURIComponent(baiduId)}`;
        document.head.appendChild(script);
      }
    };

    const cleanup = () => {
      for (const eventName of interactionEvents) {
        window.removeEventListener(eventName, inject, { capture: true });
      }
      if (idleHandle !== null && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleHandle);
        idleHandle = null;
      }
      if (timeoutHandle !== null) {
        window.clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
    };

    for (const eventName of interactionEvents) {
      window.addEventListener(eventName, inject, { capture: true, passive: true, once: true });
    }

    const requestIdleCallbackFn = (
      window as unknown as {
        requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (typeof requestIdleCallbackFn === "function") {
      idleHandle = requestIdleCallbackFn(inject, { timeout: IDLE_TIMEOUT_MS });
    } else {
      timeoutHandle = window.setTimeout(inject, IDLE_TIMEOUT_MS);
    }

    return cleanup;
  }, [gaId, baiduId]);

  return null;
}
