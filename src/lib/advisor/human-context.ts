export interface AdvisorHumanServiceInput {
  open: boolean;
  label: string;
  nextOpenLabel?: string;
}

export interface AdvisorHumanContextInput {
  membershipLevel?: string | null;
  humanAdvisor?: boolean;
  humanService?: AdvisorHumanServiceInput | null;
}

const LEVEL_LABELS: Record<string, string> = {
  REGULAR: "普通会员",
  SILVER: "银卡会员",
  GOLD: "金卡会员",
  DIAMOND: "钻石卡会员",
  ADVANCED: "金卡会员（历史等级）",
};

function cleanServiceLabel(value: string): string {
  return String(value ?? "")
    .replace(/[\r\n【】\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function buildAdvisorHumanContext(input: AdvisorHumanContextInput): string {
  const level = input.membershipLevel || "UNKNOWN";
  const levelLabel = LEVEL_LABELS[level] || "未知等级";
  const humanAdvisor = Boolean(input.humanAdvisor) && level === "DIAMOND";
  const service = input.humanService ?? null;
  const serviceLabel = service ? cleanServiceLabel(service.label) : "";

  const lines = ["【当前会员与人工】", `会员等级：${levelLabel}`];
  lines.push(`人工专属权益：${humanAdvisor ? "有" : "无"}`);

  if (service) {
    lines.push(
      `人工服务时间：${serviceLabel}；当前${service.open ? "服务中" : "非服务时间"}。`
    );
  } else {
    lines.push("人工服务时间：以页面提示为准。");
  }

  if (!humanAdvisor) {
    lines.push(
      "人工规则：当前等级没有人工专属顾问。客户要求人工时，主动说明人工专属护肤顾问为钻石卡权益，并引导客户在会员中心了解升级钻石卡；当前继续用 AI 顾问服务，不得声称已转接人工。"
    );
  } else if (service?.open) {
    lines.push(
      "人工规则：客户需要人工时，可以说明“如需人工，请点击右上角「转人工」”。不得声称已转接、已通知或人工马上回复。"
    );
  } else if (service) {
    lines.push(
      `人工规则：当前非服务时间。客户需要人工时，说明人工服务时间为${serviceLabel}，可以留言，人工将在下个服务时段处理；不得声称已转接或人工马上回复。`
    );
  } else {
    lines.push(
      "人工规则：客户需要人工时，引导使用页面上的转人工入口；不得声称已转接、已通知或人工马上回复。"
    );
  }

  lines.push(
    "身份规则：你始终是 AI 护肤顾问，不得自称人工、医生、专家或品牌官方客服。"
  );
  return lines.join("\n");
}
