"use client";

import { useSyncExternalStore } from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(callback: () => void) {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => {};
    }
    const media = window.matchMedia(REDUCED_MOTION_QUERY);
    media.addEventListener("change", callback);
    return () => media.removeEventListener("change", callback);
}

function getSnapshot() {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return false;
    }
    return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getServerSnapshot() {
    return false;
}

/**
 * 响应系统“减弱动效”偏好，并订阅运行中的系统设置变化。
 * Framer Motion 的 useReducedMotion 只在初始渲染读取一次快照，运行中切换不会触发更新；
 * 需要控制 JS 时长/滚动行为/Recharts 动画时统一使用本 Hook。
 */
export function usePrefersReducedMotion(): boolean {
    return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
