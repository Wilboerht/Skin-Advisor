import { describe, expect, it } from "vitest";
import { applyStageDates, extractProfilePatch } from "../profile";
import { sanitizeAdvisorReply } from "../compliance";

describe("advisor profile tags", () => {
  it("extracts tags and hides them from the reply", () => {
    const result = extractProfilePatch(
      "好的，已经记录。\n[档案: 肤质=干皮, 过敏史=香精]\n还有什么想了解的吗？"
    );
    expect(result.reply).not.toContain("档案");
    expect(result.profilePatch).toMatchObject({ 肤质: "干皮", 过敏史: "香精" });
  });

  it("rejects illegal stage jumps and keeps other fields", () => {
    const fields = applyStageDates(
      { 当前阶段: "屏障修护期（阶段1/3）" },
      {
        当前阶段: "巩固期（阶段3/3）",
        阶段目标: "稳定",
        阶段开始: "2026-01-01",
        随访时间: "2026-01-01",
        肤质: "干皮",
      }
    );
    expect(fields.当前阶段).toBeUndefined();
    expect(fields.阶段目标).toBeUndefined();
    expect(fields.随访时间).toBeUndefined();
    expect(fields.肤质).toBe("干皮");
  });

  it("computes follow-up and stage start for a legal promotion", () => {
    const fields = applyStageDates(
      { 当前阶段: "屏障修护期（阶段1/3）" },
      { 当前阶段: "进阶期（阶段2/3）", 阶段目标: "改善泛红" }
    );
    expect(fields.阶段开始).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fields.随访时间).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("advisor output compliance", () => {
  it("replaces advertising-law banned terms", () => {
    const result = sanitizeAdvisorReply("这款产品绝对有效，可以根治痘痘，凡士林类也可以。");
    expect(result.text).toContain("非常");
    expect(result.text).toContain("改善");
    expect(result.text).toContain("矿脂类");
    expect(result.text).not.toContain("根治");
    expect(result.text).not.toContain("凡士林");
    expect(result.hits.length).toBeGreaterThan(0);
  });

  it("preserves legitimate medical referral wording", () => {
    const result = sanitizeAdvisorReply("如果出现溃烂或流脓，建议及时就医治疗。");
    expect(result.text).toContain("就医治疗");
  });
});
