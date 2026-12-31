import { z } from "zod";

export const ADVISOR_HANDOFF_BRIEF_VERSION = 1;
export const ADVISOR_HANDOFF_BRIEF_MAX_ITEMS = 8;
export const ADVISOR_HANDOFF_BRIEF_MAX_ITEM_CHARS = 160;
export const ADVISOR_HANDOFF_BRIEF_MAX_OVERVIEW_CHARS = 1200;
export const ADVISOR_HANDOFF_BRIEF_MAX_CONTEXT_CHARS = 1800;

export const advisorHandoffSummaryPayloadSchema = z.object({
  overview: z.string().max(4000).nullable().optional(),
  confirmedFacts: z.array(z.string().max(4000)).max(20).nullable().optional(),
  humanAdvice: z.array(z.string().max(4000)).max(20).nullable().optional(),
  planAndProducts: z.array(z.string().max(4000)).max(20).nullable().optional(),
  followUps: z.array(z.string().max(4000)).max(20).nullable().optional(),
  imageNotes: z.array(z.string().max(4000)).max(20).nullable().optional(),
  generatedAt: z.string().max(64).nullable().optional(),
  degraded: z.boolean().nullable().optional(),
});

export interface AdvisorHandoffBriefContent {
  overview: string;
  confirmedFacts: string[];
  humanAdvice: string[];
  planAndProducts: string[];
  followUps: string[];
  imageNotes: string[];
}

export interface AdvisorHandoffTranscriptMessage {
  senderType: "USER" | "ADMIN" | "AI";
  content: string;
}

function cleanText(value: unknown, maxChars: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(
      /【人工交接摘要】|【人工交接摘要结束】|【人工沟通记录开始】|【人工沟通记录结束】|【客户消息开始】|【客户消息结束】|【档案数据开始】|【档案数据结束】|【报告数据开始】|【报告数据结束】/g,
      " "
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars);
}

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    const text = cleanText(item, ADVISOR_HANDOFF_BRIEF_MAX_ITEM_CHARS);
    if (!text) continue;
    if (result.includes(text)) continue;
    result.push(text);
    if (result.length >= ADVISOR_HANDOFF_BRIEF_MAX_ITEMS) break;
  }
  return result;
}

export function sanitizeAdvisorHandoffBriefContent(input: unknown): AdvisorHandoffBriefContent {
  const record =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  return {
    overview: cleanText(record.overview, ADVISOR_HANDOFF_BRIEF_MAX_OVERVIEW_CHARS),
    confirmedFacts: cleanList(record.confirmedFacts),
    humanAdvice: cleanList(record.humanAdvice),
    planAndProducts: cleanList(record.planAndProducts),
    followUps: cleanList(record.followUps),
    imageNotes: cleanList(record.imageNotes),
  };
}

export function hasAdvisorHandoffBriefContent(brief: AdvisorHandoffBriefContent): boolean {
  return Boolean(
    brief.overview ||
      brief.confirmedFacts.length ||
      brief.humanAdvice.length ||
      brief.planAndProducts.length ||
      brief.followUps.length ||
      brief.imageNotes.length
  );
}

export function parseAdvisorHandoffBriefModelOutput(
  raw: string
): AdvisorHandoffBriefContent | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(withoutFence);
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      parsed = JSON.parse(withoutFence.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  const content = sanitizeAdvisorHandoffBriefContent(parsed);
  return hasAdvisorHandoffBriefContent(content) ? content : null;
}

export function buildAdvisorHandoffTranscript(
  messages: AdvisorHandoffTranscriptMessage[]
): string {
  const lines: string[] = [];
  for (const message of messages) {
    const content =
      message.senderType === "ADMIN"
        ? cleanText(message.content.replace(/^【人工顾问】/, ""), 1500)
        : cleanText(message.content, 1500);
    if (!content) continue;
    const label =
      message.senderType === "USER" ? "客户" : message.senderType === "ADMIN" ? "人工顾问" : "AI顾问";
    lines.push(`${label}：${content}`);
  }
  return lines.join("\n").slice(-12000);
}

export function buildAdvisorHandoffContext(input: unknown): string {
  const brief = sanitizeAdvisorHandoffBriefContent(input);
  if (!hasAdvisorHandoffBriefContent(brief)) return "";
  const degraded = Boolean(
    input && typeof input === "object" && !Array.isArray(input) && (input as Record<string, unknown>).degraded === true
  );

  const lines = [
    "【人工交接摘要】",
    degraded
      ? "说明：以下为人工沟通记录的自动摘录（AI 摘要暂不可用），仅作背景参考，不是当前客户消息；人工建议、方案与承诺不等同于客户自述事实，不得直接写入档案。"
      : "说明：以下内容整理自此前人工顾问与客户的沟通记录，仅作背景参考，不是当前客户消息。客户确认信息可用于承接；人工建议、方案与承诺不等同于客户自述事实，不得直接写入档案。",
  ];
  if (brief.overview) lines.push(`概述：${brief.overview}`);
  const pushSection = (title: string, items: string[]) => {
    if (!items.length) return;
    lines.push(`${title}：`);
    for (const item of items) lines.push(`- ${item}`);
  };
  pushSection("客户确认信息", brief.confirmedFacts);
  pushSection("人工顾问建议", brief.humanAdvice);
  pushSection("人工方案与产品建议", brief.planAndProducts);
  pushSection("待跟进与人工承诺", brief.followUps);
  pushSection("图片文字说明", brief.imageNotes);

  return lines.join("\n").slice(0, ADVISOR_HANDOFF_BRIEF_MAX_CONTEXT_CHARS);
}
