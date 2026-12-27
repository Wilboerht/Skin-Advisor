import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser, isSubsiteAccountDisabled } from "@/lib/sso-auth";
import { accountDisabledResponse } from "@/lib/api-response";
import { enforceDataConsent } from "@/lib/consent-guard";
import { normalizeAnalysisResult } from "@/lib/analysis-result";
import type { FaceAnalysisResult } from "@/lib/advisor-utils";
import { getSkinTypeByIpKey } from "@/lib/result-content";
import { getScoreDistribution } from "@/lib/score-percentile-db";
import { fallbackPercentileForScore, percentileFromDistribution } from "@/lib/score-percentile";
import { renderReportPoster, VALID_PERSONAS } from "@/lib/report/poster";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 30;

const SESSION_ID_RE = /^[0-9A-Za-z-]{8,128}$/;
const BodySchema = z.object({
    variant: z.enum(["qr", "noqr"]).optional(),
    gender: z.enum(["male", "female"]).optional(),
    persona: z.string().max(32).optional(),
    nickname: z.string().trim().min(1).max(80).optional(),
});

/**
 * POST /api/advisor/reports/[id]/poster
 * 服务端证书海报（sharp），固定输出新版派系模板。
 */
export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id: sessionId } = await context.params;
        if (!sessionId || !SESSION_ID_RE.test(sessionId)) {
            return NextResponse.json({ error: "缺少报告参数" }, { status: 400 });
        }

        // 仅本地开发预览（mock-session）允许跳过登录与数据库校验
        const isDevMock = process.env.NODE_ENV !== "production" && sessionId === "mock-session";
        const user = await getSessionUser(request);
        if (!user && !isDevMock) {
            if (await isSubsiteAccountDisabled(request)) return accountDisabledResponse();
            return NextResponse.json({ error: "请先登录" }, { status: 401 });
        }
        if (user && !isDevMock) {
            const consentError = await enforceDataConsent(user.id);
            if (consentError) return consentError;
        }

        const ip = getClientIP(request);
        const limit = await rateLimit(`report-poster-${user?.id ?? "dev-mock"}-${ip}`, "default", {
            maxRequests: 20,
            windowMs: 60 * 1000,
        });
        if (!limit.success) {
            return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
        }

        const contentLength = Number(request.headers.get("content-length") || 0);
        if (Number.isFinite(contentLength) && contentLength > 4096) {
            return NextResponse.json({ error: "请求体过大" }, { status: 413 });
        }
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return NextResponse.json({ error: "请求体必须是 JSON 对象" }, { status: 400 });
        }
        const parsed = BodySchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json({ error: "参数错误" }, { status: 400 });
        }

        let result;
        let faceAnalysis: FaceAnalysisResult | null = null;
        let completedAt: Date | null = null;

        if (isDevMock) {
            const mock = await import("@/app/(advisor)/result/mock-result");
            result = mock.MOCK_RESULT;
            faceAnalysis = mock.MOCK_FACE_ANALYSIS;
        } else {
            const session = await prisma.advisorSession.findFirst({
                where: { sessionId, userId: user!.id, completedAt: { not: null }, archivedAt: null },
                select: { sessionId: true, completedAt: true, analysisResult: true },
            });
            if (!session) {
                return NextResponse.json({ error: "报告不存在或无权访问" }, { status: 404 });
            }
            const raw = (session.analysisResult || {}) as Record<string, unknown>;
            result = normalizeAnalysisResult(raw);
            if (!result) {
                return NextResponse.json({ error: "报告尚未生成" }, { status: 404 });
            }
            faceAnalysis = (raw.faceAnalysis as FaceAnalysisResult | null) || null;
            completedAt = session.completedAt;
        }

        const requestedPersona = parsed.data.persona;
        const persona = requestedPersona && VALID_PERSONAS.has(requestedPersona)
            ? requestedPersona
            : (result.persona && VALID_PERSONAS.has(result.persona) ? result.persona : "guardian");

        const faceGender = faceAnalysis?.gender?.value;
        const accountGender = user?.gender === "male" || user?.gender === "female" ? user.gender : undefined;
        const gender = parsed.data.gender
            ?? (faceGender === "male" || faceGender === "female" ? faceGender : undefined)
            ?? accountGender
            ?? "female";

        const advice = getSkinTypeByIpKey(persona)?.m7.suggestions
            ?.slice(0, 2)
            .map((item) => item.title);

        let percentile = fallbackPercentileForScore(
            typeof faceAnalysis?.overallScore === "number" ? faceAnalysis.overallScore : 80
        );
        let sampleSize = 0;
        if (typeof faceAnalysis?.overallScore === "number") {
            const roundedScore = Math.round(faceAnalysis.overallScore);
            if (isDevMock) {
                percentile = fallbackPercentileForScore(roundedScore);
                sampleSize = 320;
            } else {
                try {
                    const dist = await getScoreDistribution();
                    percentile = percentileFromDistribution(dist, roundedScore) ?? fallbackPercentileForScore(roundedScore);
                    sampleSize = dist.total;
                } catch (error) {
                    logger.warn("[reports/poster] percentile failed", { error: String(error) });
                    percentile = fallbackPercentileForScore(roundedScore);
                }
            }
        }

        const buffer = await renderReportPoster({
            persona,
            gender,
            variant: parsed.data.variant ?? "qr",
            nickname: parsed.data.nickname || result.nickname || user?.name || "用户",
            score: faceAnalysis?.overallScore,
            percentile,
            sampleSize,
            testDate: result.analyzedAt || completedAt?.toISOString(),
            reportId: sessionId,
            advice,
        });

        return new NextResponse(buffer as unknown as BodyInit, {
            headers: {
                "Content-Type": "image/jpeg",
                "Content-Disposition": `inline; filename="nihplod-${sessionId}.jpg"`,
                "Cache-Control": "private, no-store",
            },
        });
    } catch (error) {
        logger.error("[reports/poster] failed", { error: String(error) });
        return NextResponse.json({ error: "证书生成失败，请稍后重试" }, { status: 500 });
    }
}
