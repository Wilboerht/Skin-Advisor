/**
 * 广告法禁语与品牌名输出侧兜底。
 * prompt 已要求模型自律，这里作为最后防线：命中即替换，绝不放行原文。
 */

interface ReplacementRule {
  pattern: RegExp;
  replacement: string;
  label: string;
}

const RULES: ReplacementRule[] = [
  { pattern: /当天见效/g, replacement: "坚持使用有助于看到变化", label: "当天见效" },
  { pattern: /永不反弹/g, replacement: "长期坚持有助于维持好状态", label: "永不反弹" },
  { pattern: /无效退款/g, replacement: "如有问题可联系售后咨询", label: "无效退款" },
  { pattern: /见效快/g, replacement: "坚持使用有助于改善", label: "见效快" },
  { pattern: /生长因子/g, replacement: "修护成分", label: "生长因子" },
  { pattern: /抗老/g, replacement: "抗初老", label: "抗老" },
  { pattern: /抗皱/g, replacement: "改善细纹", label: "抗皱" },
  { pattern: /除皱/g, replacement: "改善细纹", label: "除皱" },
  { pattern: /祛斑/g, replacement: "提亮", label: "祛斑" },
  { pattern: /美白/g, replacement: "提亮", label: "美白" },
  { pattern: /根治/g, replacement: "改善", label: "根治" },
  { pattern: /百分百/g, replacement: "很大程度", label: "百分百" },
  { pattern: /消炎/g, replacement: "舒缓", label: "消炎" },
  { pattern: /杀菌/g, replacement: "清洁", label: "杀菌" },
  { pattern: /排毒/g, replacement: "调理", label: "排毒" },
  { pattern: /凡士林类/g, replacement: "矿脂类", label: "凡士林类" },
  { pattern: /凡士林/g, replacement: "矿脂类", label: "凡士林" },
  { pattern: /绝对(?![不没别])/g, replacement: "非常", label: "绝对" },
  { pattern: /永久/g, replacement: "持久", label: "永久" },
  { pattern: /顶级/g, replacement: "高端", label: "顶级" },
  {
    pattern: /(?<!就医)(?<!医院)(?<!就诊)(?<!接受)(?<!建议)(?<!需要)(?<!及时)(?<!应该)治疗/g,
    replacement: "修护",
    label: "治疗",
  },
  { pattern: /纯天然|纯植物/g, replacement: "温和配方", label: "纯天然" },
  { pattern: /无刺激|零刺激/g, replacement: "温和", label: "无刺激" },
  { pattern: /医美级|药妆/g, replacement: "进阶护理", label: "医美级" },
  { pattern: /抗衰老/g, replacement: "抗初老", label: "抗衰老" },
  { pattern: /淡斑/g, replacement: "提亮", label: "淡斑" },
  { pattern: /去皱/g, replacement: "改善细纹", label: "去皱" },
  { pattern: /保证/g, replacement: "有助于", label: "保证" },
  { pattern: /100%/g, replacement: "多数情况下", label: "100%" },
  { pattern: /最好|最强|最高级/g, replacement: "更合适", label: "绝对化用语" },
  {
    pattern: /(?<!无法)(?<!难以)治愈(?!系)/g,
    replacement: "辅助改善",
    label: "治愈",
  },
  {
    pattern: /第一(?![步次个天条])(?!时间)/g,
    replacement: "前列",
    label: "第一",
  },
];

const ORDERED = [...RULES].sort((a, b) => b.pattern.source.length - a.pattern.source.length);

export function sanitizeAdvisorReply(text: string): { text: string; hits: string[] } {
  if (!text) return { text, hits: [] };
  const hits: string[] = [];
  let next = text;
  for (const rule of ORDERED) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(next)) {
      hits.push(rule.label);
      next = next.replace(rule.pattern, rule.replacement);
    }
  }
  return { text: next, hits };
}
