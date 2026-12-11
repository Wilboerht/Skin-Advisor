import { describe, expect, it } from "vitest";
import {
    FACTION_SHOWCASE_ORDER,
    FACTION_TRAITS,
    getFactionTrait,
} from "@/config/faction-traits";
import { skinTypes } from "@/lib/result-content";

describe("faction traits", () => {
    it("覆盖全部 8 个派系", () => {
        const ipKeys = skinTypes.map((type) => type.ipKey).sort();
        expect(Object.keys(FACTION_TRAITS).sort()).toEqual(ipKeys);
        expect(FACTION_SHOWCASE_ORDER).toHaveLength(ipKeys.length);
        expect(new Set(FACTION_SHOWCASE_ORDER).size).toBe(ipKeys.length);
        expect([...FACTION_SHOWCASE_ORDER].sort()).toEqual(ipKeys);
    });

    it("画像数值均为 0-100 的整数", () => {
        for (const trait of Object.values(FACTION_TRAITS)) {
            for (const value of [trait.stability, trait.anxiety]) {
                expect(Number.isInteger(value)).toBe(true);
                expect(value).toBeGreaterThanOrEqual(0);
                expect(value).toBeLessThanOrEqual(100);
            }
        }
    });

    it("未知派系回退到中性值", () => {
        expect(getFactionTrait("unknown")).toEqual({ stability: 50, anxiety: 50 });
    });
});
