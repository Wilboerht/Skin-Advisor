"use client";

import type { FaceAnalysisResult } from "@/lib/advisor-utils";
import type { ComprehensiveResult, PreviousTestSummary } from "@/lib/analysis-result";
import { getConcernLabel } from "@/lib/advisor-labels";
import { ReportSummary } from "@/components/advisor/ReportSummary";
import ResultCards from "@/components/advisor/ResultCards";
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
    const concernsLabel = result.skinProfile.concerns
        .slice(0, 2)
        .map(getConcernLabel)
        .filter(Boolean)
        .join("、") || undefined;

    return (
        <div className="space-y-8 md:space-y-12">
            <ReportSummary
                result={result}
                sessionId={sessionId}
                onProductClick={onProductClick}
                onViewAllProducts={onViewAllProducts}
            />

            <ResultCards
                score={faceAnalysis?.overallScore ?? undefined}
                skinAge={result.skinProfile.skinAge ?? faceAnalysis?.skinAge?.estimated}
                skinAgeRange={faceAnalysis?.skinAge?.range}
                skinAgeFactors={faceAnalysis?.skinAge?.factors}
                skinTypeLabel={result.skinProfile.typeLabel}
                concernsLabel={concernsLabel}
                nickname={result.nickname || "用户"}
                dataSource={result.dataSource}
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
