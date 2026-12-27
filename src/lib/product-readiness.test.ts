import { describe, expect, it } from "vitest";
import { needsAdvisorAiConfig, needsRecommendationConfig } from "./product-readiness";

describe("needsRecommendationConfig", () => {
    const ready = {
        keyIngredients: ["烟酰胺"],
        benefits: ["提亮"],
        suitableSkinTypes: ["oily"],
        recommendReasons: { oily: "控油提亮" },
    };

    it("推荐属性完整时返回 false", () => {
        expect(needsRecommendationConfig(ready)).toBe(false);
    });

    it("任一推荐属性缺失时返回 true", () => {
        expect(needsRecommendationConfig({ ...ready, keyIngredients: [] })).toBe(true);
        expect(needsRecommendationConfig({ ...ready, benefits: [] })).toBe(true);
        expect(needsRecommendationConfig({ ...ready, suitableSkinTypes: [] })).toBe(true);
        expect(needsRecommendationConfig({ ...ready, recommendReasons: null })).toBe(true);
        expect(needsRecommendationConfig({ ...ready, recommendReasons: {} })).toBe(true);
    });

    it("空白推荐理由（字符串或季节对象）不视为已配置", () => {
        expect(needsRecommendationConfig({ ...ready, recommendReasons: { oily: "   " } })).toBe(true);
        expect(
            needsRecommendationConfig({
                ...ready,
                recommendReasons: { oily: { default: " ", winter: "" } },
            })
        ).toBe(true);
        expect(
            needsRecommendationConfig({
                ...ready,
                recommendReasons: { oily: { default: "", winter: "冬季控油" } },
            })
        ).toBe(false);
    });
});

describe("needsAdvisorAiConfig", () => {
    const ready = {
        keyIngredients: ["烟酰胺"],
        benefits: ["提亮"],
        suitableSkinTypes: ["oily"],
    };

    it("AI 最低资料完整时不要求推荐理由", () => {
        expect(needsAdvisorAiConfig({ ...ready, recommendReasons: null })).toBe(false);
    });

    it("缺少成分/功效/适用肤质时返回 true", () => {
        expect(needsAdvisorAiConfig({ ...ready, keyIngredients: [] })).toBe(true);
        expect(needsAdvisorAiConfig({ ...ready, benefits: [] })).toBe(true);
        expect(needsAdvisorAiConfig({ ...ready, suitableSkinTypes: [] })).toBe(true);
    });
});
