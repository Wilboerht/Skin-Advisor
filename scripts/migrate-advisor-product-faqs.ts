/**
 * 将旧版静态知识库中的产品 FAQ / 孕期禁忌迁移到子站产品库。
 *
 * 用法：
 *   npx tsx scripts/migrate-advisor-product-faqs.ts            # dry-run
 *   npx tsx scripts/migrate-advisor-product-faqs.ts --apply    # 写库
 *   npx tsx scripts/migrate-advisor-product-faqs.ts --production --apply
 *   npx tsx scripts/migrate-advisor-product-faqs.ts --apply --force
 *
 * 说明：
 * - 只填 aiFaqs 为空的产品；已有 FAQ 默认不覆盖，--force 才覆盖。
 * - negativeFor 只在为空时回填，避免覆盖运营已配置的禁忌。
 * - 产品昵称仅用于匹配旧知识库，不写入数据库。
 */
import dotenv from "dotenv";

const useProductionEnv = process.argv.includes("--production");
if (useProductionEnv) {
  dotenv.config({ path: ".env.production.local" });
  dotenv.config({ path: ".env.production" });
}
dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

const apply = process.argv.includes("--apply");
const force = process.argv.includes("--force");

const LEGACY_PRODUCTS: Array<{
  nickname: string;
  formalName: string;
  /** 兼容历史正式名差异（如“护理油/美容油”） */
  matchNames?: string[];
  negativeFor: string[];
}> = [
  { nickname: "云朵洁面", formalName: "净透温和洁面慕斯", negativeFor: [] },
  {
    nickname: "黑曜磨砂膏",
    formalName: "匀衡磨砂膏",
    negativeFor: ["孕妇", "哺乳期"],
  },
  { nickname: "守护面膜", formalName: "臻奢赋活莱赛尔面膜", negativeFor: [] },
  { nickname: "童颜精华露", formalName: "时光涅槃臻萃精华露", negativeFor: [] },
  { nickname: "白魔法面霜", formalName: "恒采修护面霜", negativeFor: [] },
  {
    nickname: "蛋定防晒",
    formalName: "轻透长护防晒霜",
    negativeFor: ["孕妇", "哺乳期"],
  },
  { nickname: "聚宝瓶身体乳", formalName: "新生焕活身体乳", negativeFor: [] },
  { nickname: "随身笔护手霜", formalName: "抚纹紧致护手霜", negativeFor: [] },
  {
    nickname: "绿魔法护理油",
    formalName: "臻萃呵护美容油",
    matchNames: ["臻萃呵护美容油", "臻萃呵护护理油"],
    negativeFor: ["孕妇", "哺乳期"],
  },
];

const SHORT_ALIASES = [
  "云朵",
  "黑曜",
  "守护",
  "童颜",
  "白魔法",
  "蛋定",
  "聚宝瓶",
  "随身笔",
  "绿魔法",
];

const OLD_FORMAL_NAMES: Array<[string, string]> = [
  ["臻萃呵护护理油", "臻萃呵护美容油"],
];

function replaceNicknames(text: string): string {
  let out = text;
  // 先移除完整昵称括号，再移除短昵称括号，避免留下空括号。
  for (const item of LEGACY_PRODUCTS) {
    out = out.split(`（${item.nickname}）`).join("");
    out = out.split(`(${item.nickname})`).join("");
  }
  for (const alias of SHORT_ALIASES) {
    out = out.split(`（${alias}）`).join("");
    out = out.split(`(${alias})`).join("");
    out = out.split(alias).join("");
  }
  for (const [oldName, newName] of OLD_FORMAL_NAMES) {
    out = out.split(oldName).join(newName);
  }
  for (const item of LEGACY_PRODUCTS) {
    out = out.split(item.nickname).join(item.formalName);
  }
  return out.replace(/\s+/g, " ").trim();
}

function matchesLegacyProduct(product: { name: string }, meta: (typeof LEGACY_PRODUCTS)[number]): boolean {
  return (meta.matchNames ?? [meta.formalName]).includes(product.name);
}

function extractFaqs(knowledge: string): Map<string, Array<{ question: string; answer: string }>> {
  const result = new Map<string, Array<{ question: string; answer: string }>>();
  const sectionRegex = /# --- 产品FAQ：([^\r\n-]+) ---\r?\n([\s\S]*?)(?=\r?\n# ---|$)/g;
  let section: RegExpExecArray | null;
  while ((section = sectionRegex.exec(knowledge))) {
    const nickname = section[1].trim();
    const meta = LEGACY_PRODUCTS.find((item) => item.nickname === nickname);
    if (!meta) continue;
    const faqs: Array<{ question: string; answer: string }> = [];
    const qaRegex = /Q:\s*([\s\S]*?)\r?\nA:\s*([\s\S]*?)(?=\r?\n\r?\nQ:|\r?\n\r?\n# ---|$)/g;
    let qa: RegExpExecArray | null;
    while ((qa = qaRegex.exec(section[2]))) {
      const question = replaceNicknames(qa[1]);
      const answer = replaceNicknames(qa[2]);
      // 购买渠道/价格类 FAQ 由产品库价格字段和统一话术处理，避免把平台名写进 AI 上下文。
      if (/在哪买|哪里买|购买|价格|多少钱|官方店铺|官网/.test(question)) continue;
      if (question && answer) faqs.push({ question, answer });
    }
    if (faqs.length > 0) result.set(meta.formalName, faqs);
  }
  return result;
}

async function main(): Promise<void> {
  const [{ default: prisma }, { SKINCARE_KNOWLEDGE_PRODUCT_LEGACY }] = await Promise.all([
    import("@/lib/prisma"),
    import("@/config/advisor/knowledge-legacy"),
  ]);

  try {
    const faqsByProduct = extractFaqs(SKINCARE_KNOWLEDGE_PRODUCT_LEGACY);
    const products = await prisma.product.findMany({
      select: {
        id: true,
        name: true,
        aiFaqs: true,
        negativeFor: true,
      },
      orderBy: { createdAt: "asc" },
    });

    const plan = LEGACY_PRODUCTS.map((meta) => {
      const product = products.find((item) => matchesLegacyProduct(item, meta));
      const faqs = faqsByProduct.get(meta.formalName) ?? [];
      const existingFaqs = Array.isArray(product?.aiFaqs) ? product.aiFaqs : [];
      const existingNegative = Array.isArray(product?.negativeFor) ? product.negativeFor : [];
      const shouldWriteFaqs =
        Boolean(product) && faqs.length > 0 && (force || existingFaqs.length === 0);
      const shouldWriteNegative =
        Boolean(product) &&
        meta.negativeFor.length > 0 &&
        (force || meta.negativeFor.some((tag) => !existingNegative.includes(tag)));
      return {
        formalName: meta.formalName,
        productId: product?.id ?? null,
        faqCount: faqs.length,
        writeFaqs: shouldWriteFaqs,
        writeNegativeFor: shouldWriteNegative,
      };
    });

    console.log(
      JSON.stringify(
        {
          mode: apply ? "apply" : "dry-run",
          force,
          products: plan,
        },
        null,
        2
      )
    );

    if (!apply) return;

    let updated = 0;
    for (const meta of LEGACY_PRODUCTS) {
      const product = products.find((item) => matchesLegacyProduct(item, meta));
      if (!product) continue;
      const faqs = (faqsByProduct.get(meta.formalName) ?? []).map((faq) => ({
        question: faq.question.split(meta.formalName).join(product.name),
        answer: faq.answer.split(meta.formalName).join(product.name),
      }));
      const existingFaqs = Array.isArray(product.aiFaqs) ? product.aiFaqs : [];
      const existingNegative = Array.isArray(product.negativeFor) ? product.negativeFor : [];
      const data: Record<string, unknown> = {};
      if (faqs.length > 0 && (force || existingFaqs.length === 0)) data.aiFaqs = faqs;
      if (meta.negativeFor.length > 0) {
        const merged = Array.from(new Set([...existingNegative, ...meta.negativeFor]));
        if (force || merged.length !== existingNegative.length) {
          data.negativeFor = merged;
        }
      }
      if (Object.keys(data).length === 0) continue;
      await prisma.product.update({ where: { id: product.id }, data });
      updated += 1;
    }
    console.log(`已更新 ${updated} 个产品。`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(
    "[migrate-advisor-product-faqs] 执行失败：",
    error instanceof Error ? error.message : error
  );
  process.exitCode = 1;
});
