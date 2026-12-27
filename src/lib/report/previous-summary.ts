/**
 * 上一份测肤报告摘要（热层 + 归档冷层通用）
 *
 * 趋势对比需要上一份会话的 persona / 综合分 / 肌龄 / 三个关键维度；
 * 归档冷层（buildArchivedSummary）仍保留这些分数，因此查询不能过滤 archivedAt，
 * 否则用户最近一份报告归档后趋势对比会断档。
 */
import prisma from "@/lib/prisma";
import type { PreviousTestSummary } from "@/lib/analysis-result";

type RawRecord = Record<string, unknown>;
type DimensionKey = "waterOil" | "sensitivity" | "skinTone";

function finiteNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function extractPreviousSummary(
    rawInput: unknown,
    completedAt: Date | string | null | undefined,
    sessionId?: string | null
): PreviousTestSummary | null {
    const raw = (rawInput ?? null) as RawRecord | null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

    const face = raw.faceAnalysis as RawRecord | undefined;
    const skin = (raw.skinProfile ?? raw.skinAnalysis) as RawRecord | undefined;
    const dims = face?.dimensions as RawRecord | undefined;
    const dimScore = (key: DimensionKey): number | null => {
        const dim = dims?.[key] as { score?: unknown } | undefined;
        return finiteNumber(dim?.score);
    };

    const at = completedAt
        ? (completedAt instanceof Date ? completedAt.toISOString() : completedAt)
        : (typeof raw.analyzedAt === "string" ? raw.analyzedAt : null);

    const summary: PreviousTestSummary = {
        persona: typeof raw.persona === "string" ? raw.persona : null,
        score: finiteNumber(face?.overallScore),
        skinAge: finiteNumber(skin?.skinAge),
        at,
        sessionId: sessionId ?? null,
        dimensions: {
            waterOil: dimScore("waterOil"),
            sensitivity: dimScore("sensitivity"),
            skinTone: dimScore("skinTone"),
        },
    };

    if (summary.persona == null && summary.score == null && summary.skinAge == null) return null;
    return summary;
}

export interface PreviousSummaryQuery {
    before?: Date | null;
    excludeSessionId?: string | null;
}

export async function getPreviousSummaryForUser(
    userId: string,
    query: PreviousSummaryQuery = {}
): Promise<PreviousTestSummary | null> {
    const before = query.before && !Number.isNaN(query.before.getTime()) ? query.before : null;
    const excludeSessionId = query.excludeSessionId?.trim() || "";
    const where: Record<string, unknown> = {
        userId,
        completedAt: before ? { not: null, lt: before } : { not: null },
    };
    if (excludeSessionId) {
        where.sessionId = { not: excludeSessionId };
    }

    const row = await prisma.advisorSession.findFirst({
        where,
        orderBy: { completedAt: "desc" },
        select: {
            sessionId: true,
            completedAt: true,
            analysisResult: true,
        },
    });
    if (!row) return null;
    return extractPreviousSummary(row.analysisResult, row.completedAt, row.sessionId);
}
