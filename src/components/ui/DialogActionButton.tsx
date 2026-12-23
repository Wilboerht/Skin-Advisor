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
                    "inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-5 text-[13px] tracking-[0.02em] transition-[background-color,transform,box-shadow] motion-reduce:transition-none active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
                    variant === "primary"
                        ? "border border-brand-bronze/25 bg-gradient-to-r from-[#F1E7D8] to-[#E5D3BB] font-medium text-brand-bronze-dark shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_1px_2px_rgba(111,90,65,0.12)] hover:from-[#F4EBDE] hover:to-[#EBDFCE] focus-visible:ring-brand-bronze/40"
                        : "border border-brand-border/70 bg-white/70 font-normal text-brand-charcoal shadow-[0_1px_2px_rgba(23,62,85,0.04)] hover:border-brand-charcoal/20 hover:bg-white focus-visible:ring-brand-charcoal/25",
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
