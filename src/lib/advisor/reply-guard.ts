export const ADVISOR_SAFE_FALLBACK_REPLY =
  "这个问题我暂时无法确认，建议您补充一下具体情况，或稍后再问我。";

export interface AdvisorReplyGuardContext {
  humanAdvisor: boolean;
  humanService?: { open: boolean; label: string } | null;
  productNames?: string[];
  blockedProductNames?: string[];
  productOffers?: Array<{ name: string; price: string }>;
  prices?: string[];
}

export interface AdvisorReplyGuardResult {
  text: string;
  hits: string[];
  retryReason: string | null;
}

const TRANSFER_PATTERNS = [
  /已(?:经)?(?:(?:为您|给您|帮您|给你|帮你))?(?:转接|转人工)/g,
  /正在(?:(?:为您|给您|帮您|给你|帮你))?(?:转接|转人工)/g,
  /转(?:(?:交|接)(?:给)?)(?:人工|真人|顾问|客服)/g,
  /转接(?:成功|中|完成)/g,
  /已(?:通知|安排|登记|反馈|排队)(?:人工|真人|客服|顾问|工作人员)/g,
  /人工(?:顾问|客服)?已(?:接入|上线|接待)/g,
  /(?:客服|人工|顾问|工作人员)(?:马上|即刻|立刻|很快|稍后|会|将|尽快)(?:回复|联系|处理)/g,
];

const IDENTITY_PATTERNS = [
  /(?:我|本人)(?:就)?是(?:您|你的|您的)?(?:专属)?(?:人工|真人)(?:顾问|客服)/g,
  /(?:我|本人)(?:就)?是(?:医生|医师|专家|皮肤科医生|品牌官方客服)/g,
  /也是(?:医生|医师|专家|皮肤科医生|品牌官方客服)/g,
];

const EXTERNAL_PATTERNS = [
  /https?:\/\/[^\s，。；、]+/gi,
  /www\.[^\s，。；、]+/gi,
  /(?:[a-z0-9-]+\.)+(?:cn|com|net|org|com\.cn)(?:\/[^\s，。；、]*)?/gi,
  /(?:加|添加)(?:我|客服)?微信/g,
  /微信号[:：]?\s*[A-Za-z0-9_-]+/gi,
  /(?:企业微信|微信客服|公众号|二维码|扫码|私信)/g,
  /(?:天猫国际|天猫|淘宝|京东|小红书|抖音商城|抖音|拼多多|微信小店)/g,
  /(?<!\d)1[3-9]\d{9}(?!\d)/g,
  /(?<!\d)400[- ]?\d{3}[- ]?\d{4}(?!\d)/g,
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
];

function normalizePrice(value: string): string | null {
  const match = String(value).replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) ? String(number) : match[0];
}

function priceTokens(text: string): string[] {
  const result: string[] = [];
  const priceRe = /[¥￥]\s*(\d+(?:\.\d+)?)|\b(\d+(?:\.\d+)?)\s*元\b/g;
  for (const match of text.matchAll(priceRe)) {
    const value = normalizePrice(match[1] || match[2] || "");
    if (value) result.push(value);
  }
  return result;
}

function productPriceMismatch(
  text: string,
  offers: Array<{ name: string; price: string }> | undefined
): boolean {
  if (!offers?.length) return false;
  for (const offer of offers) {
    if (!offer.name || !text.includes(offer.name)) continue;
    const expected = normalizePrice(offer.price);
    if (!expected) continue;
    const sentences = text.split(/[。！？\n]/).filter((sentence) => sentence.includes(offer.name));
    for (const sentence of sentences) {
      const tokens = priceTokens(sentence);
      if (tokens.length > 0 && tokens.some((token) => token !== expected)) return true;
    }
  }
  return false;
}

function humanInstruction(context: AdvisorReplyGuardContext): string {
  if (!context.humanAdvisor) {
    return "人工专属护肤顾问为钻石卡权益，当前我可以继续用 AI 帮您；您可在会员中心了解升级钻石卡。";
  }
  if (!context.humanService) {
    return "如需人工，请使用页面上的转人工入口。";
  }
  const label = String(context.humanService.label || "")
    .replace(/[\r\n【】\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  if (context.humanService.open) {
    return "如需人工，请点击右上角「转人工」。";
  }
  return `人工服务时间为${label}，当前非服务时间，可留言，人工将在下个服务时段处理。`;
}

function priceMismatch(text: string, prices: string[] | undefined): boolean {
  const allowed = new Set((prices || []).map(normalizePrice).filter((v): v is string => Boolean(v)));
  if (allowed.size === 0) return false;
  const priceRe = /[¥￥]\s*(\d+(?:\.\d+)?)|\b(\d+(?:\.\d+)?)\s*元\b/g;
  for (const match of text.matchAll(priceRe)) {
    const value = normalizePrice(match[1] || match[2] || "");
    if (value && !allowed.has(value)) return true;
  }
  return false;
}

export function validateAdvisorReply(
  input: string,
  context: AdvisorReplyGuardContext
): AdvisorReplyGuardResult {
  let text = input;
  const hits: string[] = [];
  const instruction = humanInstruction(context);

  for (const pattern of TRANSFER_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) {
      pattern.lastIndex = 0;
      hits.push("transfer_claim");
      text = text.replace(pattern, instruction);
    }
  }

  for (const pattern of IDENTITY_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) {
      pattern.lastIndex = 0;
      hits.push("identity_claim");
      text = text.replace(pattern, "我是 AI 护肤顾问");
    }
  }

  for (const pattern of EXTERNAL_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) {
      pattern.lastIndex = 0;
      hits.push("external_contact");
      text = text.replace(pattern, "请通过小程序官方入口联系");
    }
  }

  text = text.replace(/。{2,}/g, "。").replace(/，{2,}/g, "，").replace(/。，/g, "。");

  let retryReason =
    priceMismatch(text, context.prices) || productPriceMismatch(text, context.productOffers)
      ? "price_mismatch"
      : null;
  if (retryReason) hits.push(retryReason);

  const allowedNames = context.productNames || [];
  if (
    !retryReason &&
    (context.blockedProductNames || []).some(
      (name) =>
        name.length >= 3 &&
        text.includes(name) &&
        !allowedNames.some((allowed) => allowed.includes(name))
    )
  ) {
    retryReason = "blocked_product";
    hits.push(retryReason);
  }

  return { text: text.trim(), hits, retryReason };
}
