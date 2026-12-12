"use client";

import { useId } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroupItem } from "@/components/ui/radio-group";

interface OptionCardProps {
    value: string;
    label: string;
    description?: string;
    isSelected: boolean;
    onSelect: () => void;
    role?: "radio" | "checkbox";
}

export function OptionCard({
    value,
    label,
    description,
    isSelected,
    onSelect,
    role = "radio",
}: OptionCardProps) {
    const id = useId();
    const hasDescription = Boolean(description);

    return (
        <label
            htmlFor={id}
            onClick={(e) => {
                if (role === "radio" && isSelected) {
                    e.preventDefault();
                    onSelect();
                }
            }}
            className={cn(
                "flex min-h-[76px] w-full cursor-pointer items-center justify-between gap-4 rounded-[24px] bg-card px-5 py-4 text-card-foreground transition-colors hover:bg-brand-surface-warm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring pc:h-[104px] pc:min-h-0 pc:rounded-[32px] pc:px-8 pc:py-0",
                isSelected && "bg-selected hover:bg-selected",
            )}
        >
            <span className="flex min-w-0 flex-col gap-0.5 pc:gap-1">
                <span
                    className={cn(
                        "text-sm leading-5 font-normal pc:text-[18px] pc:leading-[1.5]",
                        hasDescription ? "text-brand-charcoal-light" : "text-foreground",
                    )}
                >
                    {label}
                </span>
                {description && (
                    <span className="text-[13px] leading-[18px] text-muted-foreground pc:text-[14px] pc:leading-[1.5]">
                        {description}
                    </span>
                )}
            </span>
            <span className="relative flex size-[22px] shrink-0 items-center justify-center pc:size-[28px]">
                {role === "radio" ? (
                    <RadioGroupItem
                        id={id}
                        value={value}
                        className="size-[22px] border-control bg-transparent shadow-none [&_[data-slot=radio-group-indicator]]:hidden data-[state=checked]:border-transparent data-[state=checked]:bg-brand-bronze-light pc:size-[28px]"
                    />
                ) : (
                    <Checkbox
                        id={id}
                        checked={isSelected}
                        onCheckedChange={() => onSelect()}
                        className="size-[22px] rounded-full border-control bg-transparent shadow-none [&_[data-slot=checkbox-indicator]]:hidden data-[state=checked]:border-transparent data-[state=checked]:bg-brand-bronze-light pc:size-[28px]"
                    />
                )}
                {isSelected && (
                    <Check
                        className="pointer-events-none absolute left-1/2 top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 text-white pc:size-4"
                        strokeWidth={2.5}
                        aria-hidden="true"
                    />
                )}
            </span>
        </label>
    );
}
