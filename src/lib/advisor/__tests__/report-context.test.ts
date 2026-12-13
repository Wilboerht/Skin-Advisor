import { describe, expect, it } from "vitest";
import {
  ADVISOR_REPORT_MAX_AGE_DAYS,
  buildReportBlock,
  reportAgeDays,
  stripExpiredReportProfile,
} from "../report-context";

describe("advisor report freshness", () => {
  it("90 天外的报告只提示重新测肤，不注入旧数据", () => {
    const block = buildReportBlock(null, { expired: true, ageDays: 120 });
    expect(block).toContain("没有 90 天内的有效报告");
    expect(block).toContain("120 天");
    expect(block).toContain("重新测肤");
    expect(block).not.toContain("肤质：");
  });

  it("报告过期时移除画像里的旧报告分数，保留用户自述", () => {
    const profile = stripExpiredReportProfile({
      肤质: "干性",
      过敏史: "香精",
      素颜评分: "82",
      屏障评分: "61",
      当前阶段: "屏障修护期（阶段1/3）",
    });
    expect(profile).toMatchObject({
      肤质: "干性",
      过敏史: "香精",
      当前阶段: "屏障修护期（阶段1/3）",
    });
    expect(profile).not.toHaveProperty("素颜评分");
    expect(profile).not.toHaveProperty("屏障评分");
  });

  it("报告年龄按自然日向下取整", () => {
    const now = new Date("2026-12-13T00:00:00.000Z");
    expect(reportAgeDays(new Date("2026-12-12T23:00:00.000Z"), now)).toBe(0);
    expect(reportAgeDays(new Date("2026-12-11T00:00:00.000Z"), now)).toBe(2);
    expect(ADVISOR_REPORT_MAX_AGE_DAYS).toBe(90);
  });
});
