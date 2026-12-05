"use client";

import { useRef } from "react";
import { type Question } from "@/config/questions";
import { RadioGroup } from "@/components/ui/radio-group";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { OptionCard } from "./OptionCard";

interface QuestionStepProps {
  question: Question;
  selectedValue: string | string[] | null;
  onSelect: (value: string, options?: { autoAdvance?: boolean }) => void;
  onNext: () => void;
  currentStep: number;
  totalSteps: number;
}

const SENSITIVE_FIELDS = [
  "pregnancy",
  "menstrualCycle",
  "medicalBeauty",
  "allergies",
];

export function QuestionStep({
  question,
  selectedValue,
  onSelect,
  onNext,
  currentStep,
  totalSteps,
}: QuestionStepProps) {
  const isMultiple = question.type === "multiple";
  const selectedCount = Array.isArray(selectedValue) ? selectedValue.length : 0;
  const isNextDisabled =
    !selectedValue ||
    (Array.isArray(selectedValue) && selectedValue.length === 0);
  const pointerSelectRef = useRef(false);

  const handleValueChange = (value: string) => {
    onSelect(value, { autoAdvance: pointerSelectRef.current });
    pointerSelectRef.current = false;
  };

  const options = question.options.map((option) => {
    const isSelected = Array.isArray(selectedValue)
      ? selectedValue.includes(option.value)
      : selectedValue === option.value;

    return (
      <OptionCard
        key={option.value}
        value={option.value}
        label={option.label}
        description={option.description}
        isSelected={isSelected}
        onSelect={() => onSelect(option.value)}
        role={isMultiple ? "checkbox" : "radio"}
      />
    );
  });

  return (
    <div className="mx-auto w-full max-w-3xl pc:max-w-[1012px]">
      <div className="mb-10 space-y-3 text-center pc:mb-14 pc:space-y-4">
        <h2 className="text-2xl font-light tracking-tight text-foreground md:text-3xl pc:text-[36px] pc:leading-[1.4] pc:font-normal pc:tracking-normal">
          {question.question}
        </h2>

        {question.subtext && (
          <p className="text-sm text-muted-foreground pc:text-xl pc:text-muted-foreground">
            {question.subtext}
          </p>
        )}

        {currentStep === 1 && (
          <p className="text-xs text-muted-foreground pc:hidden">预计约 2 分钟完成</p>
        )}

        {SENSITIVE_FIELDS.includes(question.fieldName) && (
          <p className="text-xs text-muted-foreground pc:hidden">
            该信息仅用于安全筛查与方案避雷，不会在报告中公开展示。
          </p>
        )}
      </div>

      {isMultiple ? (
        <div
          role="group"
          aria-label={question.question}
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          {options}
        </div>
      ) : (
        <>
          <RadioGroup
            value={typeof selectedValue === "string" ? selectedValue : ""}
            onValueChange={handleValueChange}
            onPointerDown={() => {
              pointerSelectRef.current = true;
            }}
            onKeyDown={(e) => {
              pointerSelectRef.current = e.key === " ";
            }}
            aria-label={question.question}
            className="grid grid-cols-1 gap-4 md:grid-cols-2"
          >
            {options}
          </RadioGroup>
          <div aria-hidden="true" className="hidden pc:block pc:h-24" />
        </>
      )}

      {isMultiple && (
        <div className="mt-10 flex justify-center pc:mt-12">
          <button
            type="button"
            onClick={onNext}
            disabled={isNextDisabled}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1 rounded-sm text-base text-brand-ink-soft transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isNextDisabled && "cursor-default opacity-40 hover:text-brand-ink-soft",
            )}
          >
            {selectedCount > 0
              ? `已选 ${selectedCount} 项，${currentStep === totalSteps ? "开始面部检测" : "点击继续"}`
              : "请选择后继续"}
            {selectedCount > 0 && (
              <ChevronRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
            )}
          </button>
        </div>
      )}
    </div>
  );
}
