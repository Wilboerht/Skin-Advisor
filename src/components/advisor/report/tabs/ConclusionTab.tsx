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
        // 手机端先展示评分/肤质 KPI，再展示长文结论，避免首屏看不到综合评分；
        // 桌面端保持「结论摘要 → KPI → 趋势对比」的阅读顺序。
        <div className="flex flex-col gap-6 md:block md:space-y-12">
            <div className="order-2 md:order-none">
                <ReportSummary
                    result={result}
                    sessionId={sessionId}
                    onProductClick={onProductClick}
                    onViewAllProducts={onViewAllProducts}
                />
            </div>

            <div className="order-1 md:order-none">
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
            </div>

            {previousSummary && (
                <div className="order-3 md:order-none">
                    <ComparisonCard
                        prev={previousSummary}
                        score={faceAnalysis?.overallScore ?? undefined}
                        skinAge={result.skinProfile.skinAge}
                        persona={result.persona}
                        dimensions={faceAnalysis?.dimensions}
                        at={result.analyzedAt}
                        onOpenDiary={onOpenDiary}
                    />
                </div>
            )}
        </div>
    );
}
