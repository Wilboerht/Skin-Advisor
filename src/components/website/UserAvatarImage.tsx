"use client";

import { useEffect, useState } from "react";
import { LoadingImage } from "@/components/ui/LoadingImage";

const DEFAULT_AVATAR = "/images/default-avatar.png";

interface UserAvatarImageProps {
    /** 头像地址；空值或加载失败时回退默认头像 */
    src?: string | null;
    alt?: string;
    className?: string;
}

/**
 * 全站通用头像图（fill 模式，父容器需 relative 且给定尺寸）：
 * 空值/远端 404/CSP 拦截等加载失败统一回退默认头像，避免展示破图；
 * 加载中显示骨架 + 小转圈。
 */
export function UserAvatarImage({ src, alt = "", className }: UserAvatarImageProps) {
    const resolvedSrc = src || DEFAULT_AVATAR;
    const [currentSrc, setCurrentSrc] = useState(resolvedSrc);

    // 换账号或主站更新头像后重置回真实地址重新尝试加载
    useEffect(() => {
        setCurrentSrc(resolvedSrc);
    }, [resolvedSrc]);

    return (
        <LoadingImage
            src={currentSrc}
            alt={alt}
            fill
            unoptimized
            className={className}
            skeletonClassName="bg-brand-charcoal/5 animate-pulse motion-reduce:animate-none"
            spinnerSize="xs"
            spinnerClassName="text-brand-bronze-dark/60"
            onError={() => {
                if (currentSrc !== DEFAULT_AVATAR) setCurrentSrc(DEFAULT_AVATAR);
            }}
        />
    );
}
