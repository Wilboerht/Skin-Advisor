import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSessionUser, isSubsiteAccountDisabled } from "@/lib/sso-auth";
import { accountDisabledResponse } from "@/lib/api-response";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { hashIP } from "@/lib/privacy";
import { isCompletedAnalysisResult, normalizeAnalysisResult } from "@/lib/analysis-result";
import { deriveSessionPhase, phaseToStatus } from "@/lib/session-phase";
import { logger } from "@/lib/logger";
import { SessionIdSchema } from "@/lib/schemas";

export const maxDuration = 10;
/** 占位僵尸阈值：略大于单次 face/analyze 路由最大耗时（自超时 82s/80s + 清理） */
const SESSION_STALE_MS = 110 * 1000;

export async function GET(request: NextRequest) {
    try {
        // 1. 速率限制
        const ip = getClientIP(request);
        const limit = await rateLimit(`session-status-${ip}`, "session-status", {
            maxRequests: 60,
            windowMs: 60 * 1000
        });

        const rateLimitHeaders = {
            "X-RateLimit-Limit": String(limit.limit),
            "X-RateLimit-Remaining": String(limit.remaining),
            "X-RateLimit-Reset": String(limit.reset)
        };

        if (!limit.success) {
            return NextResponse.json(
                { error: "请求过于频繁，请稍后再试" },
                { status: 429, headers: rateLimitHeaders }
            );
        }

        // 2. 解析 sessionId
        const { searchParams } = new URL(request.url);
        const sessionIdParam = searchParams.get("sessionId");
        const parsedSessionId = SessionIdSchema.safeParse(sessionIdParam);
        if (!parsedSessionId.success) {
            return NextResponse.json(
                { error: "缺少或无效的 sessionId 参数" },
                { status: 400, headers: rateLimitHeaders }
            );
        }
        const sessionId = parsedSessionId.data;

        // 3. 查询 session
        const session = await prisma.advisorSession.findUnique({
            where: { sessionId },
            select: {
                analysisStartedAt: true,
                completedAt: true,
                analysisResult: true,
                faceScanStartedAt: true,
                faceScanCompletedAt: true,
                archivedAt: true,
                ip: true,
                userId: true
            }
        });

        if (!session) {
            return NextResponse.json(
                { status: "not_found", sessionId },
                { status: 404, headers: rateLimitHeaders }
            );
        }

        // 4. 状态判断：以 analysisResult 的实际内容 + 阶段时间戳为准。
        // completedAt 是展示/排序字段；拆步后它可能短暂为空，但报告已经可读。
        const rawResult = session.analysisResult as Record<string, unknown> | null;
        const hasReport = isCompletedAnalysisResult(rawResult);
        const nowMs = Date.now();
        const analysisStartedMs = session.analysisStartedAt
            ? new Date(session.analysisStartedAt).getTime()
            : NaN;
        // 进程被杀/请求异常中断后 analysisStartedAt 可能长期残留：超过 110s 视为僵尸，
        // 不再返回 text_analyzing，避免客户端重试一直拿到 202 并空等。
        const analysisStale = Number.isFinite(analysisStartedMs)
            && nowMs - analysisStartedMs > SESSION_STALE_MS;
        // 免费重试进行中：completedAt 保留旧报告，analysisStartedAt 被更新为本次重试开始时间。
        // 此时必须返回 text_analyzing，否则轮询会立刻拿到旧报告，前端误以为重试已完成。
        const retryInProgress = !!session.completedAt
            && !!session.analysisStartedAt
            && new Date(session.analysisStartedAt).getTime() > new Date(session.completedAt).getTime();
        // 重试超时同样视为僵尸：回落到旧报告，避免前端无限轮询
        const retryStale = retryInProgress && analysisStale;

        const phase = deriveSessionPhase({
            faceScanStartedAt: session.faceScanStartedAt,
            faceScanCompletedAt: session.faceScanCompletedAt,
            analysisStartedAt: analysisStale && !session.completedAt ? null : session.analysisStartedAt,
            completedAt: session.completedAt,
            hasReport,
            retryInProgress,
            retryStale,
            now: nowMs,
            staleMs: SESSION_STALE_MS,
        });
        const status = phaseToStatus(phase);

        // 5. 所有权校验：对所有状态统一检查，防止 session 枚举攻击
        const currentUser = await getSessionUser(request);
        if (!currentUser && (await isSubsiteAccountDisabled(request))) {
            return accountDisabledResponse();
        }
        const currentIpHash = hashIP(ip);
        let forbidden = false;

        if (session.userId) {
            // 登录用户会话：必须本人
            if (currentUser?.id !== session.userId) {
                forbidden = true;
            }
        } else {
            // 游客会话：必须有 IP 哈希且匹配
            if (!session.ip || session.ip !== currentIpHash) {
                forbidden = true;
            }
        }

        if (forbidden) {
            // 返回 not_found 而非 forbidden，避免泄露 session 存在性
            return NextResponse.json(
                { status: "not_found", sessionId },
                { status: 404, headers: rateLimitHeaders }
            );
        }
        if (session.archivedAt) {
            return NextResponse.json(
                { status: "not_found", sessionId },
                { status: 404, headers: rateLimitHeaders }
            );
        }

        // 6. completed 时返回结果
        if (status === "completed") {
            const rawResult = session.analysisResult as Record<string, unknown> | null;
            const normalized = rawResult ? normalizeAnalysisResult(rawResult) : null;

            return NextResponse.json(
                {
                    status,
                    phase,
                    sessionId,
                    result: normalized,
                    rawResult
                },
                { status: 200, headers: rateLimitHeaders }
            );
        }

        return NextResponse.json(
            { status, phase, sessionId },
            { status: 200, headers: rateLimitHeaders }
        );
    } catch (error: unknown) {
        const err = error instanceof Error ? error : new Error(String(error));
        logger.error("[SessionStatus] Failed to get session status:", err);
        return NextResponse.json(
            { error: "查询会话状态失败" },
            { status: 500 }
        );
    }
}
