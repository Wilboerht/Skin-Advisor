"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Spinner } from "@/components/ui/Spinner";

export const flowActionIconClass =
    "size-3.5 transition-transform duration-200 motion-reduce:transition-none pc:size-4";

interface FlowActionButtonProps {
    label: string;
    icon: ReactNode;
    onClick?: () => void;
    href?: string;
    /** 等待路由跳转/动作完成态：禁用并显示转圈 */
    loading?: boolean;
    /** 其它按钮在途时禁用，避免并发触发 */
    disabled?: boolean;
}

export function FlowActionButton({
    label,
    icon,
    onClick,
    href,
    loading = false,
    disabled = false,
}: FlowActionButtonProps) {
    const className =
        "group flex min-h-[76px] w-full cursor-pointer items-center justify-between gap-4 rounded-[24px] bg-card px-5 py-4 text-left text-card-foreground transition-colors hover:bg-brand-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99] motion-reduce:transition-none pc:h-[104px] pc:min-h-0 pc:rounded-[32px] pc:px-8 pc:py-0 disabled:cursor-wait disabled:opacity-70 disabled:hover:bg-card disabled:active:scale-100";
    const content = (
        <>
            <span className="text-sm leading-5 font-normal text-foreground pc:text-[18px] pc:leading-[1.5]">
                {loading ? "处理中..." : label}
            </span>
            <span
                aria-hidden="true"
                className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-bronze-dark pc:size-[28px]"
            >
                {loading ? <Spinner size="sm" /> : icon}
            </span>
        </>
    );

    if (href && !onClick) {
        return (
            <Link href={href} className={className}>
                {content}
            </Link>
        );
    }

    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled || loading}
            aria-busy={loading || undefined}
            className={className}
        >
            {content}
        </button>
    );
}

export function FlowStateContent({
    icon,
    title,
    message,
    actions,
}: {
    icon: ReactNode;
    title: string;
    message: string;
    actions: ReactNode;
}) {
    return (
        <div className="w-full max-w-lg text-center">
            <div className="mb-8 flex justify-center text-brand-bronze">{icon}</div>
            <h3 className="mb-5 text-2xl font-sans font-light tracking-[0.02em] text-foreground md:text-3xl">
                {title}
            </h3>
            <p className="mb-7 text-sm font-light leading-relaxed tracking-[0.06em] text-foreground/75 md:text-base md:tracking-[0.12em]">
                {message}
            </p>
            <div className="mx-auto grid w-full grid-cols-1 gap-4 text-left">{actions}</div>
        </div>
    );
}

export function FlowLoadingContent({ label }: { label: string }) {
    return (
        <div className="flex flex-col items-center justify-center gap-3 text-center">
            <Spinner size="xl" className="h-6 w-6 text-brand-bronze-dark/70" strokeWidth={1.8} />
            <p className="text-[13px] font-light tracking-[0.03em] text-brand-ink-soft">{label}</p>
        </div>
    );
}

export function FlowLoadingScreen({ label }: { label: string }) {
    return (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center">
            <FlowLoadingContent label={label} />
        </div>
    );
}
