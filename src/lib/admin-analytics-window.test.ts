import { describe, expect, it } from "vitest";
import {
    advisorAnalyticsWindowKey,
    normalizeAdvisorAnalyticsDays,
    parseAdvisorAnalyticsDays,
    resolveAdvisorAnalyticsWindow,
} from "@/lib/admin-analytics-window";

const NOW = new Date("2026-12-06T12:00:00.000Z").getTime();
const DAY = 24 * 60 * 60 * 1000;

describe("admin-analytics-window", () => {
    it("解析 7/30/90 天，缺失回退 30，非法返回 null", () => {
        expect(parseAdvisorAnalyticsDays("7")).toBe(7);
        expect(parseAdvisorAnalyticsDays("30")).toBe(30);
        expect(parseAdvisorAnalyticsDays("90")).toBe(90);
        expect(parseAdvisorAnalyticsDays(null)).toBe(30);
        expect(parseAdvisorAnalyticsDays("14")).toBeNull();
        expect(parseAdvisorAnalyticsDays("abc")).toBeNull();
    });

    it("归一化非法天数到默认值", () => {
        expect(normalizeAdvisorAnalyticsDays(7)).toBe(7);
        expect(normalizeAdvisorAnalyticsDays(14)).toBe(30);
        expect(normalizeAdvisorAnalyticsDays(0)).toBe(30);
    });

    it("当前窗口以上一窗口为终点向前平移", () => {
        const current = resolveAdvisorAnalyticsWindow(7, 0, NOW);
        expect(current.from.getTime()).toBe(NOW - 7 * DAY);
        expect(current.to.getTime()).toBe(NOW);

        const previous = resolveAdvisorAnalyticsWindow(7, 7, NOW);
        expect(previous.from.getTime()).toBe(NOW - 14 * DAY);
        expect(previous.to.getTime()).toBe(NOW - 7 * DAY);
    });

    it("按天数和偏移生成稳定缓存键", () => {
        expect(advisorAnalyticsWindowKey(30, 0)).toBe("30:0");
        expect(advisorAnalyticsWindowKey(7, 7)).toBe("7:7");
        expect(advisorAnalyticsWindowKey(14, -1)).toBe("30:0");
    });
});
