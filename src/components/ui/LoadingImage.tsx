"use client";

import Image, { type ImageProps } from "next/image";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type ImgHTMLAttributes,
    type ReactNode,
    type SyntheticEvent,
} from "react";
import { cn } from "@/lib/utils";
import { Spinner, type SpinnerSize } from "@/components/ui/Spinner";

export type ImageLoadStatus = "loading" | "loaded" | "error";

/**
 * 图片加载状态：src 变化自动重置；失败保持 error 供调用方回退兜底。
 */
export function useImageLoadState(src?: string | null) {
    const [status, setStatus] = useState<ImageLoadStatus>(src ? "loading" : "error");

    useEffect(() => {
        setStatus(src ? "loading" : "error");
    }, [src]);

    const handleLoad = useCallback(() => setStatus("loaded"), []);
    const handleError = useCallback(() => setStatus("error"), []);

    return {
        status,
        isLoading: status === "loading",
        isLoaded: status === "loaded",
        isError: status === "error",
        handleLoad,
        handleError,
    };
}

/** 图片加载中覆盖层（骨架底 + 可选转圈）；默认绝对铺满最近的定位祖先 */
export function ImageLoadingOverlay({
    className,
    skeletonClassName,
    spinnerClassName,
    spinnerSize = "md",
    showSpinner = true,
}: {
    className?: string;
    skeletonClassName?: string;
    spinnerClassName?: string;
    spinnerSize?: SpinnerSize;
    showSpinner?: boolean;
}) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden",
                className,
            )}
        >
            <span
                className={cn(
                    "absolute inset-0 bg-brand-surface-warm/70 animate-pulse motion-reduce:animate-none",
                    skeletonClassName,
                )}
            />
            {showSpinner && (
                <Spinner
                    size={spinnerSize}
                    className={cn("relative text-brand-bronze-dark/60", spinnerClassName)}
                />
            )}
        </span>
    );
}

export interface LoadingImageProps extends Omit<ImageProps, "onLoad" | "onError"> {
    /** 加载失败时替换渲染；不提供则渲染 null，避免展示破图 */
    fallback?: ReactNode;
    /** 覆盖层额外类名（默认 absolute inset-0，覆盖最近的定位祖先） */
    overlayClassName?: string;
    skeletonClassName?: string;
    spinnerClassName?: string;
    spinnerSize?: SpinnerSize;
    /** 装饰性大图（如页面背景）可关掉转圈，仅保留骨架/淡入 */
    showSpinner?: boolean;
    onLoad?: ImageProps["onLoad"];
    onError?: ImageProps["onError"];
}

/**
 * next/image 包装：加载中显示骨架 + 转圈，加载完成移除覆盖层，失败走 fallback。
 * 注意：覆盖层使用 absolute inset-0，需保证父容器 position: relative（fill 场景本身就满足）。
 */
export function LoadingImage({
    src,
    alt,
    fallback = null,
    overlayClassName,
    skeletonClassName,
    spinnerClassName,
    spinnerSize = "md",
    showSpinner = true,
    onLoad,
    onError,
    ...imageProps
}: LoadingImageProps) {
    const srcKey = typeof src === "string" ? src : undefined;
    const { isLoading, isError, handleLoad, handleError } = useImageLoadState(srcKey);
    const imgRef = useRef<HTMLImageElement>(null);

    // 缓存命中/水合前已加载完成时不会再触发 load 事件，挂载后主动检查一次
    useEffect(() => {
        const img = imgRef.current;
        if (!img || !img.complete) return;
        if (img.naturalWidth > 0) handleLoad();
        else handleError();
    }, [srcKey, handleLoad, handleError]);

    const composedOnLoad = (event: SyntheticEvent<HTMLImageElement>) => {
        handleLoad();
        onLoad?.(event);
    };

    const composedOnError = (event: SyntheticEvent<HTMLImageElement>) => {
        handleError();
        onError?.(event);
    };

    if (isError) {
        return <>{fallback}</>;
    }

    return (
        <>
            <Image
                ref={imgRef}
                src={src}
                alt={alt}
                onLoad={composedOnLoad}
                onError={composedOnError}
                {...imageProps}
            />
            {isLoading && (
                <ImageLoadingOverlay
                    className={overlayClassName}
                    skeletonClassName={skeletonClassName}
                    spinnerClassName={spinnerClassName}
                    spinnerSize={spinnerSize}
                    showSpinner={showSpinner}
                />
            )}
        </>
    );
}

export interface LoadingImgProps
    extends Omit<ImgHTMLAttributes<HTMLImageElement>, "onLoad" | "onError" | "src" | "alt"> {
    src?: string | null;
    alt: string;
    /** 外层定位容器（需给尺寸/圆角/边框/overflow-hidden） */
    wrapperClassName?: string;
    /** 加载失败或 src 为空时替换渲染（直接返回该节点，不包 wrapper） */
    fallback?: ReactNode;
    skeletonClassName?: string;
    spinnerClassName?: string;
    spinnerSize?: SpinnerSize;
    showSpinner?: boolean;
    onLoad?: (event: SyntheticEvent<HTMLImageElement>) => void;
    onError?: (event: SyntheticEvent<HTMLImageElement>) => void;
}

/**
 * 原生 <img> 包装（用于外链/签名的受控图片）：外层 span 提供定位，图片填满 wrapper。
 */
export function LoadingImg({
    src,
    alt,
    wrapperClassName,
    fallback = null,
    skeletonClassName,
    spinnerClassName,
    spinnerSize = "sm",
    showSpinner = true,
    onLoad,
    onError,
    className,
    ...imgProps
}: LoadingImgProps) {
    const { isLoading, isError, handleLoad, handleError } = useImageLoadState(src);
    const imgRef = useRef<HTMLImageElement>(null);

    useEffect(() => {
        const img = imgRef.current;
        if (!img || !img.complete) return;
        if (img.naturalWidth > 0) handleLoad();
        else handleError();
    }, [src, handleLoad, handleError]);

    if (isError || !src) {
        return <>{fallback}</>;
    }

    return (
        <span className={cn("relative inline-block shrink-0 overflow-hidden align-middle", wrapperClassName)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                ref={imgRef}
                src={src}
                alt={alt}
                onLoad={(event) => {
                    handleLoad();
                    onLoad?.(event);
                }}
                onError={(event) => {
                    handleError();
                    onError?.(event);
                }}
                className={cn("h-full w-full", className)}
                {...imgProps}
            />
            {isLoading && (
                <ImageLoadingOverlay
                    skeletonClassName={skeletonClassName}
                    spinnerClassName={spinnerClassName}
                    spinnerSize={spinnerSize}
                    showSpinner={showSpinner}
                />
            )}
        </span>
    );
}

/**
 * CSS background-image 加载状态（会员卡/积分余额卡等）。
 * 返回是否已加载完成；未加载前由调用方渲染骨架层。
 */
export function useBackgroundImageLoad(url?: string | null): boolean {
    const [loaded, setLoaded] = useState(false);

    useEffect(() => {
        if (!url) {
            setLoaded(false);
            return;
        }
        let active = true;
        setLoaded(false);
        const img = new globalThis.Image();
        img.onload = () => {
            if (active) setLoaded(true);
        };
        img.onerror = () => {
            if (active) setLoaded(false);
        };
        img.src = url;
        if (img.complete && img.naturalWidth > 0) {
            setLoaded(true);
        }
        return () => {
            active = false;
        };
    }, [url]);

    return loaded;
}
