"use client";

import { useEffect, useState } from "react";
import { Venus, Mars } from "lucide-react";
import { cn } from "@/lib/utils";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

type Gender = "female" | "male";

interface GenderSelectionProps {
    onSelect: (gender: Gender) => void;
    /** 预选性别（来自资料或历史记录时高亮显示，仍需用户点击确认） */
    selectedGender?: Gender | null;
    /** 标题按性别来源分情况：首次选择 / 历史测肤记录 / 个人账号信息 */
    title?: string;
    /** 预选来源提示，例如「上次选择」 */
    selectedHint?: string;
}

export function GenderSelection({
    onSelect,
    selectedGender,
    title = "开始之前，请选择您的性别",
    selectedHint,
}: GenderSelectionProps) {
    const options = [
        { value: "female" as const, label: "女性", Icon: Venus },
        { value: "male" as const, label: "男性", Icon: Mars },
    ];
    const [selected, setSelected] = useState<Gender | "">(
        selectedGender ?? "",
    );

    useEffect(() => {
        if (selectedGender) setSelected(selectedGender);
    }, [selectedGender]);

    return (
        <div className="flex w-full max-w-3xl flex-col items-center">
            <div className="space-y-2 text-center pc:space-y-7">
                <h2 className="text-xl font-normal tracking-tight text-foreground md:text-2xl pc:text-[36px] pc:leading-[1.35]">
                    {title}
                </h2>
                <p className="text-sm text-muted-foreground pc:text-xl">
                    点击卡片确认，或选择另一项
                </p>
            </div>

            <RadioGroup
                value={selected}
                onValueChange={(value) => setSelected(value as Gender)}
                className="mt-8 grid w-full grid-cols-2 gap-4 pc:mt-[88px] pc:w-[476px] pc:gap-6"
                aria-label="选择性别"
            >
                {options.map(({ value, label, Icon }) => {
                    const isSelected = selected === value;
                    return (
                        <div key={value} className="flex flex-col items-center">
                            <div
                                onClick={() => onSelect(value)}
                                className={cn(
                                    "flex h-[180px] w-full cursor-pointer flex-col items-center justify-center rounded-[32px] bg-card text-foreground transition-colors hover:bg-brand-surface-warm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring sm:h-[200px] pc:h-[215px] pc:w-[226px] pc:rounded-[40px]",
                                    isSelected && "bg-selected hover:bg-selected",
                                )}
                            >
                                <span
                                    className={cn(
                                        "flex size-20 shrink-0 items-center justify-center rounded-full transition-colors pc:size-[116px]",
                                        isSelected
                                            ? "bg-brand-tan text-white"
                                            : "border border-control text-brand-ink-soft",
                                    )}
                                >
                                    <Icon
                                        className="size-9 pc:size-11"
                                        strokeWidth={1.4}
                                        aria-hidden="true"
                                    />
                                </span>
                                <span className="mt-4 text-base font-normal pc:mt-5 pc:text-xl">
                                    {label}
                                </span>
                                <RadioGroupItem
                                    value={value}
                                    aria-label={label}
                                    className="sr-only"
                                />
                            </div>
                            {selectedHint && isSelected && (
                                <span className="mt-4 text-sm text-brand-bronze-dark pc:mt-[22px] pc:text-xl">
                                    {selectedHint}
                                </span>
                            )}
                        </div>
                    );
                })}
            </RadioGroup>
        </div>
    );
}
