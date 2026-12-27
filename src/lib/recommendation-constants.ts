/**
 * 推荐规则条件常量（管理端配置与 C 端推荐引擎共用口径）。
 * 诉求 key 必须与 advisor-utils identifyConcerns / 问卷 primaryConcern 的实际产出保持一致，
 * 避免管理端出现永不命中的选项或缺失选项。
 */
export const RECOMMENDATION_CONCERNS = [
    { value: "aging", label: "细纹/松弛" },
    { value: "acne", label: "痘痘/粉刺" },
    { value: "spots", label: "色斑" },
    { value: "dryness", label: "干燥" },
    { value: "sensitivity", label: "敏感" },
    { value: "dark_circles", label: "黑眼圈" },
    { value: "wrinkles", label: "皱纹" },
    { value: "oil_control", label: "控油" },
    { value: "dullness", label: "暗沉" },
    { value: "roughness", label: "粗糙" },
    { value: "anti_aging", label: "光老化/抗老" },
    { value: "waterOil", label: "水油平衡" },
    { value: "hydration", label: "补水" },
] as const;

export const RECOMMENDATION_CONCERN_KEYS = RECOMMENDATION_CONCERNS.map(
    (item) => item.value
) as readonly string[];

export const RECOMMENDATION_PERSONAS = [
    { value: "sensitive", label: "敏感型" },
    { value: "minimalist", label: "极简型" },
    { value: "luxury", label: "奢华型" },
    { value: "ageless", label: "抗老型" },
    { value: "desert", label: "沙漠型" },
    { value: "oily", label: "油性型" },
    { value: "combination", label: "混合型" },
    { value: "guardian", label: "守护型" },
] as const;

export const RECOMMENDATION_PERSONA_KEYS = RECOMMENDATION_PERSONAS.map(
    (item) => item.value
) as readonly string[];
