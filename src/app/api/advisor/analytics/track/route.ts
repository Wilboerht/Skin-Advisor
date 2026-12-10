/**
 * AI 顾问行为追踪 API
 * POST /api/advisor/analytics/track
 * 
 * 记录用户在顾问流程中的各种行为事件
 */

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { z } from "zod";
import { getSessionUser } from "@/lib/sso-auth";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { hashIP } from "@/lib/privacy";
import { logger } from "@/lib/logger";
import { SessionIdSchema } from "@/lib/schemas";

/** interactions 追加上限：达到后丢弃新事件，防止单行 JSON 无限膨胀 */
const INTERACTIONS_MAX_ENTRIES = 500;
/** 单个事件 data 序列化后的字节上限，防止超大 JSON 污染单行记录 */
const MAX_EVENT_DATA_BYTES = 4000;
/** 请求体上限（content-length 预检，避免先解析超大 body） */
const MAX_REQUEST_BYTES = 16 * 1024;

/**
 * 原子追加一条 interaction 到 AdvisorSession.interactions。
 *
 * 原实现"findUnique 读出数组 → push → 整列 upsert"在并发事件下会互相覆盖丢数据；
 * 改为数据库侧 jsonb `||` 原子追加。会话不存在时补建（与旧行为一致，createMany 幂等）。
 */
async function appendInteraction(
    sessionId: string,
    entry: Record<string, unknown>,
    owner: { userId: string; ip: string }
): Promise<void> {
    const payload = JSON.stringify([entry]);
    const affected = await prisma.$executeRaw`
        UPDATE "AdvisorSession"
        SET "interactions" = COALESCE("interactions", '[]'::jsonb) || ${payload}::jsonb
        WHERE "sessionId" = ${sessionId}
          AND ("userId" IS NULL OR "userId" = ${owner.userId})
          AND jsonb_array_length(COALESCE("interactions", '[]'::jsonb)) < ${INTERACTIONS_MAX_ENTRIES}
    `;
    if (affected === 0) {
        // 会话不存在（事件先于 session_start 到达）或已达长度上限：补建/丢弃。
        // 补建时必须写入 userId/ip，否则该行永远无法被 session_start 绑定，
        // 会形成“无主会话”并让后续 claim/限流归属失效。
        const created = await prisma.advisorSession.createMany({
            data: [{
                sessionId,
                userId: owner.userId,
                ip: owner.ip,
                interactions: [entry] as unknown as Prisma.InputJsonValue,
            }],
            skipDuplicates: true,
        });
        if (created.count === 0) {
            logger.warn("[analytics] interaction dropped (cap reached)", { sessionId });
        }
    }
}

// 事件类型定义
const EventSchema = z.object({
    sessionId: SessionIdSchema,
    event: z.enum([
        "session_start",           // 会话开始（进入欢迎页）
        "questionnaire_start",     // 开始答题
        "questionnaire_complete",  // 完成问卷
        "face_scan_start",         // 开始面部扫描
        "face_scan_complete",      // 完成面部扫描
        "face_scan_step",          // 面部扫描单步完成（漏斗分析）
        "analysis_start",          // 开始分析
        "analysis_complete",       // 分析完成
        "result_view",             // 查看结果
        "result_share",            // 分享结果
        "result_flip",             // 两页版式：封面/报告页切换（含首测 cohort 标记）
        "product_click",           // 点击产品
        // ReportV3 / 后链路事件（H5 + 小程序共用）
        "report_section_view",     // 报告区块曝光
        "issue_expand",            // 展开问题卡
        "dimension_expand",        // 展开维度判读
        "product_detail_open",     // 打开产品详情
        "purchase_click",          // 点击购买渠道
        "advisor_click",           // 点击咨询顾问
        "copy_summary",            // 复制报告摘要
        "certificate_download",    // 保存证书
        "retest_click",            // 点击复测
        "trend_view",              // 查看趋势
        "feedback_submit",         // 提交反馈
        "poster_save",             // 保存海报
        // 专属护肤顾问（小程序）
        "advisor_open",            // 打开顾问会话
        "advisor_message_sent",    // 发送顾问消息
        "advisor_ai_consent",      // 同意 AI 处理说明
        "advisor_legal_consent",   // 同意主站隐私政策/条款
        "advisor_handoff",         // 转接人工顾问
    ]),
    data: z.record(z.string(), z.unknown()).optional(), // 附加数据
    timestamp: z.string().max(64).optional(),
});

// 获取客户端信息
function getClientInfo(request: NextRequest) {
    const userAgent = request.headers.get("user-agent") || "";
    // 统一使用 getClientIP 获取原始 IP（限流和存储使用同一来源），再脱敏存储
    const rawIP = getClientIP(request);
    const referer = request.headers.get("referer") || "";

    // 哈希处理 IP 地址用于存储（不可逆，隐私合规）
    const ip = hashIP(rawIP);

    // 解析设备类型
    let deviceType = "desktop";
    if (/mobile/i.test(userAgent)) {
        deviceType = "mobile";
    } else if (/tablet|ipad/i.test(userAgent)) {
        deviceType = "tablet";
    }

    // 解析浏览器
    let browser = "unknown";
    if (/chrome/i.test(userAgent) && !/edge/i.test(userAgent)) {
        browser = "chrome";
    } else if (/safari/i.test(userAgent) && !/chrome/i.test(userAgent)) {
        browser = "safari";
    } else if (/firefox/i.test(userAgent)) {
        browser = "firefox";
    } else if (/edge/i.test(userAgent)) {
        browser = "edge";
    } else if (/msie|trident/i.test(userAgent)) {
        browser = "ie";
    }

    // 解析操作系统
    let os = "unknown";
    if (/windows/i.test(userAgent)) {
        os = "windows";
    } else if (/macintosh|mac os/i.test(userAgent)) {
        os = "macos";
    } else if (/linux/i.test(userAgent)) {
        os = "linux";
    } else if (/android/i.test(userAgent)) {
        os = "android";
    } else if (/iphone|ipad|ipod/i.test(userAgent)) {
        os = "ios";
    }

    return { userAgent, ip, referer, deviceType, browser, os };
}

export async function POST(request: NextRequest) {
    try {
        const ip = getClientIP(request);
        const limitResult = await rateLimit(`analytics-${ip}`, "default", { maxRequests: 60, windowMs: 60 * 1000 });
        if (!limitResult.success) {
            return NextResponse.json({ success: false, error: "Rate limit exceeded" }, { status: 429 });
        }

        const contentLength = Number(request.headers.get("content-length") || 0);
        if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
            return NextResponse.json({ success: false, error: "Payload too large" }, { status: 413 });
        }

        const body = await request.json().catch(() => null);
        const result = EventSchema.safeParse(body);

        if (!result.success) {
            return NextResponse.json(
                { success: false, error: { message: "参数错误", details: result.error.issues } },
                { status: 400 }
            );
        }

        const dataBytes = Buffer.byteLength(JSON.stringify(result.data.data ?? {}), "utf8");
        if (dataBytes > MAX_EVENT_DATA_BYTES) {
            return NextResponse.json({ success: false, error: "Event data too large" }, { status: 413 });
        }

        // 只有已登录用户才保存追踪数据到数据库
        const user = await getSessionUser(request);
        if (!user) {
            // 未登录用户直接返回成功，但不保存数据
            return NextResponse.json({ success: true });
        }

        const { sessionId, event, data } = result.data;
        const clientInfo = getClientInfo(request);
        const now = new Date();
        const append = (entry: Record<string, unknown>) =>
            appendInteraction(sessionId, entry, { userId: user.id, ip: clientInfo.ip });

        // 归属守卫：已归属他人的会话不允许写入任何事件，否则可污染/劫持他人数据。
        // session_start 例外（它负责"绑定归属"，在下面单独做条件校验）。
        if (event !== "session_start") {
            const owner = await prisma.advisorSession.findUnique({
                where: { sessionId },
                select: { userId: true, ip: true },
            });
            if (owner?.userId && owner.userId !== user.id) {
                return NextResponse.json({ success: true });
            }
            if (owner && !owner.userId && owner.ip && owner.ip !== clientInfo.ip) {
                return NextResponse.json({ success: true });
            }
        }

        // 根据事件类型更新会话记录
        switch (event) {
            case "session_start": {
                // 绑定归属前先确认会话未被他人占用（原实现无条件改写 userId，可被用来劫持他人会话）
                const existingOwner = await prisma.advisorSession.findUnique({
                    where: { sessionId },
                    select: { userId: true, ip: true },
                });
                if (existingOwner?.userId && existingOwner.userId !== user.id) {
                    return NextResponse.json({ success: true });
                }
                if (existingOwner && !existingOwner.userId && existingOwner.ip !== clientInfo.ip) {
                    return NextResponse.json({ success: true });
                }
                // 创建或更新会话，登录用户的 session 写入 userId
                await prisma.advisorSession.upsert({
                    where: { sessionId },
                    create: {
                        sessionId,
                        startedAt: now,
                        userId: user.id,
                        userAgent: clientInfo.userAgent,
                        ip: clientInfo.ip,
                        referrer: clientInfo.referer,
                        deviceType: clientInfo.deviceType,
                        browser: clientInfo.browser,
                        os: clientInfo.os,
                        utmSource: (data?.utm_source as string) || null,
                        utmMedium: (data?.utm_medium as string) || null,
                        utmCampaign: (data?.utm_campaign as string) || null,
                        refSource: (data?.ref_source as string) || null,
                    },
                    update: {
                        // 会话已存在时关联当前登录用户（session_start 仅对已登录用户触发，安全写入）
                        userId: user.id,
                    },
                });
                break;
            }

            case "questionnaire_start": {
                await prisma.advisorSession.upsert({
                    where: { sessionId },
                    create: {
                        sessionId,
                        userId: user.id,
                        questionnaireStartedAt: now,
                        userAgent: clientInfo.userAgent,
                        ip: clientInfo.ip,
                        referrer: clientInfo.referer,
                        deviceType: clientInfo.deviceType,
                        browser: clientInfo.browser,
                        os: clientInfo.os,
                    },
                    update: { questionnaireStartedAt: now, userId: user.id },
                });
                break;
            }

            case "questionnaire_complete": {
                await prisma.advisorSession.upsert({
                    where: { sessionId },
                    create: {
                        sessionId,
                        userId: user.id,
                        questionnaireCompletedAt: now,
                        userAgent: clientInfo.userAgent,
                        ip: clientInfo.ip,
                        referrer: clientInfo.referer,
                        deviceType: clientInfo.deviceType,
                        browser: clientInfo.browser,
                        os: clientInfo.os,
                    },
                    update: {
                        questionnaireCompletedAt: now,
                        userId: user.id,
                    },
                });
                break;
            }

            case "face_scan_start": {
                // 只记交互，不写 faceScanStartedAt：该字段由 face-analyze 的 AI claim 使用，
                // 埋点提前写入会让 claim 误判“已有面部分析在跑”。
                await append({ type: "face_scan_start", at: now.toISOString() });
                break;
            }

            case "face_scan_complete": {
                // 只记拍摄完成交互；AI 面部结果完成由 face-analyze 写 faceScanCompletedAt
                await append({ type: "face_scan_complete", at: now.toISOString() });
                break;
            }

            case "face_scan_step": {
                // 单步完成事件：追加到 interactions JSON 数组，用于漏斗分析（各角度完成率/卡点）
                const step = typeof data?.step === "string" ? data.step : null;
                if (!step) break;
                const mode = typeof data?.mode === "string" ? data.mode : "auto";
                await append({ type: "face_scan_step", step, mode, at: now.toISOString() });
                break;
            }

            case "analysis_start": {
                // 只记交互；analysisStartedAt 由 analyze 路由 claim 写入，避免抢先占用导致 claim 失败
                await append({ type: "analysis_start", at: now.toISOString() });
                break;
            }

            case "analysis_complete": {
                // analysisSource 由 analyze 路由按 hybrid/text 写入，埋点不再覆盖
                await prisma.advisorSession.upsert({
                    where: { sessionId },
                    create: {
                        sessionId,
                        userId: user.id,
                        analysisCompletedAt: now,
                        userAgent: clientInfo.userAgent,
                        ip: clientInfo.ip,
                        referrer: clientInfo.referer,
                        deviceType: clientInfo.deviceType,
                        browser: clientInfo.browser,
                        os: clientInfo.os,
                    },
                    update: {
                        analysisCompletedAt: now,
                        userId: user.id,
                    },
                });
                break;
            }

            case "result_view": {
                // 性别不一致提示（问卷性别 vs 扫脸高置信度判定）：复用 result_view 事件，
                // 额外记入 interactions 供统计；resultViewedAt 照常更新（该事件可能先于
                // 基础 result_view 到达——前端弹窗效果声明在前，先收到的是这一条）
                if (data?.genderMismatch === true) {
                    await append({
                        type: "result_view",
                        genderMismatch: true,
                        at: now.toISOString(),
                    });
                }
                // result_view 不应设置 completedAt：查看报告≠完成分析。
                // 只有真正完成分析流程才标记 completedAt（由 analyze API 设置）。
                await prisma.advisorSession.upsert({
                    where: { sessionId },
                    update: {
                        resultViewedAt: now,
                        userId: user.id,
                    },
                    create: {
                        sessionId,
                        userId: user.id,
                        startedAt: now,
                        resultViewedAt: now,
                        userAgent: clientInfo.userAgent,
                        ip: clientInfo.ip,
                        referrer: clientInfo.referer,
                        deviceType: clientInfo.deviceType,
                        browser: clientInfo.browser,
                        os: clientInfo.os,
                    },
                });
                break;
            }

            case "result_share": {
                // 归属校验：只允许 session 真正归属的用户触发分享加分
                // 若 sessionId 不属于当前登录用户，update 找不到记录会静默失败
                await prisma.advisorSession.updateMany({
                    where: { sessionId, userId: user.id },
                    data: {
                        resultShared: true,
                        shareMethod: (data?.method as string) || null,
                    },
                });
                break;
            }

            case "product_click": {
                const productId = typeof data?.productId === "string" ? data.productId : null;
                const productName = typeof data?.productName === "string" ? data.productName : null;
                if (productId) {
                    await append({
                        type: "product_click",
                        productId,
                        productName,
                        at: now.toISOString(),
                    });
                }
                break;
            }

            case "result_flip": {
                // 两页版式封面/报告页切换：追加到 interactions（与 face_scan_step 同源，
                // 供"封面→报告转化率 + 首测/派系变化 cohort"统计）
                const page = typeof data?.page === "string" ? data.page : null;
                if (!page) break;
                await append({
                    type: "result_flip",
                    page,
                    firstTest: data?.firstTest === true,
                    personaChanged: data?.personaChanged === true,
                    at: now.toISOString(),
                });
                break;
            }

            // ReportV3 后链路事件：统一追加到 interactions，data 嵌套保存，避免覆盖 type/at
            case "report_section_view":
            case "issue_expand":
            case "dimension_expand":
            case "product_detail_open":
            case "purchase_click":
            case "advisor_click":
            case "copy_summary":
            case "certificate_download":
            case "retest_click":
            case "trend_view":
            case "feedback_submit":
            case "poster_save":
            case "advisor_open":
            case "advisor_message_sent":
            case "advisor_ai_consent":
            case "advisor_legal_consent":
            case "advisor_handoff": {
                await append({
                    type: event,
                    data: data || {},
                    at: now.toISOString(),
                });
                break;
            }
        }

        return NextResponse.json({ success: true });

    } catch (error) {
        logger.error("Analytics track error:", error);
        // 返回错误状态码以便监控系统发现异常
        return NextResponse.json(
            { success: false, error: "Tracking failed" },
            { status: 500 }
        );
    }
}
