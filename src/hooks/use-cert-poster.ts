"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isMobileDevice, isWeChatBrowser } from "@/lib/share-device";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { sanitizeFilename } from "@/lib/poster-utils";
import { useToast } from "@/components/ui/Toast";

class PosterRequestError extends Error {}

async function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === "string") resolve(reader.result);
            else reject(new Error("读取证书图片失败"));
        };
        reader.onerror = () => reject(reader.error ?? new Error("读取证书图片失败"));
        reader.readAsDataURL(blob);
    });
}

interface UseCertPosterParams {
    isMock: boolean;
    nickname: string;
    /** 服务端海报所需的报告 ID */
    sessionId?: string;
    /** 与页面展示保持一致的人物性别 */
    gender?: "male" | "female";
    /** 与页面展示保持一致的派系 key */
    persona?: string;
    /** 真正触发下载/分享后调用（分享埋点） */
    onShared: () => void;
}

async function readPosterError(res: Response): Promise<string> {
    if (res.status === 401) return "登录状态已失效，请重新登录后重试";
    if (res.status === 403) return "页面状态已失效，请刷新后重试";
    if (res.status === 404) return "报告不存在或已失效，无法生成证书";
    if (res.status === 429) return "操作过于频繁，请稍后再试";
    try {
        const data = (await res.json()) as { error?: unknown };
        if (typeof data?.error === "string" && data.error.trim()) return data.error;
    } catch {
        /* ignore */
    }
    return "证书生成遇到问题，请稍后重试";
}

/**
 * 证书海报：统一使用服务端新版派系模板，进入页面空闲时预取，
 * 点击后直接走系统分享 / 下载 / 微信内长按保存。
 */
export function useCertPoster({ isMock, nickname, sessionId, gender, persona, onShared }: UseCertPosterParams) {
    const toast = useToast();
    const [isGeneratingPoster, setIsGeneratingPoster] = useState(false);
    const [posterError, setPosterError] = useState<string | null>(null);
    const [savedPosterForSave, setSavedPosterForSave] = useState<string | null>(null);
    const [posterSaveIsDesktop, setPosterSaveIsDesktop] = useState(false);

    const savedPosterForSaveRef = useRef<string | null>(null);
    const posterBusyRef = useRef(false);
    const savedPosterTrackedRef = useRef(false);
    const posterCacheRef = useRef<{ key: string; promise: Promise<Blob> } | null>(null);

    const setSavedPosterUrl = useCallback((url: string | null) => {
        const prev = savedPosterForSaveRef.current;
        if (prev && prev !== url && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
        savedPosterForSaveRef.current = url;
        setSavedPosterForSave(url);
    }, []);

    useEffect(() => () => {
        const url = savedPosterForSaveRef.current;
        if (url && url.startsWith("blob:")) URL.revokeObjectURL(url);
    }, []);

    useEffect(() => {
        if (!posterError) return;
        const timer = setTimeout(() => setPosterError(null), 6000);
        return () => clearTimeout(timer);
    }, [posterError]);

    const fetchPoster = useCallback(async (): Promise<Blob> => {
        if (!sessionId) throw new PosterRequestError("报告信息缺失，无法生成证书");
        let res: Response;
        try {
            res = await fetchWithCsrf(
                `/api/advisor/reports/${encodeURIComponent(sessionId)}/poster`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        variant: "qr",
                        ...(gender ? { gender } : {}),
                        ...(persona ? { persona } : {}),
                        ...(nickname.trim() ? { nickname: Array.from(nickname.trim()).slice(0, 40).join("") } : {}),
                    }),
                }
            );
        } catch {
            throw new PosterRequestError("网络异常，证书生成失败，请稍后重试");
        }
        if (!res.ok) {
            throw new PosterRequestError(await readPosterError(res));
        }
        return res.blob();
    }, [sessionId, gender, persona, nickname]);

    const posterRequestKey = sessionId
        ? `${sessionId}|${gender ?? ""}|${persona ?? ""}|${nickname}`
        : "";

    const getPosterBlob = useCallback((): Promise<Blob> => {
        if (!sessionId) return Promise.reject(new PosterRequestError("报告信息缺失，无法生成证书"));
        const cached = posterCacheRef.current;
        if (cached?.key === posterRequestKey) return cached.promise;
        const promise = fetchPoster();
        posterCacheRef.current = { key: posterRequestKey, promise };
        promise.catch(() => {
            if (posterCacheRef.current?.promise === promise) posterCacheRef.current = null;
        });
        return promise;
    }, [sessionId, posterRequestKey, fetchPoster]);

    // 性别就绪后空闲预取；短暂防抖合并昵称/性别初始化的瞬时变化，避免重复生成
    useEffect(() => {
        if (!sessionId || !gender) return;
        const timer = window.setTimeout(() => {
            void getPosterBlob().catch(() => {});
        }, 80);
        return () => window.clearTimeout(timer);
    }, [sessionId, gender, getPosterBlob]);

    const showPosterSaveModal = useCallback(async (blob: Blob, desktop: boolean) => {
        setPosterSaveIsDesktop(desktop);
        savedPosterTrackedRef.current = false;
        try {
            setSavedPosterUrl(await blobToDataUrl(blob));
        } catch {
            setSavedPosterUrl(URL.createObjectURL(blob));
        }
    }, [setSavedPosterUrl]);

    const downloadBlob = useCallback((blob: Blob, filename: string) => {
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.download = filename;
        link.href = blobUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        toast.success("证书已开始下载");
    }, [toast]);

    const handleSavePoster = useCallback(async () => {
        if (posterBusyRef.current) return;
        posterBusyRef.current = true;
        try {
            setIsGeneratingPoster(true);
            setPosterError(null);

            const blob = await getPosterBlob();
            const safeName = sanitizeFilename(nickname || "用户");
            const filename = `${safeName}的肌智派证书.jpg`;
            const isMobile = isMobileDevice(navigator.userAgent, navigator.maxTouchPoints);

            if (isWeChatBrowser(navigator.userAgent)) {
                await showPosterSaveModal(blob, !isMobile);
                return;
            }

            if (isMobile) {
                let canShareFiles = false;
                const file = new File([blob], filename, { type: "image/jpeg" });
                try {
                    canShareFiles = typeof navigator.share === "function" &&
                        typeof navigator.canShare === "function" &&
                        navigator.canShare({ files: [file] });
                } catch {
                    canShareFiles = false;
                }
                if (canShareFiles) {
                    try {
                        await navigator.share({ title: "我的肌智派证书", files: [file] });
                        if (!isMock) onShared();
                        return;
                    } catch (err) {
                        const cancelled = typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError";
                        if (cancelled) return;
                        console.log("navigator.share failed, fallback to long-press save", err);
                    }
                }
                await showPosterSaveModal(blob, false);
                return;
            }

            downloadBlob(blob, filename);
            if (!isMock) onShared();
        } catch (error) {
            console.error("证书生成失败:", error);
            setPosterError(error instanceof PosterRequestError ? error.message : "证书生成遇到问题，请稍后重试");
        } finally {
            posterBusyRef.current = false;
            setIsGeneratingPoster(false);
        }
    }, [
        downloadBlob,
        getPosterBlob,
        isMock,
        nickname,
        onShared,
        showPosterSaveModal,
    ]);

    const handleRequestSavePoster = useCallback(() => {
        void handleSavePoster();
    }, [handleSavePoster]);

    const closePosterSaveModal = useCallback(() => {
        setSavedPosterUrl(null);
    }, [setSavedPosterUrl]);

    const markPosterSaved = useCallback(() => {
        if (isMock || savedPosterTrackedRef.current) return;
        savedPosterTrackedRef.current = true;
        onShared();
    }, [isMock, onShared]);

    return {
        isGeneratingPoster,
        posterError,
        clearPosterError: () => setPosterError(null),
        savedPosterForSave,
        posterSaveIsDesktop,
        handleRequestSavePoster,
        closePosterSaveModal,
        markPosterSaved,
    };
}
