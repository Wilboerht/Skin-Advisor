"use client";

import type { FaceAnalysisResult } from "@/lib/advisor-utils";
import type { ComprehensiveResult, PreviousTestSummary } from "@/lib/analysis-result";
import { ReportSummary } from "@/components/advisor/ReportSummary";
import ComparisonCard from "@/components/advisor/ComparisonCard";

interface ConclusionTabProps {
    result: ComprehensiveResult;
    faceAnalysis: FaceAnalysisResult | null;
    previousSummary?: PreviousTestSummary | null;
    onOpenDiary?: () => void;
    sessionId?: string;
    onProductClick?: (productId: string) => void;
    /** 切换到「产品推荐」标签页查看全部产品 */
    onViewAllProducts?: () => void;
}

export function ConclusionTab({
    result,
    faceAnalysis,
    previousSummary,
    onOpenDiary,
    sessionId,
    onProductClick,
    onViewAllProducts,
}: ConclusionTabProps) {
    return (
        <div className="flex flex-col gap-6 md:block md:space-y-10">
            <ReportSummary
                result={result}
                sessionId={sessionId}
                onProductClick={onProductClick}
                onViewAllProducts={onViewAllProducts}
            />

            {previousSummary && (
                <ComparisonCard
                    prev={previousSummary}
                    score={faceAnalysis?.overallScore ?? undefined}
                    skinAge={result.skinProfile.skinAge}
                    persona={result.persona}
                    dimensions={faceAnalysis?.dimensions}
                    at={result.analyzedAt}
                    onOpenDiary={onOpenDiary}
                />
            )}
        </div>
    );
}
