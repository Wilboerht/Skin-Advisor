"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isMobileDevice, isWeChatBrowser } from "@/lib/share-device";
import { renderTicketImage } from "@/lib/ticket-image";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { sanitizeFilename } from "@/lib/poster-utils";
import { useToast } from "@/components/ui/Toast";

async function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === "string") resolve(reader.result);
            else reject(new Error("读取海报图片失败"));
        };
        reader.onerror = () => reject(reader.error ?? new Error("读取海报图片失败"));
        reader.readAsDataURL(blob);
    });
}

interface UseCertPosterParams {
    isMock: boolean;
    nickname: string;
    /** 服务端海报兜底所需的报告 ID（DOM 截图失败时使用） */
    sessionId?: string;
    /** 真正触发下载/分享后调用（分享埋点） */
    onShared: () => void;
}

/**
 * 证书海报：直接截取页面上的横向票券（含动态二维码），
 * 再走系统分享 / 下载 / 微信内长按保存兜底。
 */
export function useCertPoster({ isMock, nickname, sessionId, onShared }: UseCertPosterParams) {
    const toast = useToast();
    const [isGeneratingPoster, setIsGeneratingPoster] = useState(false);
    const [posterError, setPosterError] = useState<string | null>(null);
    const [savedPosterForSave, setSavedPosterForSave] = useState<string | null>(null);
    const [posterSaveIsDesktop, setPosterSaveIsDesktop] = useState(false);

    const savedPosterForSaveRef = useRef<string | null>(null);
    const posterBusyRef = useRef(false);
    const savedPosterTrackedRef = useRef(false);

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

    const triggerDownload = useCallback(async (blob: Blob, filename: string): Promise<boolean> => {
        const blobUrl = URL.createObjectURL(blob);
        const file = new File([blob], filename, { type: "image/png" });
        const isMobile = isMobileDevice(navigator.userAgent, navigator.maxTouchPoints);
        let canShareFiles = false;
        try {
            canShareFiles = typeof navigator.share === "function" &&
                typeof navigator.canShare === "function" &&
                navigator.canShare({ files: [file] });
        } catch {
            canShareFiles = false;
        }

        if (isMobile && canShareFiles) {
            try {
                await navigator.share({ title: "我的肌智派证书", files: [file] });
                URL.revokeObjectURL(blobUrl);
                return true;
            } catch (err) {
                const cancelled = typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError";
                if (cancelled) {
                    URL.revokeObjectURL(blobUrl);
                    return false;
                }
                console.log("navigator.share failed, fallback to download", err);
            }
        }

        const link = document.createElement("a");
        link.download = filename;
        link.href = blobUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        toast.success("证书已开始下载");
        return true;
    }, [toast]);

    const handleSavePoster = useCallback(async () => {
        if (posterBusyRef.current) return;
        posterBusyRef.current = true;
        try {
            setIsGeneratingPoster(true);
            setPosterError(null);

            const blob = await renderTicketImage().catch(async (clientError) => {
                // DOM 截图在 Safari/微信/CORS/字体未就绪等场景可能失败；
                // 有报告 ID 时回退到服务端 sharp 海报（旧版视觉，但保证可下载）。
                if (!sessionId) throw clientError;
                const res = await fetchWithCsrf(
                    `/api/advisor/reports/${encodeURIComponent(sessionId)}/poster`,
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ variant: "qr" }),
                    }
                );
                if (!res.ok) throw clientError;
                return res.blob();
            });

            if (typeof navigator !== "undefined" && isWeChatBrowser(navigator.userAgent)) {
                setPosterSaveIsDesktop(!isMobileDevice(navigator.userAgent, navigator.maxTouchPoints));
                savedPosterTrackedRef.current = false;
                try {
                    setSavedPosterUrl(await blobToDataUrl(blob));
                } catch {
                    setSavedPosterUrl(URL.createObjectURL(blob));
                }
                return;
            }

            const safeName = sanitizeFilename(nickname || "用户");
            const saved = await triggerDownload(blob, `${safeName}的肌智派证书.png`);
            if (saved && !isMock) onShared();
        } catch (error) {
            console.error("证书生成失败:", error);
            setPosterError("证书生成遇到问题，请稍后重试");
        } finally {
            posterBusyRef.current = false;
            setIsGeneratingPoster(false);
        }
    }, [
        isMock,
        nickname,
        onShared,
        sessionId,
        setSavedPosterUrl,
        triggerDownload,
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
