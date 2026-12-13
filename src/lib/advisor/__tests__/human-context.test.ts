import { describe, expect, it } from "vitest";
import { buildAdvisorHumanContext } from "../human-context";

describe("buildAdvisorHumanContext", () => {
  it("钻石卡服务时间内只提示按钮，不声称已转接", () => {
    const block = buildAdvisorHumanContext({
      membershipLevel: "DIAMOND",
      humanAdvisor: true,
      humanService: { open: true, label: "工作日 10:30–18:00" },
    });
    expect(block).toContain("钻石卡会员");
    expect(block).toContain("人工专属权益：有");
    expect(block).toContain("点击右上角");
    expect(block).not.toContain("已为您转接");
  });

  it("银卡/金卡明确人工为钻石卡权益并继续 AI", () => {
    const block = buildAdvisorHumanContext({
      membershipLevel: "GOLD",
      humanAdvisor: false,
      humanService: { open: true, label: "工作日 10:30–18:00" },
    });
    expect(block).toContain("人工专属权益：无");
    expect(block).toContain("钻石卡权益");
    expect(block).toContain("继续用 AI");
    expect(block).not.toContain("点击右上角");
  });

  it("钻石卡非服务时间提示留言和下个服务时段", () => {
    const block = buildAdvisorHumanContext({
      membershipLevel: "DIAMOND",
      humanAdvisor: true,
      humanService: { open: false, label: "工作日 10:30–18:00" },
    });
    expect(block).toContain("当前非服务时间");
    expect(block).toContain("可以留言");
    expect(block).toContain("下个服务时段");
    expect(block).not.toContain("已为您转接");
  });
});
