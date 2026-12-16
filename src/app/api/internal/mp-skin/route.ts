import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { extractReportSummary } from "@/lib/internal-report";
import { resolveTrendDimensions } from "@/lib/trend-dimensions";
import { getScoreDistribution } from "@/lib/score-percentile-db";
import { percentileFromDistribution } from "@/lib/score-percentile";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { authorizeInternalRequest } from "@/lib/internal-api";
import { isDisabledUser } from "@/lib/permissions";
import { logger } from "@/lib/logger";

/**
 * 内部接口：按手机号返回微信小程序「肌肤档案」所需的测肤数据。
 * 仅供 NIHPLOD 商城服务端调用。
 * 鉴权：优先 HMAC 签名，过渡期兼容旧版 x-internal-key；
 * 一次返回最新报告摘要、趋势数据与历史分页，减少跨系统往返。
 */

const PHONE_RE = /^1[3-9]\d{9}$/;
const USER_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

interface TrendDimension {
    score?: number;
}

interface TrendFaceAnalysis {
    overallScore?: number;
    dimensions?: {
        wrinkles?: TrendDimension;
        waterOil?: TrendDimension;
        spots?: TrendDimension;
        texture?: TrendDimension;
    };
}

const asFaceAnalysis = (result: unknown): TrendFaceAnalysis | undefined =>
    (result as { faceAnalysis?: TrendFaceAnalysis } | null | undefined)?.faceAnalysis;

export async function GET(request: NextRequest) {
    const auth = await authorizeInternalRequest(request, {
        legacy: "x-internal-key",
        requireSigned: true,
        allowedProjects: ["advisor", "mall"],
    });
    if (!auth.ok) {
        return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
    }

    // 优先按主站 userId 关联（稳定，不受手机号脱敏/换绑影响）；兼容旧调用方 phone
    const userIdParam = request.nextUrl.searchParams.get("userId") || "";
    const phone = request.nextUrl.searchParams.get("phone") || "";
    if (userIdParam) {
        if (!USER_ID_RE.test(userIdParam)) {
            return NextResponse.json({ error: "Invalid userId" }, { status: 400 });
        }
    } else if (!PHONE_RE.test(phone)) {
        return NextResponse.json({ error: "Invalid phone" }, { status: 400 });
    }
    const subjectKey = userIdParam || phone;

    // 限制深分页上界，避免内部密钥泄漏后用超大 page 触发巨量读取
    const page = Math.min(100, Math.max(1, parseInt(request.nextUrl.searchParams.get("page") || "1", 10) || 1));
    const pageSize = Math.min(20, Math.max(1, parseInt(request.nextUrl.searchParams.get("limit") || "10", 10) || 10));

    // 限流分三层：
    // 1. IP 级严格桶（30/min）：手机号反查接口，防密钥泄漏后被批量遍历手机号；
    //    商城服务端出口是同一 IP，正常调用为低频单用户触发，30/min 足够。
    // 2. 手机号级细粒度配额——按 IP 计数会让所有用户共享配额。
    const ip = getClientIP(request);
    const ipLimitResult = await rateLimit(`internal-mp-skin-ip-${ip}`, "default", { maxRequests: 30, windowMs: 60 * 1000 });
    if (!ipLimitResult.success) {
        logger.warn("internal mp-skin ip rate limited", { ip });
        return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }
    const phoneLimitResult = await rateLimit(`internal-mp-skin-phone-${subjectKey}`, "advisor");
    if (!phoneLimitResult.success) {
        logger.warn("internal mp-skin subject rate limited", {
            phonePrefix: phone ? phone.slice(0, 3) : undefined,
            hasUserId: Boolean(userIdParam),
        });
        return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    try {
        const user = userIdParam
            ? await prisma.user.findUnique({
                  where: { id: userIdParam },
                  select: { id: true, role: true },
              })
            : await prisma.user.findUnique({
                  where: { phoneNumber: phone },
                  select: { id: true, role: true },
              });

        if (!user) {
            return NextResponse.json({ linked: false });
        }
        // 子站账号被禁用：商城肌肤档案卡片不展示该用户数据
        if (isDisabledUser(user.role)) {
            return NextResponse.json({ linked: false, disabled: true });
        }

        const historyWhere = {
            userId: user.id,
            completedAt: { not: null },
            archivedAt: null, // 冷层归档摘要对用户不可见
        };

        const [recentSessions, historySessions, total] = await Promise.all([
            // 最新 5 条完整报告：仅用于 latest 摘要与趋势
            prisma.advisorSession.findMany({
                where: historyWhere,
                orderBy: { completedAt: "desc" },
                select: {
                    sessionId: true,
                    completedAt: true,
                    expiresAt: true,
                    answers: true,
                    analysisResult: true,
                },
                take: 5,
            }),
            // 历史页只读汇总表，避免深分页把完整 analysisResult 全部拉出
            prisma.advisorSession.findMany({
                where: historyWhere,
                orderBy: { completedAt: "desc" },
                skip: (page - 1) * pageSize,
                take: pageSize,
                select: {
                    sessionId: true,
                    completedAt: true,
                    skinAssessment: {
                        select: { overallScore: true, skinTypeLabel: true },
                    },
                },
            }),
            prisma.advisorSession.count({ where: historyWhere }),
        ]);

        if (recentSessions.length === 0) {
            return NextResponse.json({
                linked: true,
                latest: null,
                trends: null,
                history: [],
                pagination: { page, limit: pageSize, total: 0, totalPages: 0 },
            });
        }

        // ===== 最新报告摘要 =====
        const latestSession = recentSessions[0];
        // 真实聚合百分位（与前端证书口径一致）；聚合失败不阻断主流程
        let latestPercentile: number | null = null;
        try {
            const latestScore = asFaceAnalysis(latestSession.analysisResult)?.overallScore;
            if (typeof latestScore === "number") {
                const dist = await getScoreDistribution();
                latestPercentile = percentileFromDistribution(dist, Math.round(latestScore));
            }
        } catch (e) {
            logger.warn("mp-skin percentile aggregate failed", { error: String(e) });
        }
        const latestSummary = extractReportSummary(
            latestSession.analysisResult,
            latestSession.sessionId,
            latestSession.answers,
            latestPercentile
        );
        const latest = latestSummary.found
            ? {
                ...latestSummary,
                completedAt: latestSession.completedAt?.toISOString() ?? null,
                expiresAt: latestSession.expiresAt?.toISOString() ?? null,
            }
            : null;

        // ===== 趋势：最近 5 次（时间正序），缺失维度用 null 表示断线而非 0 分 =====
        // texture 由 6 区域均值派生（十维中无该维度），口径见 lib/trend-dimensions.ts
        const trendSessions = recentSessions.slice(0, 5).reverse();
        const trendFaces = trendSessions.map(s => asFaceAnalysis(s.analysisResult));
        const trendDims = trendSessions.map(s => resolveTrendDimensions(
            (s.analysisResult as { faceAnalysis?: unknown } | null | undefined)?.faceAnalysis
        ));
        const trends = trendSessions.length >= 2
            ? {
                dates: trendSessions.map(s => s.completedAt?.toISOString() ?? ""),
                scores: trendFaces.map(f => f?.overallScore ?? null),
                dimensions: {
                    wrinkles: trendDims.map(d => d.wrinkles),
                    waterOil: trendDims.map(d => d.waterOil),
                    spots: trendDims.map(d => d.spots),
                    texture: trendDims.map(d => d.texture),
                },
            }
            : null;

        // ===== 历史分页（轻量字段） =====
        const missingAssessmentIds = historySessions
            .filter((session) => !session.skinAssessment)
            .map((session) => session.sessionId);
        const fallbackHistory = missingAssessmentIds.length > 0
            ? await prisma.advisorSession.findMany({
                where: { sessionId: { in: missingAssessmentIds } },
                select: { sessionId: true, analysisResult: true },
            })
            : [];
        const fallbackById = new Map(
            fallbackHistory.map((session) => [session.sessionId, session.analysisResult])
        );
        const historyItems = historySessions.map(s => {
            if (s.skinAssessment) {
                return {
                    sessionId: s.sessionId,
                    completedAt: s.completedAt?.toISOString() ?? null,
                    overallScore: s.skinAssessment.overallScore,
                    skinTypeLabel: s.skinAssessment.skinTypeLabel,
                };
            }
            const summary = extractReportSummary(fallbackById.get(s.sessionId), s.sessionId);
            return {
                sessionId: s.sessionId,
                completedAt: s.completedAt?.toISOString() ?? null,
                overallScore: summary.found ? summary.overallScore ?? null : null,
                skinTypeLabel: summary.found ? summary.skinTypeLabel ?? null : null,
            };
        });

        return NextResponse.json({
            linked: true,
            latest,
            trends,
            history: historyItems,
            pagination: {
                page,
                limit: pageSize,
                total,
                totalPages: Math.ceil(total / pageSize),
            },
        });
    } catch (error) {
        logger.error("internal mp-skin failed", { error: String(error) });
        return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
}
