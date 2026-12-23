"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface DialogActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: "primary" | "secondary";
    loading?: boolean;
}

export const DialogActionButton = forwardRef<HTMLButtonElement, DialogActionButtonProps>(
    ({ variant = "primary", loading = false, disabled, className, children, ...props }, ref) => {
        return (
            <button
                ref={ref}
                type="button"
                disabled={disabled || loading}
                aria-busy={loading || undefined}
                className={cn(
                    "inline-flex h-[52px] min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 text-sm tracking-[0.02em] transition-[background-color,border-color,transform] motion-reduce:transition-none active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
                    variant === "primary"
                        ? "border border-transparent bg-brand-selected font-medium text-brand-charcoal hover:bg-brand-selected/85"
                        : "border border-brand-border/70 bg-card/50 font-normal text-brand-charcoal-light hover:border-brand-charcoal/20 hover:bg-brand-surface-warm",
                    className,
                )}
                {...props}
            >
                {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {children}
            </button>
        );
    },
);

DialogActionButton.displayName = "DialogActionButton";
