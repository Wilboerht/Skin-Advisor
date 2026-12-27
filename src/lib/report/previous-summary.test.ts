import { describe, expect, it } from "vitest";
import { extractPreviousSummary } from "./previous-summary";

describe("extractPreviousSummary", () => {
    it("提取热层报告摘要与三维度", () => {
        const raw = {
            persona: "guardian",
            skinProfile: { skinAge: 28 },
            faceAnalysis: {
                overallScore: 76.5,
                dimensions: {
                    waterOil: { score: 82 },
                    sensitivity: { score: 66 },
                    skinTone: { score: 74 },
                },
            },
        };
        const completedAt = new Date("2026-11-12T00:00:00.000Z");
        const summary = extractPreviousSummary(raw, completedAt, "sess-1");
        expect(summary).toEqual({
            persona: "guardian",
            score: 76.5,
            skinAge: 28,
            at: "2026-11-12T00:00:00.000Z",
            sessionId: "sess-1",
            dimensions: { waterOil: 82, sensitivity: 66, skinTone: 74 },
        });
    });

    it("归档冷层摘要：保留的分数维度可继续参与对比", () => {
        const raw = {
            archived: true,
            persona: "desert",
            skinAnalysis: { typeLabel: "干性" },
            skinProfile: { skinAge: 31, type: "dry", typeLabel: "干性" },
            faceAnalysis: {
                overallScore: 61,
                dimensions: { waterOil: { score: 55 }, sensitivity: { score: 48 } },
            },
        };
        const summary = extractPreviousSummary(raw, "2025-01-02T00:00:00.000Z", "sess-old");
        expect(summary?.score).toBe(61);
        expect(summary?.skinAge).toBe(31);
        expect(summary?.dimensions).toEqual({ waterOil: 55, sensitivity: 48, skinTone: null });
    });

    it("无有效基准返回 null", () => {
        expect(extractPreviousSummary({ archived: true }, null)).toBeNull();
        expect(extractPreviousSummary(null, new Date())).toBeNull();
    });
});
