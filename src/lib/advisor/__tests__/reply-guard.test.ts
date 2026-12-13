import { describe, expect, it } from "vitest";
import { validateAdvisorReply } from "../reply-guard";

const service = { open: true, label: "工作日 10:30–18:00" };

describe("validateAdvisorReply", () => {
  it("银卡/金卡不会出现已转接话术", () => {
    const result = validateAdvisorReply("已为您转接人工顾问，请稍候。", {
      humanAdvisor: false,
    });
    expect(result.text).toContain("钻石卡权益");
    expect(result.text).not.toContain("已为您转接");
    expect(result.hits).toContain("transfer_claim");
  });

  it("钻石卡服务时间内替换为按钮提示", () => {
    const result = validateAdvisorReply("已经为您转接人工客服。", {
      humanAdvisor: true,
      humanService: service,
    });
    expect(result.text).toContain("点击右上角");
    expect(result.text).not.toContain("已经为您转接");
  });

  it("识别已帮您转接等变体", () => {
    const result = validateAdvisorReply("已帮您转接人工顾问。", {
      humanAdvisor: false,
    });
    expect(result.text).not.toContain("已帮您转接");
    expect(result.hits).toContain("transfer_claim");
  });

  it("钻石卡非服务时间提示服务时段和留言", () => {
    const result = validateAdvisorReply("正在为您转接人工。", {
      humanAdvisor: true,
      humanService: { open: false, label: "工作日 10:30–18:00" },
    });
    expect(result.text).toContain("工作日 10:30–18:00");
    expect(result.text).toContain("非服务时间");
    expect(result.text).not.toContain("正在为您转接");
  });

  it("清除外部链接、微信、二维码、平台名和手机号", () => {
    const result = validateAdvisorReply(
      "可以加微信 13800138000，扫码看 https://evil.example 或 NIHPLOD.cn，也可以去天猫国际",
      { humanAdvisor: false }
    );
    expect(result.text).not.toContain("https://");
    expect(result.text).not.toContain("13800138000");
    expect(result.text).not.toContain("微信");
    expect(result.text).not.toContain("扫码");
    expect(result.text).not.toContain("NIHPLOD.cn");
    expect(result.text).not.toContain("天猫国际");
    expect(result.hits).toContain("external_contact");
  });

  it("拦截冒充人工、医生或官方客服", () => {
    const result = validateAdvisorReply("我是您的专属人工顾问，也是皮肤科医生。", {
      humanAdvisor: false,
    });
    expect(result.text).toContain("我是 AI 护肤顾问");
    expect(result.text).not.toContain("专属人工顾问");
    expect(result.text).not.toContain("皮肤科医生");
    expect(result.hits).toContain("identity_claim");
  });

  it("价格不在产品库时要求一次重试", () => {
    const result = validateAdvisorReply("这款面霜现在 ¥999。", {
      humanAdvisor: false,
      prices: ["680", "980"],
    });
    expect(result.retryReason).toBe("price_mismatch");
  });

  it("产品库内的价格不触发重试", () => {
    const result = validateAdvisorReply("这款面霜现在 ¥980。", {
      humanAdvisor: false,
      prices: ["680", "980"],
    });
    expect(result.retryReason).toBeNull();
  });

  it("产品名与价格错配时要求重试", () => {
    const result = validateAdvisorReply("净透温和洁面慕斯现在 ¥980。", {
      humanAdvisor: false,
      prices: ["680", "980"],
      productOffers: [{ name: "净透温和洁面慕斯", price: "680" }],
    });
    expect(result.retryReason).toBe("price_mismatch");
  });

  it("提到安全过滤产品时要求重试", () => {
    const result = validateAdvisorReply("可以试试孕期不适用面霜。", {
      humanAdvisor: false,
      blockedProductNames: ["孕期不适用面霜"],
    });
    expect(result.retryReason).toBe("blocked_product");
  });
});
