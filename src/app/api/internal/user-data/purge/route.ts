import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { guardInternalUserRequest } from "@/lib/internal-guard";
import { logger } from "@/lib/logger";
import { purgeUserData, type PurgeUserResult } from "@/lib/purge-user";

export const maxDuration = 30;

/**
 * 内部接口：用户数据删除（供主站账号注销流程调用，PIPL 删除权）
 *
 * POST /api/internal/user-data/purge?userId=<主站SSO sub>
 * → { ok, userId, purged: { testRecords, diaryEntries, advisorSessions,
 *      productFeedbacks, aiUsageLogs, localUser } }
 *
 * 鉴权：HMAC 签名（internal-guard 模式）；userId 取自 query，
 * 主站开 INTERNAL_API_SIGN_QUERY 后 query 已纳入签名，不可篡改。
 *
 * 数据处置口径（各表决策理由）：
 * - TestRecord（测试次数记录）：纯用量计数，物理删除。
 * - DiaryEntry（护肤日记）：用户手写内容，物理删除。
 * - ProductFeedback（产品反馈）：用户评价原文，物理删除。
 * - AdvisorSession（测肤会话）：含问卷答案/分析结果（个人肤质数据）、IP 哈希、
 *   地理位置，属个人数据且无法靠清字段彻底脱敏（analysisResult 整体即个人画像），
 *   物理删除；账号注销优先于"注册用户历史长期保留"的常规策略。
 *   运营统计（分数分布百分位）基于全量聚合，删除个别用户行不影响其可用性。
 * - AIUsageLog（AI 成本审计）：仅存 token 数/费用/sessionId，无直接 PII，
 *   匿名化（userId 置 null）保留成本审计能力；sessionId 在会话行删除后无法回联用户。
 * - User（本地用户行）：物理删除；RefreshToken/PushSubscription/ReminderSettings
 *   由 DB onDelete: Cascade 级联清除，phoneNumber/email 唯一索引随删除释放。
 *
 * 幂等：全部用 deleteMany/updateMany，重复调用对已清理用户返回 ok:true 且计数为 0；
 * 用户不存在同样返回 ok:true + 全 0 + localUser:false（避免主站重试风暴）。
 * 响应/日志仅含 opaque userId 与计数，不落 PII。
 */
function addPurgeResults(a: PurgeUserResult, b: PurgeUserResult): PurgeUserResult {
    return {
        testRecords: a.testRecords + b.testRecords,
        diaryEntries: a.diaryEntries + b.diaryEntries,
        advisorSessions: a.advisorSessions + b.advisorSessions,
        productFeedbacks: a.productFeedbacks + b.productFeedbacks,
        reportFeedbacks: a.reportFeedbacks + b.reportFeedbacks,
        reportQualityLogs: a.reportQualityLogs + b.reportQualityLogs,
        aiUsageLogs: a.aiUsageLogs + b.aiUsageLogs,
        localUser: a.localUser || b.localUser,
        deletedAvatarFiles: a.deletedAvatarFiles + b.deletedAvatarFiles,
        deletedFaceUploads: a.deletedFaceUploads + b.deletedFaceUploads,
    };
}

export async function POST(request: NextRequest) {
    // 先读原始文本再验签：HMAC 签名包含请求体哈希（与 diary 写入同口径）
    const rawBody = await request.text();
    const guard = await guardInternalUserRequest(request, {
        scope: "user-data-purge",
        maxRequests: 10,
        rawBody,
    });
    if (guard.error) return guard.error;
    const userId = guard.userId;
    // 兼容 SSO 前的本地历史账号：主站 userId 与 Skin User.id 不一致时，
    // 允许同时按受信任手机号定位并清理历史行。
    // 手机号优先从签名 body 读取（避免出现在 URL/代理日志）；保留旧 query 兼容回退。
    let bodyPhone = "";
    try {
        const parsedBody = JSON.parse(rawBody || "{}") as { phone?: unknown };
        if (typeof parsedBody?.phone === "string") bodyPhone = parsedBody.phone;
    } catch {
        bodyPhone = "";
    }
    const phone = (bodyPhone || request.nextUrl.searchParams.get("phone") || "").trim();
    if (phone.length > 32) {
        return NextResponse.json({ ok: false, error: "Invalid phone" }, { status: 400 });
    }

    try {
        const userIds = new Set<string>([userId]);
        if (phone) {
            const legacy = await prisma.user.findUnique({
                where: { phoneNumber: phone },
                select: { id: true },
            });
            if (legacy) userIds.add(legacy.id);
        }

        let purged: PurgeUserResult = {
            testRecords: 0,
            diaryEntries: 0,
            advisorSessions: 0,
            productFeedbacks: 0,
            reportFeedbacks: 0,
            reportQualityLogs: 0,
            aiUsageLogs: 0,
            localUser: false,
            deletedAvatarFiles: 0,
            deletedFaceUploads: 0,
        };
        for (const targetUserId of userIds) {
            purged = addPurgeResults(purged, await purgeUserData(targetUserId));
        }
        logger.info("[internal/user-data] purge completed", {
            userId,
            phoneMatchedLegacyUser: userIds.size > 1,
            ...purged,
        });
        return NextResponse.json({ ok: true, userId, purged });
    } catch (error) {
        logger.error("[internal/user-data] purge failed", { userId, error: String(error) });
        return NextResponse.json({ ok: false, error: "Internal error" }, { status: 500 });
    }
}
