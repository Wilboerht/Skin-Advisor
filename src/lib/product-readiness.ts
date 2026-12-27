/**
 * 子站推荐属性完整度判断（与产品编辑页「待配置」口径一致）。
 * 主站同步只负责基础信息；以下字段由子站运营补齐后推荐才会完整。
 */
export interface ProductReadinessInput {
    keyIngredients?: unknown;
    benefits?: unknown;
    suitableSkinTypes?: unknown;
    recommendReasons?: unknown;
}

function hasNonEmptyArray(value: unknown): boolean {
    return Array.isArray(value) && value.length > 0;
}

function hasReasonEntries(value: unknown): boolean {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    return Object.values(value as Record<string, unknown>).some((entry) => {
        if (typeof entry === "string") return entry.trim().length > 0;
        if (entry && typeof entry === "object" && !Array.isArray(entry)) {
            return Object.values(entry as Record<string, unknown>).some(
                (season) => typeof season === "string" && season.trim().length > 0
            );
        }
        return false;
    });
}

export function needsRecommendationConfig(product: ProductReadinessInput): boolean {
    return (
        !hasNonEmptyArray(product.keyIngredients) ||
        !hasNonEmptyArray(product.benefits) ||
        !hasNonEmptyArray(product.suitableSkinTypes) ||
        !hasReasonEntries(product.recommendReasons)
    );
}

/**
 * 护肤顾问 AI 上下文最低资料要求。
 * 推荐理由不是硬性要求（AI 可基于成分/功效/肤质作答），因此与算法推荐完整度分开。
 */
export function needsAdvisorAiConfig(product: ProductReadinessInput): boolean {
    return (
        !hasNonEmptyArray(product.keyIngredients) ||
        !hasNonEmptyArray(product.benefits) ||
        !hasNonEmptyArray(product.suitableSkinTypes)
    );
}
