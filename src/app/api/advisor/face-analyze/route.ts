import { NextRequest, NextResponse } from "next/server";
import { accountDisabledResponse, apiError } from "@/lib/api-response";
import { ErrorCode } from "@/lib/error-codes";
import crypto from "crypto";

import { analyzeImages, type VisionImage } from "@/lib/ai-vision";
import type { AIProvider } from "@/lib/ai";
import { buildSkinStateVisionNote } from "@/lib/skin-state";
import { isAIEnabled, getAISettings } from "@/lib/ai";
import { circuitBreaker } from "@/lib/circuit-breaker";
import { FaceAnalyzeRequestSchema } from "@/lib/schemas";
import {
    VISION_ANALYSIS_SYSTEM_PROMPT,
    VISION_ANALYSIS_USER_PROMPT,
    VISION_PROMPT_VERSION,
    QWEN_VISION_PROMPT,
    REGISTERED_USER_DEEP_ANALYSIS_INSTRUCTION,
    buildAgeRangeVisionNote,
} from "@/config/ai-prompts";
import { clampSkinAgeInAnalysis } from "@/lib/skin-age";
import { getSessionUser, isSubsiteAccountDisabled } from "@/lib/sso-auth";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { markUsageConsumed, reserveUsage, rollbackUsage } from "@/lib/usage-limit";
import { hashIP } from "@/lib/privacy";
import { isManagedUploadPath, isOwnedGuestUploadPath } from "@/lib/upload-paths";
import { hasConsent } from "@/lib/consent";
import prisma from "@/lib/prisma";
import { withDbRetry } from "@/lib/utils";
import { Prisma } from "@prisma/client";
import { aiLogger } from "@/lib/logger";
import { getSharedJson, setSharedJson } from "@/lib/shared-cache";
import { readJsonWithLimit } from "@/lib/http-body";

import { visionQueue } from "@/lib/ai-queue";

export const maxDuration = 95; // 服务端 82s 自超时 + 清理余量，整体低于 Cloudflare 100s 上限

/**
 * 只允许服务端签发的 guest/ 上传对象，且远程 URL 必须来自配置的 OSS 域名。
 * 防止把任意 http(s) URL 交给视觉 provider 抓取（SSRF/分析非本站图片）。
 */
function isAllowedRemoteUploadUrl(value: string): boolean {
    if (!/^https?:\/\//i.test(value)) return true;
    if (!isManagedUploadPath(value)) return false;
    try {
        const host = new URL(value).hostname.toLowerCase();
        const allowed = new Set<string>();
        const publicDomain = process.env.ALI_OSS_PUBLIC_DOMAIN;
        if (publicDomain) {
            try {
                const normalized = /^https?:\/\//i.test(publicDomain)
                    ? publicDomain
                    : `https://${publicDomain}`;
                allowed.add(new URL(normalized).hostname.toLowerCase());
            } catch {
                // ignore invalid public domain
            }
        }
        if (process.env.ALI_OSS_BUCKET && process.env.ALI_OSS_REGION) {
            allowed.add(
                `${process.env.ALI_OSS_BUCKET}.${process.env.ALI_OSS_REGION}.aliyuncs.com`.toLowerCase()
            );
        }
        return allowed.has(host);
    } catch {
        return false;
    }
}

// 脸部分析结果缓存（图片 hash -> 分析结果）
// 同一用户重复上传相同图片时跳过 AI 调用，节省成本
const faceAnalysisCache = new Map<string, { result: Record<string, unknown>; at: number; sessionId: string }>();
const FACE_CACHE_TTL_MS = 10 * 60 * 1000; // 10分钟过期
const FACE_CACHE_MAX_SIZE = 50; // 最多缓存 50 条

function buildCacheKey(
    owner: string,
    images: VisionImage[],
    skinState: string | undefined,
    provider: string,
    model: string,
    systemPrompt: string
): string {
    const samples = images.map(img => {
        const data = img.data || "";
        return `${img.angle}:${crypto.createHash("sha256").update(data).digest("hex")}`;
    }).join("|");
    const stateSuffix = skinState ? `:${skinState}` : "";
    const promptHash = crypto.createHash("sha256").update(systemPrompt).digest("hex").slice(0, 16);
    const modelSuffix = `:${provider}:${model}:${promptHash}:${VISION_PROMPT_VERSION}`;
    return `face:${crypto.createHash("sha256").update(`${owner}|${samples}${stateSuffix}${modelSuffix}`).digest("hex")}`;
}

const FACE_CACHE_PREFIX = "advisor:face-cache:v1:";

async function getCachedResult(key: string): Promise<Record<string, unknown> | null> {
    const entry = faceAnalysisCache.get(key);
    if (entry) {
        if (Date.now() - entry.at <= FACE_CACHE_TTL_MS) return entry.result;
        faceAnalysisCache.delete(key);
    }

    // 多实例共享缓存（Redis 未配置时 shared-cache 自动回落内存）
    const shared = await getSharedJson<{ result: Record<string, unknown>; at: number; sessionId: string }>(
        `${FACE_CACHE_PREFIX}${key}`
    );
    if (!shared?.result || Date.now() - shared.at > FACE_CACHE_TTL_MS) return null;

    // 回填本地 L1
    if (faceAnalysisCache.size >= FACE_CACHE_MAX_SIZE) {
        const oldest = faceAnalysisCache.keys().next().value;
        if (oldest !== undefined) faceAnalysisCache.delete(oldest);
    }
    faceAnalysisCache.set(key, shared);
    return shared.result;
}

async function setCachedResult(key: string, sessionId: string, result: Record<string, unknown>): Promise<void> {
    const entry = { result, at: Date.now(), sessionId };
    // Map 无界增长防护：达到上限时删除最旧条目（Map 按插入序迭代，第一个键即最旧）
    if (faceAnalysisCache.size >= FACE_CACHE_MAX_SIZE) {
        const oldest = faceAnalysisCache.keys().next().value;
        if (oldest !== undefined) faceAnalysisCache.delete(oldest);
    }
    faceAnalysisCache.set(key, entry);
    await setSharedJson(`${FACE_CACHE_PREFIX}${key}`, entry, Math.floor(FACE_CACHE_TTL_MS / 1000));
}

export async function POST(request: NextRequest) {
    // 创建 AbortController 用于服务端超时和客户端断开取消 AI 请求
    // 视觉内部超时 65s + 队列 10s = 75s，路由 82s 留出清理与响应余量，
    // 须明显早于客户端 97s 超时与 Cloudflare 100s 上限，避免客户端先断开导致服务端误判取消。
    const abortController = new AbortController();
    let serverTimedOut = false;
    const serverTimeout = setTimeout(() => {
        serverTimedOut = true;
        abortController.abort();
    }, 82 * 1000);

    const onClientAbort = () => {
        clearTimeout(serverTimeout);
        abortController.abort();
    };
    request.signal.addEventListener('abort', onClientAbort);

    // 在 try 外部声明，供 catch/finally 回滚额度时使用
    let body: Record<string, unknown> | undefined;
    let faceSessionId: string | undefined;
    // 预占是否已成功：外层 catch 仅在预占后才回滚，避免预占前异常触发误回滚
    let reserved = false;
    // 预占归属用户：回滚不依赖会话仍然有效，避免留下孤儿 TestRecord
    let reservationUserId: string | undefined;
    // 本次预占租约：回滚时只删除自己持有的租约，避免误删后续请求续租的记录
    let reservationLeaseToken: string | undefined;

    try {
        // 0. 检查 AI 开关
        if (!(await isAIEnabled("vision"))) {
            return apiError(ErrorCode.SERVICE_UNAVAILABLE, "AI 助手当前已暂停服务", 503);
        }

        // 0. 熔断器检查
        // provider 走 getAISettings 的 sanitize（直读 env 会绕过白名单并与 visionModel 错位）；
        // isBlocked 为纯查询，不消耗半开探测名额（名额由 ai-vision.ts 内部调用点管理）
        const aiSettings = await getAISettings();
        const visionServiceKey = `vision-${aiSettings.visionProvider}`;
        if (circuitBreaker.isBlocked(visionServiceKey)) {
            const response = apiError("CIRCUIT_OPEN", "AI 视觉服务暂时不可用（熔断保护），请稍后重试", 503);
            response.headers.set("Retry-After", "60");
            return response;
        }

        // 1. 速率限制
        const ip = getClientIP(request);
        const limit = await rateLimit(`face-analyze-${ip}`, "face-analyze");

        const rateLimitHeaders = {
            "X-RateLimit-Limit": String(limit.limit),
            "X-RateLimit-Remaining": String(limit.remaining),
            "X-RateLimit-Reset": String(limit.reset)
        };

        if (!limit.success) {
            const response = apiError(ErrorCode.RATE_LIMITED, "请求过于频繁，请稍后再试", 429);
            Object.entries(rateLimitHeaders).forEach(([k, v]) => response.headers.set(k, v));
            return response;
        }

        // 2. 流式读取并验证：硬限制 10MB，Content-Length 可被 chunked 编码绕过
        const bodyRead = await readJsonWithLimit<Record<string, unknown>>(request, 10 * 1024 * 1024);
        if (!bodyRead.ok) {
            if (bodyRead.reason === "too_large") {
                return NextResponse.json(
                    { error: "图片过大，请压缩后上传" },
                    { status: 413 }
                );
            }
            return apiError(ErrorCode.VALIDATION_ERROR, "无效的请求体，请检查 JSON 格式", 400);
        }
        body = bodyRead.data;
        const result = FaceAnalyzeRequestSchema.safeParse(body);

        if (!result.success) {
            return apiError(ErrorCode.VALIDATION_ERROR, "无效的请求数据", 400, result.error.flatten());
        }
        // 问卷年龄段（旧客户端可能不传，缺省时仅做 10-80 全局钳制）
        const ageRange = typeof result.data.ageRange === "string" ? result.data.ageRange : undefined;

        // 图片数量硬上限：4 个角度（正脸/左侧/右侧/下巴）。
        // 2026-10 起 H5/小程序均为四角度拍摄、只发正脸 1 张；此处保留 4 作为旧客户端兼容上限。
        // 新客户端可带 imageUsage=front_only，服务端强制只接受正脸单图。
        const MAX_FACE_IMAGES = 4;
        const imageCount = (() => {
            const images = result.data.images;
            if (Array.isArray(images)) return images.length;
            if (images && typeof images === "object") {
                const obj = images as { front?: string; left?: string; right?: string; chin?: string };
                return [obj.front, obj.left, obj.right, obj.chin].filter(Boolean).length;
            }
            return result.data.image ? 1 : 0;
        })();
        if (imageCount > MAX_FACE_IMAGES) {
            aiLogger.warn(`[Security] Face analysis attack detected: ${imageCount} images from IP ${hashIP(ip)}`, {
                imageCount,
                ip: hashIP(ip),
                sessionId: result.data.sessionId,
            });
            return apiError(ErrorCode.VALIDATION_ERROR, "请求异常，请重新操作", 400);
        }
        if (result.data.imageUsage === "front_only") {
            const images = result.data.images;
            const hasNonFront = Array.isArray(images)
                ? images.length !== 1 || images[0]?.angle !== "front"
                : images && typeof images === "object"
                    ? !!(images as { left?: string; right?: string; chin?: string }).left
                        || !!(images as { right?: string }).right
                        || !!(images as { chin?: string }).chin
                        || !(images as { front?: string }).front
                    : false;
            if (hasNonFront) {
                aiLogger.warn("[Security] front_only face analysis received non-front image", {
                    sessionId: result.data.sessionId,
                    imageCount,
                });
                return apiError(ErrorCode.VALIDATION_ERROR, "本次分析仅支持正脸照片", 400);
            }
        }

        // 1.5 每日用量上限预占（复用业务 sessionId，避免与 analyze 重复扣费）
        faceSessionId = result.data.sessionId || crypto.randomUUID();
        const authUser = await getSessionUser(request);
        if (!authUser) {
            if (await isSubsiteAccountDisabled(request)) return accountDisabledResponse();
            return NextResponse.json(
                { success: false, error: { code: ErrorCode.UNAUTHORIZED, message: "请先登录后再进行面部分析" }, requireLogin: true },
                { status: 401 }
            );
        }
        if (process.env.CONSENT_ENFORCEMENT_ENABLED !== "false" && !(await hasConsent(authUser.id))) {
            return apiError("CONSENT_REQUIRED", "请先阅读并同意本次测肤所需的人脸、健康问卷与第三方 AI 处理授权", 403);
        }
        const ipHash = hashIP(ip);

        // 清理僵尸会话：库中 ip 存的是 hashIP 哈希值，必须用哈希后查询才能命中。
        // 阈值 110s 略大于单次路由最大耗时（82s 自超时 + 清理），进程被平台杀掉后
        // 用户重试可在约 2 分钟内自动恢复，而不是被 5 分钟旧阈值长期卡在 analyzing。
        const staleClaimBefore = new Date(Date.now() - 110 * 1000);
        await prisma.advisorSession.updateMany({
            where: { ip: ipHash, analysisStartedAt: { lt: staleClaimBefore }, completedAt: null },
            data: { analysisStartedAt: null },
        });

        // 确保会话占位行存在：面部分析结果需要按 sessionId 持久化，
        // 后续 /analyze 只信服务端结果，不再信任客户端回传的 faceAnalysis。
        await prisma.advisorSession.upsert({
            where: { sessionId: faceSessionId },
            update: {},
            create: {
                sessionId: faceSessionId,
                userId: authUser.id,
                ip: ipHash,
                faceScanUsed: false,
            },
        });

        // 该会话若残留过期的文本分析占位（例如上一步被进程中断），先清理，
        // 否则后续 claim 条件 analysisStartedAt: null 永远不满足，重试会一直收到 202。
        await prisma.advisorSession.updateMany({
            where: { sessionId: faceSessionId, analysisStartedAt: { lt: staleClaimBefore } },
            data: { analysisStartedAt: null },
        });

        const existingSession = await prisma.advisorSession.findUnique({
            where: { sessionId: faceSessionId },
            select: { userId: true, ip: true, completedAt: true, analysisStartedAt: true, analysisResult: true, archivedAt: true },
        });
        if (!existingSession) {
            return apiError(ErrorCode.INTERNAL_ERROR, "会话创建失败，请重试", 500);
        }
        if (existingSession.archivedAt) {
            return apiError(ErrorCode.NOT_FOUND, "报告会话不存在或无权访问", 404);
        }
        if (existingSession.userId && existingSession.userId !== authUser.id) {
            // 不暴露会话存在性
            return apiError(ErrorCode.NOT_FOUND, "报告会话不存在或无权访问", 404);
        }
        const existingFace = (existingSession.analysisResult as Record<string, unknown> | null)?.faceAnalysis as
            | Record<string, unknown>
            | undefined;
        if (existingFace) {
            const owned = existingSession.userId === authUser.id
                || (!existingSession.userId && existingSession.ip === ipHash);
            if (!owned) {
                return apiError(ErrorCode.NOT_FOUND, "报告会话不存在或无权访问", 404);
            }
            // 服务端已有结果：重复请求 / 免费重试直接复用，不扣次、不调 AI
            // 兼容修复前落库的旧结果：返回前按本次年龄段再做一次肌龄钳制
            clampSkinAgeInAnalysis(existingFace, ageRange);
            return NextResponse.json(existingFace, {
                headers: { ...rateLimitHeaders, "X-Cache": "SESSION" },
            });
        }
        if (existingSession.completedAt) {
            return apiError("ANALYSIS_COMPLETED", "该会话已完成分析，请开始新的测试", 409);
        }
        // 文本分析已在进行：不要同时启动视觉，避免报告用的 face 结果与文本结果错位
        if (existingSession.analysisStartedAt && existingSession.analysisStartedAt > staleClaimBefore) {
            return NextResponse.json(
                { status: "analyzing", phase: "face_analyzing", sessionId: faceSessionId, message: "分析正在进行中，请稍候" },
                { status: 202, headers: rateLimitHeaders }
            );
        }

        // 条件 claim：同一 session 同一时刻只允许一个 face-analyze 调用视觉 AI。
        // 之前只要 reserveUsage 返回 alreadyReserved 就继续调用，导致同一 session 重复计费。
        const claimed = await prisma.advisorSession.updateMany({
            where: {
                sessionId: faceSessionId,
                faceScanCompletedAt: null,
                // 文本分析已开始/进行中时不允许再启动视觉
                analysisStartedAt: null,
                AND: [
                    // 未归属游客会话只能由同一 IP 哈希认领，避免知道 sessionId 即可抢占
                    { OR: [{ userId: authUser.id }, { userId: null, ip: ipHash }] },
                    { OR: [{ faceScanStartedAt: null }, { faceScanStartedAt: { lt: staleClaimBefore } }] },
                ],
            },
            data: {
                faceScanStartedAt: new Date(),
                faceScanUsed: true,
                userId: authUser.id,
                ip: ipHash,
            },
        });
        if (claimed.count === 0) {
            const after = await prisma.advisorSession.findUnique({
                where: { sessionId: faceSessionId },
                select: { analysisResult: true, userId: true },
            });
            const afterFace = (after?.analysisResult as Record<string, unknown> | null)?.faceAnalysis as
                | Record<string, unknown>
                | undefined;
            if (afterFace && after?.userId === authUser.id) {
                clampSkinAgeInAnalysis(afterFace, ageRange);
                return NextResponse.json(afterFace, {
                    headers: { ...rateLimitHeaders, "X-Cache": "SESSION" },
                });
            }
            return NextResponse.json(
                { status: "analyzing", phase: "face_analyzing", sessionId: faceSessionId, message: "面部分析正在进行中，请稍候" },
                { status: 202, headers: rateLimitHeaders }
            );
        }

        const usageReserve = await reserveUsage(request, faceSessionId);
        if (!usageReserve.success) {
            // claim 后预占失败：释放租约，让用户可以重新发起
            await prisma.advisorSession.updateMany({
                where: { sessionId: faceSessionId, faceScanCompletedAt: null },
                data: { faceScanStartedAt: null },
            }).catch(() => undefined);
            if (usageReserve.accountDisabled) {
                return accountDisabledResponse();
            }
            // 游客测肤需登录：返回 401（非 429），前端据此引导登录
            if (usageReserve.requireLogin) {
                return NextResponse.json(
                    { success: false, error: { code: ErrorCode.UNAUTHORIZED, message: usageReserve.error }, requireLogin: true },
                    { status: 401 }
                );
            }
            if (usageReserve.forbidden) {
                return apiError(ErrorCode.NOT_FOUND, usageReserve.error || "报告会话不存在或无权访问", 404);
            }
            const response = apiError(ErrorCode.RATE_LIMITED, usageReserve.error || "今日测试次数已用完，请明天再试", 429);
            Object.entries(rateLimitHeaders).forEach(([k, v]) => response.headers.set(k, v));
            return response;
        }
        // 预占成功标记：仅在此之后的异常路径才需要回滚，
        // 避免预占前的异常（如僵尸清理失败）触发无意义的 rollback。
        // alreadyReserved（刷新重试同 sessionId，幂等命中既有预占）时不得回滚：
        // 该 TestRecord 由首次请求创建，此处回滚会误删他人预占导致漏扣一次。
        reserved = !usageReserve.alreadyReserved;
        reservationUserId = usageReserve.userId ?? authUser.id;
        reservationLeaseToken = usageReserve.leaseToken;

        // Dynamic imports for file handling
        const fs = await import('fs/promises');
        const path = await import('path');
        let sharp: typeof import('sharp').default | undefined;
        try {
            const sharpModule = await import('sharp');
            sharp = sharpModule.default;
        } catch {
            aiLogger.warn("Sharp module not found, compression disabled");
        }

        // 安全解析本地上传路径：仅允许 public/uploads 目录内的文件，防止路径遍历
        // 注意：本地上传的 publicUrl 以 /uploads/ 开头，需去掉该前缀再定位到实际文件
        const resolveLocalUploadPath = (imgData: string): string | null => {
            try {
                // 只允许当前用户服务端签发的 guest/ 上传对象，不能读取他人照片或 products/avatars
                if (!isOwnedGuestUploadPath(imgData, authUser.id)) {
                    aiLogger.warn(`Blocked non-owned local upload path: ${imgData}`);
                    return null;
                }
                let relativePath = imgData.startsWith('/') ? imgData.slice(1) : imgData;
                // 统一去掉 /uploads/ 前缀，避免重复 public/uploads/uploads/... 路径
                if (relativePath.startsWith('uploads/')) {
                    relativePath = relativePath.slice('uploads/'.length);
                }
                const uploadRoot = path.resolve(process.cwd(), 'public', 'uploads');
                const filePath = path.resolve(uploadRoot, relativePath);
                const rel = path.relative(uploadRoot, filePath);
                if (rel.startsWith('..') || rel === '' || path.isAbsolute(rel)) {
                    aiLogger.warn(`Blocked out-of-bounds file access: ${imgData}`);
                    return null;
                }
                return filePath;
            } catch (e) {
                aiLogger.warn(`Failed to resolve local upload path: ${imgData}`, { error: (e as Error).message });
                return null;
            }
        };

        // Helper to resolve and optionally compress image data
        const resolveImageData = async (imgData: string, compress: boolean = false) => {
            if (!imgData) return null;
            if (imgData.startsWith('http')) {
                if (!isAllowedRemoteUploadUrl(imgData)) {
                    aiLogger.warn(`Blocked non-managed remote image URL: ${imgData}`);
                    return null;
                }
                if (!isOwnedGuestUploadPath(imgData, authUser.id)) {
                    aiLogger.warn(`Blocked non-owned remote image URL: ${imgData}`);
                    return null;
                }
                // 远程对象先探测大小，避免把 10MB 原图直接交给 provider（成本/延迟攻击面）
                try {
                    const head = await fetch(imgData, { method: "HEAD", signal: AbortSignal.timeout(3000) });
                    const contentLength = Number(head.headers.get("content-length") || 0);
                    if (!head.ok || (contentLength > 0 && contentLength > 2 * 1024 * 1024)) {
                        aiLogger.warn(`Blocked oversized remote image: ${contentLength}`);
                        return null;
                    }
                } catch {
                    aiLogger.warn(`Blocked unverifiable remote image URL: ${imgData}`);
                    return null;
                }
                return imgData;
            }

            // Handle Local Files
            let buffer: Buffer | null = null;
            let mimeType = 'image/jpeg';

            if ((imgData.startsWith('/') || imgData.startsWith('\\')) && !imgData.startsWith('data:')) {
                try {
                    const filePath = resolveLocalUploadPath(imgData);
                    if (!filePath) return null;

                    buffer = await fs.readFile(filePath);
                    const ext = path.extname(filePath).toLowerCase();
                    mimeType = ext === '.png' ? 'image/png' : 'image/jpeg';
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                } catch (e: any) {
                    aiLogger.warn(`Failed to resolve local image path: ${imgData}`, { error: e.message });
                    return null;
                }
            } else if (imgData.startsWith('data:')) {
                if (compress) {
                    try {
                        const base64Data = imgData.split(',')[1];
                        mimeType = imgData.split(';')[0].split(':')[1] || 'image/jpeg';
                        buffer = Buffer.from(base64Data, 'base64');
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    } catch (e: any) {
                        aiLogger.warn("Failed to decode base64 image for compression", { error: e.message });
                        return imgData; // fallback
                    }
                } else {
                    return imgData; // Return base64 as is if not compressing
                }
            } else {
                return imgData; // Return as is
            }

            // Compression：已经足够小的图片不再重编码（客户端已压过一次，重复压缩只会糊掉纹理）。
            // 大图才压缩，并用 limitInputPixels 防止解压炸弹。
            if (compress && buffer && sharp && buffer.length > 350 * 1024) {
                try {
                    aiLogger.info(`Compressing image...`);
                    buffer = await sharp(buffer, { limitInputPixels: 40_000_000 })
                        .resize({ width: 1024, fit: 'inside', withoutEnlargement: true })
                        .jpeg({ quality: 78 })
                        .toBuffer();
                    mimeType = 'image/jpeg';
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                } catch (e: any) {
                    aiLogger.error("Image compression failed", e);
                }
            }

            if (buffer) {
                return `data:${mimeType};base64,${buffer.toString('base64')}`;
            }
            return imgData;
        };

        // Encapsulate Image Loading Logic
        const loadImages = async (compress: boolean) => {
            const loadedCoordinates: VisionImage[] = [];
            const { images, image } = result.data;

            if (Array.isArray(images)) {
                for (const img of images) {
                    if (img.data) {
                        const data = await resolveImageData(img.data, compress);
                        if (data) loadedCoordinates.push({ angle: img.angle || "front", data });
                    }
                }
            } else if (images && !Array.isArray(images)) {
                const imgs = images as { front?: string; left?: string; right?: string; chin?: string };
                if (imgs.front) {
                    const data = await resolveImageData(imgs.front, compress);
                    if (data) loadedCoordinates.push({ angle: "正脸", data });
                }
                if (imgs.left) {
                    const data = await resolveImageData(imgs.left, compress);
                    if (data) loadedCoordinates.push({ angle: "左侧脸", data });
                }
                if (imgs.right) {
                    const data = await resolveImageData(imgs.right, compress);
                    if (data) loadedCoordinates.push({ angle: "右侧脸", data });
                }
                if (imgs.chin) {
                    const data = await resolveImageData(imgs.chin, compress);
                    if (data) loadedCoordinates.push({ angle: "下巴/颈部", data });
                }
            } else if (image) {
                const data = await resolveImageData(image, compress);
                if (data) loadedCoordinates.push({ angle: "正脸", data });
            }
            return loadedCoordinates;
        };

        // 把面部分析结果持久化到会话，供 /analyze 使用。
        // 客户端回传的 faceAnalysis 不再作为可信来源；重复请求/免费重试直接复用这里的结果。
        const persistFaceResult = async (faceResult: Record<string, unknown>) => {
            const sid = faceSessionId;
            if (!sid) throw new Error("missing faceSessionId");
            try {
                await withDbRetry(async () => {
                    const row = await prisma.advisorSession.findUnique({
                        where: { sessionId: sid },
                        select: { analysisResult: true },
                    });
                    const existing = (row?.analysisResult as Record<string, unknown> | null) ?? {};
                    await prisma.advisorSession.update({
                        where: { sessionId: sid },
                        data: {
                            analysisResult: { ...existing, faceAnalysis: faceResult } as unknown as Prisma.InputJsonValue,
                            faceScanStartedAt: null,
                            faceScanCompletedAt: new Date(),
                            faceScanUsed: true,
                            userId: authUser.id,
                            ip: ipHash,
                        },
                    });
                });
            } catch (err) {
                // 持久化失败时释放租约，允许客户端用同 session 重试；
                // 视觉调用已发生，不能回滚额度（保留预占，避免免费重试漏洞）。
                await prisma.advisorSession.updateMany({
                    where: { sessionId: sid, faceScanCompletedAt: null },
                    data: { faceScanStartedAt: null },
                }).catch(() => undefined);
                throw err;
            }
        };

        // 失败/早退时释放 faceScanStartedAt 租约，否则同一会话 5 分钟内重试只会拿到 202。
        const releaseFaceClaim = async () => {
            if (!faceSessionId) return;
            await prisma.advisorSession.updateMany({
                where: { sessionId: faceSessionId, faceScanCompletedAt: null },
                data: { faceScanStartedAt: null },
            }).catch(() => undefined);
        };

        // Initial Load (Compressed Quality to prevent Payload Too Large & reduce latency)
        let validImages = await loadImages(true);

        // 收集原始请求中的上传对象路径（压缩后 data URL 会丢失本地路径，必须从请求体提取）
        const rawImageValues: string[] = [];
        const requestImages = result.data.images;
        if (Array.isArray(requestImages)) {
            requestImages.forEach((img) => {
                if (img?.data) rawImageValues.push(img.data);
            });
        } else if (requestImages && typeof requestImages === "object") {
            const imgs = requestImages as { front?: string; left?: string; right?: string; chin?: string };
            [imgs.front, imgs.left, imgs.right, imgs.chin].forEach((value) => {
                if (value) rawImageValues.push(value);
            });
        }
        if (result.data.image) rawImageValues.push(result.data.image);

        const uploadedFaceUrls = rawImageValues
            .filter((value) => typeof value === "string")
            .filter((value) => value.startsWith("http") || value.startsWith("/uploads/") || value.startsWith("uploads/"))
            .filter((value) => isOwnedGuestUploadPath(value, authUser.id));

        if (validImages.length === 0) {
            // 无有效图片属于预占后早退，需回滚额度并释放租约
            await releaseFaceClaim();
            if (reserved) await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
            return apiError(ErrorCode.VALIDATION_ERROR, "无有效图片数据", 400);
        }

        aiLogger.info(`Starting face analysis for IP ${hashIP(ip)} with ${validImages.length} images`);

        // 3. 准备提示词与 Provider（复用上方已 sanitize 的配置）
        const provider = aiSettings.visionProvider;
        let systemPrompt = VISION_ANALYSIS_SYSTEM_PROMPT;

        if (provider === "qwen") {
            systemPrompt = QWEN_VISION_PROMPT;
        }

        // --- Registered user deep analysis prompt injection ---
        const session = authUser;
        const isLoggedIn = !!session;

        if (isLoggedIn && REGISTERED_USER_DEEP_ANALYSIS_INSTRUCTION) {
            systemPrompt += `\n\n${REGISTERED_USER_DEEP_ANALYSIS_INSTRUCTION}`;
            aiLogger.info(`[FaceAnalyze] Deep analysis mode activated for user ${session?.id}`);
        }

        // 拍摄时肌肤状态条件化：带妆掩盖纹理/泛红/色斑、洗后短暂泛红、防晒影响油光等
        const skinState = typeof result.data.skinState === "string" ? result.data.skinState : undefined;
        const skinStateVisionNote = buildSkinStateVisionNote(skinState);
        if (skinStateVisionNote) {
            systemPrompt += `\n\n${skinStateVisionNote}`;
            aiLogger.info(`[FaceAnalyze] Skin state conditioning applied: ${skinState}`);
        }
        // 肌龄估算锚定用户年龄段，避免视觉模型脱离实际年龄给出 20 多岁的极端结果
        const ageRangeVisionNote = buildAgeRangeVisionNote(ageRange);
        if (ageRangeVisionNote) {
            systemPrompt += `\n\n${ageRangeVisionNote}`;
            aiLogger.info(`[FaceAnalyze] Age range conditioning applied: ${ageRange}`);
        }
        // --------------------------------------------------------

        let acquired = false;
        try {
            // 3.5 缓存检查：相同图片跳过 AI 调用（必须在队列获取之前，避免浪费槽位）
            const cacheKey = buildCacheKey(
                authUser.id,
                validImages,
                skinState,
                provider,
                aiSettings.visionModel,
                systemPrompt
            );
            const cachedResult = await getCachedResult(cacheKey);
            if (cachedResult) {
                aiLogger.info(`[FaceAnalyze] Cache hit, returning cached result`);
                clampSkinAgeInAnalysis(cachedResult, ageRange);
                // 缓存命中不写 provider="cache" 的合成 AI 日志（会污染成本/成功率口径、
                // 并占用用户 AI 调用次数）。persistFaceResult 会写 faceScanCompletedAt，
                // analyze 端以服务端已持久化的面部结果判断额度是否已产生。
                try {
                    await persistFaceResult(cachedResult);
                } catch (persistErr) {
                    aiLogger.error("[FaceAnalyze] Failed to persist cached face result", {
                        error: String(persistErr),
                        sessionId: faceSessionId,
                    });
                    return apiError("AI_UNAVAILABLE", "分析结果保存未成功，请重试", 503);
                }
                return NextResponse.json(cachedResult, {
                    headers: {
                        ...rateLimitHeaders,
                        "X-Cache": "HIT",
                        "X-Queue-Position": "0",
                        "X-Queue-Wait-Seconds": "0",
                    }
                });
            }

            // P3: 请求队列处理 - 申请令牌
            // 这是一个异步操作，如果队列已满会等待，直到超时
            aiLogger.debug(`[Queue] Requesting lock. Stats:`, visionQueue.getStats() as unknown as Record<string, unknown>);
            // 透传 userId 使队列的 maxConcurrentPerUser 生效
            // 队列等待最多 15s：视觉内部超时 70s，合计 85s，留出路由 90s 缓冲
            await visionQueue.acquire({ timeoutMs: 10_000, signal: abortController.signal, userId: session?.id });
            acquired = true;
            aiLogger.debug(`[Queue] Lock acquired.`);

            // 4. 调用 AI 分析 (包含重试机制)
            let analysisResult: Record<string, unknown>;
            try {
                analysisResult = await analyzeImages(
                    validImages,
                    systemPrompt,
                    VISION_ANALYSIS_USER_PROMPT,
                    provider as AIProvider,
                    abortController.signal,
                    session?.id,
                    faceSessionId
                ) as Record<string, unknown>;
            } catch (e: unknown) {
                const err = e as Error;
                if (
                    err.message?.includes("cancelled") ||
                    err.message?.includes("Queue acquire aborted") ||
                    err.name === 'AbortError'
                ) {
                    // 服务端 82s 预算耗尽可重试/退款；客户端在排队阶段断开时 AI 尚未调用，需回滚预占
                    if (serverTimedOut) {
                        throw new Error("[Timeout] Face analysis aborted by server timeout");
                    }
                    if (err.message?.includes("Queue acquire aborted")) {
                        throw new Error("Face analysis cancelled during queue wait");
                    }
                    throw new Error("Face analysis cancelled (client disconnect)");
                }
                // 图片验证拦截（非真人/翻拍/遮挡等），直接返回友好提示
                if (err.message?.includes("[Validation]")) {
                    const reason = err.message.replace("[Validation] ", "");
                    aiLogger.warn(`Face validation failed: ${reason}`);
                    await releaseFaceClaim();
                    if (reserved) await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
                    return apiError("VALIDATION_FAILED", "图片验证失败", 400, reason || "未检测到清晰人脸，请重新拍摄");
                }
                // Retry if payload error
                const isPayloadError = err.message?.includes('400') || err.message?.includes('413') || err.message?.includes('base64') || err.message?.includes('too large') || err.message?.includes('content length') || err.message?.includes('payload');
                if (isPayloadError) {
                    // 重试前本地验证：计算当前图片总大小，如果在合理范围内则不重试
                    const totalBase64KB = validImages.reduce((sum, img) => {
                        return sum + (img.data?.startsWith('data:') ? img.data.length / 1024 : 0);
                    }, 0);
                    const perImageAvgKB = totalBase64KB / Math.max(1, validImages.length);

                    // 如果单张图片平均已经 < 100KB base64，说明不是图片大小导致的问题
                    if (perImageAvgKB < 100) {
                        aiLogger.warn(`[FaceAnalyze] Payload error but images already small (avg ${perImageAvgKB.toFixed(0)}KB), not retrying`);
                        await releaseFaceClaim();
                        // 回滚预占（非用户原因）
                        if (reserved) await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
                        const response = apiError("AI_PAYLOAD_ERROR", "AI 视觉服务请求异常，请稍后重试", 503);
                        response.headers.set("Retry-After", "30");
                        return response;
                    }

                    aiLogger.warn(`[FaceAnalyze] Payload error (${err.message}), retrying with aggressive compression (current: ${totalBase64KB.toFixed(0)}KB total)`);
                    // 对现有图片做更强压缩（512px / quality 60），而不是重新加载
                    if (sharp) {
                        validImages = await Promise.all(validImages.map(async (img) => {
                            if (!img.data || img.data.startsWith('http')) return img;
                            try {
                                const base64Data = img.data.split(',')[1];
                                const buffer = Buffer.from(base64Data, 'base64');
                                const compressed = await sharp(buffer, { limitInputPixels: 40_000_000 })
                                    .resize({ width: 512, fit: 'inside', withoutEnlargement: true })
                                    .jpeg({ quality: 60 })
                                    .toBuffer();
                                return { ...img, data: `data:image/jpeg;base64,${compressed.toString('base64')}` };
                            } catch (compErr: unknown) {
                                aiLogger.warn("Aggressive compression failed", { error: compErr as Error });
                                return img;
                            }
                        }));
                    }

                    try {
                        analysisResult = await analyzeImages(
                            validImages,
                            systemPrompt,
                            VISION_ANALYSIS_USER_PROMPT,
                            provider as AIProvider,
                            abortController.signal,
                            session?.id,
                            faceSessionId
                        ) as Record<string, unknown>;
                        aiLogger.info(`[FaceAnalyze] Retry successful.`);
                    } catch (retryErr: unknown) {
                        const re = retryErr as Error;
                        if (re.message?.includes("[Validation]")) {
                            const reason = re.message.replace("[Validation] ", "");
                            aiLogger.warn(`Face validation failed on retry: ${reason}`);
                            await releaseFaceClaim();
                            if (reserved) await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
                            return apiError("VALIDATION_FAILED", "图片验证失败", 400, reason || "未检测到清晰人脸，请重新拍摄");
                        }
                        throw retryErr;
                    }
                } else {
                    throw err;
                }
            }

            // 5. 结果校验
            const validation = analysisResult.validation as Record<string, unknown> | undefined;
            if (validation && validation.isValid === false) {
                aiLogger.warn(`Face validation failed: ${validation.message}`);
                await releaseFaceClaim();
                // 图片验证失败属于非用户主动消耗额度场景，回滚预占
                if (reserved) await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
                return apiError("VALIDATION_FAILED", "图片验证失败", 400, validation.message || "未检测到清晰人脸，请重新拍摄");
            }

            // 代码层兜底：即使模型忽略提示词，也按用户年龄段钳制肌龄并同步 range
            clampSkinAgeInAnalysis(analysisResult, ageRange);
            analysisResult.promptVersion = VISION_PROMPT_VERSION;
            // 视觉 AI 已成功并计费：立即把预占标记为 consumed，后续任何失败路径都不得回滚额度
            if (faceSessionId && reservationUserId) {
                await markUsageConsumed(faceSessionId, reservationUserId, reservationLeaseToken);
            }
            // 缓存有效结果（不含 validation 字段的纯结果）
            // 本地 Map 已同步写入；Redis 写入不阻塞响应（多实例最终一致即可）
            void setCachedResult(cacheKey, faceSessionId || ip, analysisResult);

            // 先持久化到会话，再返回；/analyze 只读服务端结果。
            try {
                await persistFaceResult(analysisResult);
            } catch (persistErr) {
                aiLogger.error("[FaceAnalyze] Failed to persist face result", {
                    error: String(persistErr),
                    sessionId: faceSessionId,
                });
                return apiError("AI_UNAVAILABLE", "分析结果保存未成功，请重试", 503);
            }

            return NextResponse.json(analysisResult, {
                headers: {
                    ...rateLimitHeaders,
                    "X-Cache": "MISS",
                    "X-Queue-Position": String(visionQueue.getStats().queueLength),
                    "X-Queue-Wait-Seconds": String(visionQueue.getStats().estimatedWaitSeconds)
                }
            });

        } catch (aiError: unknown) {
            const err = aiError instanceof Error ? aiError : new Error(String(aiError));
            aiLogger.error("AI Analysis Failed", { error: err.message });
            // 视觉失败/取消：释放租约，允许同 session 重试（额度是否回滚由下方分支决定）
            await releaseFaceClaim();

            // 单用户日限（[AIUserLimit]）：用户侧限额，不是平台故障——
            // 429 + 直接展示原因，不能用"服务暂不可用"误导
            if (err.message?.includes("[AIUserLimit]")) {
                if (faceSessionId && reserved) {
                    await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
                }
                const msg = err.message.replace("[AIUserLimit]", "").trim() || "今日分析次数已达上限";
                return apiError("USER_DAILY_LIMIT", msg, 429);
            }

            // AI 视觉预算超限（Provider 返回配额耗尽），回滚预占
            const isBudgetExceeded = err.message?.includes("budget") || err.message?.includes("quota");
            if (isBudgetExceeded) {
                aiLogger.warn("AI vision budget exceeded, rejecting request", { error: err.message });
                if (faceSessionId && reserved) {
                    await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
                }
                const response = apiError("AI_BUDGET_EXCEEDED", "服务暂不可用，请稍后重试", 503);
                response.headers.set("Retry-After", "3600");
                return response;
            }

            // 内部视觉超时（ai-vision.ts 包装为 [Timeout]）：provider 侧失败而非客户端取消，
            // 回滚预占并返回可重试 503（与下方通用失败分支一致）
            if (err.message?.includes("[Timeout]")) {
                if (reserved) await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
                const response = apiError("AI_UNAVAILABLE", "AI 分析服务暂时不可用，请稍后重试", 503);
                response.headers.set("Retry-After", "60");
                return response;
            }

            // 排队阶段被客户端取消：AI 尚未调用，零消耗，回滚预占
            if (err.message?.includes("during queue wait")) {
                if (reserved) await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
                return apiError(ErrorCode.INTERNAL_ERROR, "分析请求已取消", 499);
            }

            // 客户端取消（AI 调用进行中）：Provider 可能已处理并计费，不回滚
            const isClientCancel = err.message?.includes("cancelled") || err.message?.includes("client timeout");
            if (isClientCancel) {
                return apiError(ErrorCode.INTERNAL_ERROR, "分析请求已取消", 499);
            }

            // 队列超时特有错误（AI 未被调用，零消耗）；ai-queue 实际报错文案为 "Queue acquire timed out after Xms"
            if (
                err.message?.includes("Queue timeout") ||
                err.message?.includes("Queue acquire timed out") ||
                err.message?.includes("Server busy")
            ) {
                if (reserved) await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
                const response = apiError("SERVER_BUSY", "服务器繁忙，请稍后再试", 503);
                response.headers.set("Retry-After", "30");
                return response;
            }

            // AI 服务不可用（API 错误，Provider 未成功处理），回滚预占
            aiLogger.warn("AI service unavailable, rolling back usage");
            if (reserved) await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
            const response = apiError("AI_UNAVAILABLE", "AI 分析服务暂时不可用，请稍后重试", 503);
            response.headers.set("Retry-After", "60");
            return response;
        } finally {
            // P3: 释放令牌
            if (acquired) {
                visionQueue.release();
                aiLogger.debug(`[Queue] Lock released. Stats:`, visionQueue.getStats() as unknown as Record<string, unknown>);
            }

            // 清理上传的照片（内联实现，避免单独模块中的 fs 静态导入触发 NFT tracer 警告）
            if (uploadedFaceUrls.length > 0) {
                const deletionResults = await Promise.allSettled(
                    uploadedFaceUrls.map(async (photoUrl) => {
                        if (!photoUrl || photoUrl.startsWith("data:")) return;
                        // 只允许删除服务端签发的上传对象（guest/<hash>/<date>/<uuid>.<ext>），
                        // 防止把用户传入的任意 URL 当删除指令（历史漏洞：可删产品图/他人照片）
                        if (!isOwnedGuestUploadPath(photoUrl, authUser.id)) {
                            aiLogger.warn(`Cleanup skipped non-owned upload path: ${photoUrl}`);
                            return;
                        }
                        if (photoUrl.startsWith("/uploads/") || photoUrl.startsWith("uploads/")) {
                            const filePath = resolveLocalUploadPath(photoUrl);
                            if (!filePath) return;
                            const realFilePath = await fs.realpath(filePath).catch(() => filePath);
                            const realUploadRoot = await fs.realpath(path.resolve(process.cwd(), "public", "uploads")).catch(() => path.resolve(process.cwd(), "public", "uploads"));
                            const rel = path.relative(realUploadRoot, realFilePath);
                            if (rel.startsWith("..") || rel === "" || path.isAbsolute(rel)) {
                                aiLogger.warn(`Cleanup blocked out-of-bounds path: ${photoUrl}`);
                                return;
                            }
                            await fs.unlink(realFilePath);
                        } else if (photoUrl.startsWith("http")) {
                            let deletedLocal = false;
                            try {
                                const url = new URL(photoUrl);
                                const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_BASE_URL;
                                const siteOrigin = siteUrl ? new URL(siteUrl).origin : "";
                                if (siteOrigin && url.origin === siteOrigin && url.pathname.startsWith("/uploads/guest/")) {
                                    const filePath = resolveLocalUploadPath(url.pathname);
                                    if (filePath) {
                                        await fs.unlink(filePath);
                                        deletedLocal = true;
                                    }
                                }
                            } catch {
                                // fall through to OSS cleanup
                            }
                            if (!deletedLocal) {
                                const { deleteOSSFiles } = await import("@/lib/ali-oss");
                                await deleteOSSFiles([photoUrl]);
                            }
                        }
                    })
                );
                deletionResults.forEach((r, i) => {
                    if (r.status === "rejected") {
                        aiLogger.warn(`Failed to delete uploaded face image: ${uploadedFaceUrls[i]}`, { error: String(r.reason) });
                    }
                });
            }
        }

    } catch (error: unknown) {
        const err = error instanceof Error ? error : new Error(String(error));
        if (faceSessionId) {
            await prisma.advisorSession.updateMany({
                where: { sessionId: faceSessionId, faceScanCompletedAt: null },
                data: { faceScanStartedAt: null },
            }).catch(() => undefined);
        }
        if (err.message?.includes("cancelled") || (err as { name?: string }).name === 'AbortError') {
            return apiError(ErrorCode.INTERNAL_ERROR, "分析请求已取消，请重试", 499);
        }
        // 服务器内部错误，非用户原因，回滚预占（仅限预占成功后的异常）
        if (faceSessionId && reserved) {
            await rollbackUsage(request, faceSessionId, reservationUserId, reservationLeaseToken);
        }
        // 使用脱敏 logger，避免 error 对象泄露请求上下文
        aiLogger.error("Critical error in face analysis", {
            errorMessage: err.message,
            errorName: err.name,
            sessionId: faceSessionId,
        });
        return apiError(ErrorCode.INTERNAL_ERROR, "服务器内部错误", 500);
    } finally {
        // 顶层清理：确保所有路径（成功/失败/异常）都释放定时器和事件监听器
        clearTimeout(serverTimeout);
        request.signal.removeEventListener('abort', onClientAbort);
    }
}
