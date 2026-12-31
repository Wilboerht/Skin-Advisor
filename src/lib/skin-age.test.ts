import { describe, it, expect } from "vitest";
import {
    clampSkinAgeInAnalysis,
    clampSkinAgeToAgeRange,
    getSkinAgeAllowedRange,
    resolveClampedSkinAge,
} from "./skin-age";
import { buildAgeRangeVisionNote } from "@/config/ai-prompts";

describe("skin-age 年龄段锚定", () => {
    it("按年龄段 ±5 岁钳制过小/过大的视觉肌龄", () => {
        expect(getSkinAgeAllowedRange("41-50")).toEqual({ min: 36, max: 55 });
        expect(clampSkinAgeToAgeRange(24, "41-50")).toBe(36);
        expect(clampSkinAgeToAgeRange(58, "41-50")).toBe(55);
        // above50 上限不被过度压低（允许到全局上限 80）
        expect(getSkinAgeAllowedRange("above50")).toEqual({ min: 45, max: 80 });
        expect(clampSkinAgeToAgeRange(24, "above50")).toBe(45);
    });

    it("区间内数值保持不变，无年龄段时做 10-80 全局钳制", () => {
        expect(clampSkinAgeToAgeRange(45, "41-50")).toBe(45);
        expect(clampSkinAgeToAgeRange(5, undefined)).toBe(10);
        expect(clampSkinAgeToAgeRange(120, undefined)).toBe(80);
    });

    it("钳制 skinAge 对象并同步更新 ±2 参考区间", () => {
        const analysis: Record<string, unknown> = {
            skinAge: { estimated: 24, range: [22, 26], factors: ["细纹"] },
        };
        clampSkinAgeInAnalysis(analysis, "41-50");
        const skinAge = analysis.skinAge as { estimated: number; range: number[]; factors: string[] };
        expect(skinAge.estimated).toBe(36);
        expect(skinAge.range).toEqual([34, 38]);
        expect(skinAge.factors).toEqual(["细纹"]);
    });

    it("resolveClampedSkinAge 忽略非数字并对有效值钳制", () => {
        expect(resolveClampedSkinAge(undefined, "41-50")).toBeUndefined();
        expect(resolveClampedSkinAge(24, "41-50")).toBe(36);
    });

    it("年龄段视觉提示词包含年龄段与允许范围", () => {
        const note = buildAgeRangeVisionNote("41-50");
        expect(note).toContain("41-50岁");
        expect(note).toContain("36-55");
        expect(buildAgeRangeVisionNote("unknown")).toBe("");
    });
});
