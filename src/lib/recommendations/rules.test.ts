import { describe, expect, it } from "vitest";
import { resolveMatchingRules, ruleMatches } from "./rules";

const rules = [
    {
        priority: 10,
        conditions: { skinType: ["oily"], concern: ["acne"] },
        message: "高优先级控油方案",
        products: [{ productId: "p1" }, { productId: "p2" }],
    },
    {
        priority: 5,
        conditions: { skinType: ["oily"] },
        message: "低优先级方案",
        products: [{ productId: "p3" }],
    },
    {
        priority: 10,
        conditions: { persona: ["oily"] },
        message: "同优先级派系方案",
        products: [{ productId: "p2" }, { productId: "p4" }],
    },
];

describe("ruleMatches", () => {
    it("组内任一、组间同时满足", () => {
        expect(ruleMatches({ skinType: ["oily", "dry"], concern: ["acne"] }, "oily", ["acne"], undefined)).toBe(true);
        expect(ruleMatches({ skinType: ["oily"], concern: ["acne"] }, "oily", ["spots"], undefined)).toBe(false);
        expect(ruleMatches({ persona: ["oily"] }, "oily", [], undefined)).toBe(false);
    });
});

describe("resolveMatchingRules", () => {
    it("最高优先级独胜，同优先级合并并保留各自推荐语", () => {
        const resolved = resolveMatchingRules(rules, "oily", ["acne"], "oily");
        expect(resolved.winningPriority).toBe(10);
        expect(resolved.forcedProductIds).toEqual(new Set(["p1", "p2", "p4"]));
        expect(resolved.personaProductIds).toEqual(new Set(["p2", "p4"]));
        expect(resolved.messageByProductId.get("p1")).toBe("高优先级控油方案");
        expect(resolved.messageByProductId.get("p2")).toBe("高优先级控油方案");
        expect(resolved.messageByProductId.get("p4")).toBe("同优先级派系方案");
        expect(resolved.messageByProductId.has("p3")).toBe(false);
    });

    it("不匹配任何规则时返回空集合", () => {
        const resolved = resolveMatchingRules(rules, "dry", [], "guardian");
        expect(resolved.winningPriority).toBeNull();
        expect(resolved.forcedProductIds.size).toBe(0);
        expect(resolved.messageByProductId.size).toBe(0);
    });
});
