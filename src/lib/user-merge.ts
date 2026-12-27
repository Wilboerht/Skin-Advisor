/**
 * 本地账号合并：当微信登录/绑定返回的 userId 与既有手机号账号不一致时，
 * 把旧账号的业务数据迁移到新账号，再删除旧账号。
 *
 * 背景：`User.phoneNumber` 唯一。原先冲突时把旧账号手机号改成
 * `merged_<id>_<phone>` 伪值，但历史报告、日记、打卡额度、同意记录仍留在
 * 旧 userId 下，新账号看不到（静默数据丢失）。本模块在事务内完成迁移。
 *
 * 注意：
 * - RefreshToken 不迁移：旧账号的会话 tokenVersion 可能不一致，直接撤销更安全；
 * - 冲突的唯一键（日记日期、同意 scope/version、产品反馈、报告反馈）按合并策略处理；
 * - 迁移完成后删除旧账号，避免留下任何伪手机号或孤儿数据。
 */
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { isDisabledUser } from "@/lib/permissions";
import { logger } from "@/lib/logger";

const MERGE_TRANSACTION_TIMEOUT_MS = 30_000;

async function mergeUserData(fromUserId: string, toUserId: string): Promise<void> {
    if (fromUserId === toUserId) return;

    await prisma.$transaction(async (tx) => {
        const [from, to] = await Promise.all([
            tx.user.findUnique({ where: { id: fromUserId } }),
            tx.user.findUnique({ where: { id: toUserId } }),
        ]);
        if (!from) return;

        // 目标账号必须存在；调用方已提前 upsert 占位
        if (!to) {
            throw new Error(`merge target user not found: ${toUserId}`);
        }
        // 旧账号已被禁用：不能通过“换手机号登录”合并绕过封禁
        if (isDisabledUser(from.role)) {
            throw new Error("legacy account is disabled; refuse to merge");
        }

        // 目标账号不能处于禁用状态：否则合并后的数据会落到无法登录的账号。
        if (isDisabledUser(to.role)) {
            throw new Error("merge target account is disabled; refuse to merge");
        }

        // ===== 直接迁移的关联（无用户维度唯一约束） =====
        // AdvisorSession 先迁移；SkinAssessment / ReportQualityLog 通过 sessionId
        // 关联，必须在同一事务内跟随迁移，否则删除源 User 时会被 cascade 删除。
        await tx.advisorSession.updateMany({ where: { userId: fromUserId }, data: { userId: toUserId } });
        await tx.skinAssessment.updateMany({ where: { userId: fromUserId }, data: { userId: toUserId } });
        await tx.reportQualityLog.updateMany({ where: { userId: fromUserId }, data: { userId: toUserId } });
        await tx.testRecord.updateMany({ where: { userId: fromUserId }, data: { userId: toUserId } });
        await tx.pushSubscription.updateMany({ where: { userId: fromUserId }, data: { userId: toUserId } });
        const notificationTasks = await tx.notificationTask.findMany({ where: { userId: fromUserId } });
        for (const task of notificationTasks) {
            const dedupeKey = task.dedupeKey.replaceAll(fromUserId, toUserId);
            const payload = task.payload && typeof task.payload === "object" && !Array.isArray(task.payload)
                ? { ...task.payload, userId: toUserId }
                : task.payload;
            const existing = await tx.notificationTask.findUnique({ where: { dedupeKey } });
            if (existing) {
                await tx.notificationTask.delete({ where: { id: task.id } });
            } else {
                await tx.notificationTask.update({
                    where: { id: task.id },
                    data: { userId: toUserId, dedupeKey, payload: payload as Prisma.InputJsonValue },
                });
            }
        }
        const notificationPreferences = await tx.notificationPreference.findMany({ where: { userId: fromUserId } });
        for (const preference of notificationPreferences) {
            const existing = await tx.notificationPreference.findUnique({
                where: { userId_topic: { userId: toUserId, topic: preference.topic } },
            });
            if (existing) {
                await tx.notificationPreference.delete({
                    where: { userId_topic: { userId: fromUserId, topic: preference.topic } },
                });
            } else {
                await tx.notificationPreference.update({
                    where: { userId_topic: { userId: fromUserId, topic: preference.topic } },
                    data: { userId: toUserId },
                });
            }
        }
        const notificationQuotas = await tx.notificationDailyQuota.findMany({ where: { userId: fromUserId } });
        for (const quota of notificationQuotas) {
            await tx.notificationDailyQuota.upsert({
                where: {
                    userId_date_topic: { userId: toUserId, date: quota.date, topic: quota.topic },
                },
                create: { userId: toUserId, date: quota.date, topic: quota.topic, count: quota.count },
                update: { count: { increment: quota.count } },
            });
            await tx.notificationDailyQuota.delete({
                where: {
                    userId_date_topic: { userId: fromUserId, date: quota.date, topic: quota.topic },
                },
            });
        }
        await tx.statusWebhookEvent.updateMany({ where: { userId: fromUserId }, data: { userId: toUserId } });
        await tx.aIUsageLog.updateMany({ where: { userId: fromUserId }, data: { userId: toUserId } });

        // 旧会话不迁移：tokenVersion/设备语义不一致，强制重新登录
        await tx.refreshToken.deleteMany({ where: { userId: fromUserId } });

        // ===== ConsentRecord：userId+scope+version 唯一 =====
        const consents = await tx.consentRecord.findMany({ where: { userId: fromUserId } });
        for (const consent of consents) {
            const existing = await tx.consentRecord.findUnique({
                where: {
                    userId_scope_version: {
                        userId: toUserId,
                        scope: consent.scope,
                        version: consent.version,
                    },
                },
            });
            if (!existing) {
                await tx.consentRecord.update({ where: { id: consent.id }, data: { userId: toUserId } });
                continue;
            }
            // 合并：保留最早授权时间；任一方未撤销则视为未撤销；保留最新撤销时间
            const grantedAt = existing.grantedAt < consent.grantedAt ? existing.grantedAt : consent.grantedAt;
            const revokedAt =
                existing.revokedAt === null || consent.revokedAt === null
                    ? null
                    : existing.revokedAt > consent.revokedAt
                      ? existing.revokedAt
                      : consent.revokedAt;
            await tx.consentRecord.update({
                where: { id: existing.id },
                data: {
                    grantedAt,
                    revokedAt,
                    ipHash: existing.ipHash ?? consent.ipHash,
                    contentHash: existing.contentHash ?? consent.contentHash,
                },
            });
            await tx.consentRecord.delete({ where: { id: consent.id } });
        }

        // ===== DiaryEntry：userId+date 唯一 =====
        const diaries = await tx.diaryEntry.findMany({ where: { userId: fromUserId } });
        for (const diary of diaries) {
            const existing = await tx.diaryEntry.findUnique({
                where: { userId_date: { userId: toUserId, date: diary.date } },
            });
            if (!existing) {
                await tx.diaryEntry.update({ where: { id: diary.id }, data: { userId: toUserId } });
                continue;
            }
            // 同一天两边都有：保留更新时间较新的一方，缺失字段用另一方补齐
            const useOld = diary.updatedAt > existing.updatedAt;
            const mergedTags = (useOld ? diary.tags : existing.tags) ?? existing.tags ?? diary.tags;
            await tx.diaryEntry.update({
                where: { id: existing.id },
                data: {
                    skinState: useOld ? diary.skinState : existing.skinState,
                    tags: mergedTags === null
                        ? Prisma.DbNull
                        : (mergedTags as Prisma.InputJsonValue),
                    note: useOld ? (diary.note ?? existing.note) : (existing.note ?? diary.note),
                    sessionId: existing.sessionId ?? diary.sessionId,
                    // manual 打卡关系到积分/连续天数，任何一方是手动记录都保留 manual
                    source: existing.source === "manual" || diary.source === "manual" ? "manual" : "auto",
                    // 保留更早创建时间，避免合并后连续打卡/早期记录口径偏移
                    createdAt: existing.createdAt < diary.createdAt ? existing.createdAt : diary.createdAt,
                },
            });
            await tx.diaryEntry.delete({ where: { id: diary.id } });
        }

        // ===== ProductFeedback：userId+productId+sessionId 唯一 =====
        const feedbacks = await tx.productFeedback.findMany({ where: { userId: fromUserId } });
        for (const feedback of feedbacks) {
            // 历史清理可能把 sessionId 置为 NULL；迁移时统一归一化为 _nosession_ 哨兵，
            // 避免 NULL 绕过唯一约束造成同一用户/产品重复反馈
            const targetSessionId = feedback.sessionId ?? "_nosession_";
            const existing = await tx.productFeedback.findFirst({
                where: {
                    userId: toUserId,
                    productId: feedback.productId,
                    sessionId: targetSessionId,
                },
            });
            if (existing) {
                await tx.productFeedback.delete({ where: { id: feedback.id } });
            } else {
                await tx.productFeedback.update({
                    where: { id: feedback.id },
                    data: { userId: toUserId, sessionId: targetSessionId },
                });
            }
        }

        // ===== ReportFeedback：userId+sessionId+targetType+targetKey 唯一 =====
        // 必须在上面的 AdvisorSession 迁移之后执行：会话已归到目标账号。
        // 冲突时保留目标账号已有反馈（用户在新账号的最新操作），删除旧账号重复行。
        const reportFeedbacks = await tx.reportFeedback.findMany({ where: { userId: fromUserId } });
        for (const feedback of reportFeedbacks) {
            const existing = await tx.reportFeedback.findUnique({
                where: {
                    userId_sessionId_targetType_targetKey: {
                        userId: toUserId,
                        sessionId: feedback.sessionId,
                        targetType: feedback.targetType,
                        targetKey: feedback.targetKey,
                    },
                },
            });
            if (existing) {
                await tx.reportFeedback.delete({ where: { id: feedback.id } });
            } else {
                await tx.reportFeedback.update({
                    where: { id: feedback.id },
                    // 合并是系统迁移，不应刷新 updatedAt，否则旧反馈会跑到「最近反馈」顶部
                    data: { userId: toUserId, updatedAt: feedback.updatedAt },
                });
            }
        }

        // ===== ReminderSettings：userId 唯一 =====
        const reminder = await tx.reminderSettings.findUnique({ where: { userId: fromUserId } });
        if (reminder) {
            const existing = await tx.reminderSettings.findUnique({ where: { userId: toUserId } });
            if (existing) {
                await tx.reminderSettings.delete({ where: { userId: fromUserId } });
            } else {
                await tx.reminderSettings.update({ where: { userId: fromUserId }, data: { userId: toUserId } });
            }
        }

        // ===== 用户资料：补全目标账号缺失字段，保留目标已有值 =====
        await tx.user.update({
            where: { id: toUserId },
            data: {
                email: to.email ?? from.email,
                name: to.name || from.name,
                avatarUrl: to.avatarUrl || from.avatarUrl,
                gender: to.gender ?? from.gender,
                membershipLevel: to.membershipLevel ?? from.membershipLevel,
                totalSpent: Math.max(to.totalSpent ?? 0, from.totalSpent ?? 0),
                dailyTestLimit: Math.max(to.dailyTestLimit, from.dailyTestLimit),
                dailyTestLimitCustomized:
                    to.dailyTestLimitCustomized || from.dailyTestLimitCustomized,
                localDisabled: to.localDisabled || from.localDisabled,
                mainStatusDisabled: to.mainStatusDisabled || from.mainStatusDisabled,
                privacyConsentAt: to.privacyConsentAt ?? from.privacyConsentAt,
                privacyConsentVersion: to.privacyConsentVersion ?? from.privacyConsentVersion,
                lastStatusEventAt:
                    to.lastStatusEventAt && from.lastStatusEventAt
                        ? to.lastStatusEventAt > from.lastStatusEventAt
                            ? to.lastStatusEventAt
                            : from.lastStatusEventAt
                        : (to.lastStatusEventAt ?? from.lastStatusEventAt),
            },
        });

        // 清理旧账号首登前暂存的待同步手机号（含明文 PII）
        try {
            const settingStore = (tx as unknown as {
                setting?: { deleteMany?: (args: unknown) => Promise<unknown> };
            }).setting;
            if (settingStore?.deleteMany) {
                await settingStore.deleteMany({
                    where: {
                        key: {
                            in: [
                                `pending_phone_sync:${fromUserId}`,
                                `consent_sync_pending:${fromUserId}`,
                            ],
                        },
                    },
                });
            }
        } catch {
            // 清理失败不阻断合并事务
        }

        // 释放旧账号手机号并删除；所有关联已迁移或删除
        await tx.user.update({ where: { id: fromUserId }, data: { phoneNumber: null } });
        await tx.user.delete({ where: { id: fromUserId } });
    }, { timeout: MERGE_TRANSACTION_TIMEOUT_MS });
}

/**
 * 若手机号已被其他本地账号占用，把该旧账号合并到目标账号。
 * 调用方随后可安全 upsert 目标账号并写入手机号。
 */
export async function mergeUserByPhone(targetUserId: string, phone: string): Promise<boolean> {
    const existing = await prisma.user.findUnique({ where: { phoneNumber: phone } });
    if (!existing || existing.id === targetUserId) return false;
    if (isDisabledUser(existing.role)) {
        // 在创建占位账号之前拒绝，避免留下无手机号的孤儿目标账号
        throw new Error("legacy account is disabled; refuse to merge");
    }

    logger.warn("[UserMerge] Phone collision detected, merging legacy account", {
        fromUserId: existing.id,
        toUserId: targetUserId,
    });

    // 目标账号可能尚未创建：先占位，事务内再迁移数据
    await prisma.user.upsert({
        where: { id: targetUserId },
        update: {},
        create: { id: targetUserId, phoneNumber: null },
    });

    await mergeUserData(existing.id, targetUserId);
    return true;
}

/**
 * 合并前检查跨账号唯一键冲突。
 *
 * 这些表使用 sessionId / endpoint 全局唯一；若两边已有同一行，事务内 updateMany
 * 会触发唯一约束并导致整个合并回滚。提前返回冲突，让主站预检直接拒绝，
 * 避免“主站已合并、Skin 合并失败”的不可逆状态。
 */
export async function findUserMergeConflicts(
    fromUserId: string,
    toUserId: string
): Promise<Array<{ code: string; message: string; references?: string[] }>> {
    if (fromUserId === toUserId) return [];
    const [sessions, tests, pushes, assessments, qualities] = await Promise.all([
        prisma.advisorSession.findMany({
            where: { userId: fromUserId },
            select: { sessionId: true },
        }),
        prisma.testRecord.findMany({ where: { userId: fromUserId }, select: { sessionId: true } }),
        prisma.pushSubscription.findMany({
            where: { userId: fromUserId },
            select: { endpoint: true },
        }),
        prisma.skinAssessment.findMany({
            where: { userId: fromUserId },
            select: { sessionId: true },
        }),
        prisma.reportQualityLog.findMany({
            where: { userId: fromUserId },
            select: { sessionId: true },
        }),
    ]);
    const sessionIds = [...new Set(sessions.map((item) => item.sessionId))];
    const testSessionIds = [
        ...new Set(
            tests
                .map((item) => item.sessionId)
                .filter((value): value is string => typeof value === "string" && value.length > 0)
        ),
    ];
    const endpoints = [...new Set(pushes.map((item) => item.endpoint))];
    const assessmentSessionIds = [...new Set(assessments.map((item) => item.sessionId))];
    const qualitySessionIds = [...new Set(qualities.map((item) => item.sessionId))];

    const [existingSessions, existingTests, existingPushes, existingAssessments, existingQualities] =
        await Promise.all([
            sessionIds.length
                ? prisma.advisorSession.findMany({
                      where: { userId: toUserId, sessionId: { in: sessionIds } },
                      select: { sessionId: true },
                  })
                : Promise.resolve([]),
            testSessionIds.length
                ? prisma.testRecord.findMany({
                      where: { userId: toUserId, sessionId: { in: testSessionIds } },
                      select: { sessionId: true },
                  })
                : Promise.resolve([]),
            endpoints.length
                ? prisma.pushSubscription.findMany({
                      where: { userId: toUserId, endpoint: { in: endpoints } },
                      select: { endpoint: true },
                  })
                : Promise.resolve([]),
            assessmentSessionIds.length
                ? prisma.skinAssessment.findMany({
                      where: { userId: toUserId, sessionId: { in: assessmentSessionIds } },
                      select: { sessionId: true },
                  })
                : Promise.resolve([]),
            qualitySessionIds.length
                ? prisma.reportQualityLog.findMany({
                      where: { userId: toUserId, sessionId: { in: qualitySessionIds } },
                      select: { sessionId: true },
                  })
                : Promise.resolve([]),
        ]);

    const conflicts: Array<{ code: string; message: string; references?: string[] }> = [];
    if (existingSessions.length) {
        conflicts.push({
            code: "ADVISOR_SESSION_CONFLICT",
            message: "两个账号存在相同的测肤会话，需人工核查后再合并",
            references: existingSessions.map((item) => item.sessionId),
        });
    }
    if (existingTests.length) {
        conflicts.push({
            code: "TEST_RECORD_CONFLICT",
            message: "两个账号存在相同的测肤记录编号",
            references: existingTests
                .map((item) => item.sessionId)
                .filter((value): value is string => typeof value === "string"),
        });
    }
    if (existingPushes.length) {
        conflicts.push({
            code: "PUSH_SUBSCRIPTION_CONFLICT",
            message: "两个账号存在相同的推送设备",
        });
    }
    if (existingAssessments.length || existingQualities.length) {
        conflicts.push({
            code: "SKIN_ASSESSMENT_CONFLICT",
            message: "两个账号存在相同的测肤评估记录",
            references: [...existingAssessments, ...existingQualities].map((item) => item.sessionId),
        });
    }
    return conflicts;
}

export const __internal = { mergeUserData };
