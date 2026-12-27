/** RecommendationRule 条件匹配（纯函数）。 */

export interface RuleConditions {
    skinType?: string[];
    concern?: string[];
    persona?: string[];
}

/** 检查规则条件是否匹配当前用户 */
export function ruleMatches(
    rawConditions: unknown,
    skinType: string,
    concerns: string[],
    persona?: string
): boolean {
    if (!rawConditions || typeof rawConditions !== 'object' || Array.isArray(rawConditions)) return false;
    const conditions = rawConditions as RuleConditions;
    if (conditions.skinType?.length && !conditions.skinType.includes(skinType)) return false;
    if (conditions.concern?.length && !concerns.some(c => conditions.concern!.includes(c))) return false;
    if (conditions.persona?.length && (!persona || !conditions.persona.includes(persona))) return false;
    return true;
}

/** 判断规则是否包含 persona 条件 */
export function ruleHasPersonaCondition(rawConditions: unknown): boolean {
    if (!rawConditions || typeof rawConditions !== 'object' || Array.isArray(rawConditions)) return false;
    const conditions = rawConditions as RuleConditions;
    return !!conditions.persona?.length;
}

export interface RuleWithProducts {
    priority: number;
    conditions: unknown;
    message?: string | null;
    products: Array<{ productId: string }>;
}

export interface ResolvedRecommendationRules {
    /** 命中最高优先级规则的强制推荐产品 */
    forcedProductIds: Set<string>;
    /** 最高优先级命中规则中带 persona 条件的产品（派系池） */
    personaProductIds: Set<string>;
    /** 命中最高优先级的优先级值；未命中任何规则为 null */
    winningPriority: number | null;
    /** 产品 -> 管理端配置的推荐语（来自命中最高优先级的规则） */
    messageByProductId: Map<string, string>;
}

/**
 * 解析当前用户命中的推荐规则：按 priority 降序，最高优先级规则独胜，同优先级合并。
 * 候选池（candidates）与最终推荐（recommendProducts）共用同一实现，避免口径漂移。
 */
export function resolveMatchingRules(
    activeRules: readonly RuleWithProducts[],
    skinType: string,
    concerns: string[],
    persona?: string
): ResolvedRecommendationRules {
    const forcedProductIds = new Set<string>();
    const personaProductIds = new Set<string>();
    const messageByProductId = new Map<string, string>();
    let winningPriority: number | null = null;

    const sorted = [...activeRules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

    for (const rule of sorted) {
        if (!ruleMatches(rule.conditions, skinType, concerns, persona)) continue;
        if (winningPriority !== null && rule.priority < winningPriority) continue;
        if (winningPriority === null || rule.priority > winningPriority) {
            winningPriority = rule.priority;
            forcedProductIds.clear();
            personaProductIds.clear();
            messageByProductId.clear();
        }
        const hasPersona = ruleHasPersonaCondition(rule.conditions);
        const message = typeof rule.message === "string" ? rule.message.trim() : "";
        for (const product of rule.products) {
            forcedProductIds.add(product.productId);
            if (hasPersona) personaProductIds.add(product.productId);
            if (message && !messageByProductId.has(product.productId)) {
                messageByProductId.set(product.productId, message);
            }
        }
    }

    return { forcedProductIds, personaProductIds, winningPriority, messageByProductId };
}
