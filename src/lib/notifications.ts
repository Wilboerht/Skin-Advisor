import { randomUUID } from "crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import prisma from "@/lib/prisma";
import { deliverWechatTemplate, type NotificationDeliveryResult } from "@/lib/notification-delivery";
import {
    isActiveNotificationTopic,
    isNotificationEnabled,
    isNotificationTopic,
    nextShanghaiDay,
    releaseNotificationQuota,
    reserveNotificationQuota,
} from "@/lib/notification-policy";
import { logger } from "@/lib/logger";

const DEFAULT_LEASE_MS = 45_000;
const MAX_ATTEMPTS = 10;
const MAX_BACKOFF_MS = 30 * 60 * 1000;

export type NotificationDb = Prisma.TransactionClient | PrismaClient;

export interface EnqueueNotificationInput {
    type: string;
    userId: string;
    sessionId?: string | null;
    dedupeKey: string;
    payload: Prisma.InputJsonValue;
    channel?: string;
    nextAttemptAt?: Date;
}

export async function enqueueNotification(
    input: EnqueueNotificationInput,
    db: NotificationDb = prisma
) {
    return db.notificationTask.upsert({
        where: { dedupeKey: input.dedupeKey },
        create: {
            type: input.type,
            channel: input.channel ?? "wechat",
            userId: input.userId,
            sessionId: input.sessionId ?? null,
            dedupeKey: input.dedupeKey,
            payload: input.payload,
            status: "PENDING",
            nextAttemptAt: input.nextAttemptAt ?? new Date(),
        },
        update: {},
    });
}

export async function enqueueNotificationBatch(
    inputs: EnqueueNotificationInput[],
    db: NotificationDb = prisma
): Promise<number> {
    if (inputs.length === 0) return 0;
    const result = await db.notificationTask.createMany({
        data: inputs.map((input) => ({
            type: input.type,
            channel: input.channel ?? "wechat",
            userId: input.userId,
            sessionId: input.sessionId ?? null,
            dedupeKey: input.dedupeKey,
            payload: input.payload,
            status: "PENDING",
            nextAttemptAt: input.nextAttemptAt ?? new Date(),
        })),
        skipDuplicates: true,
    });
    return result.count;
}

export interface NotificationWorkerStats {
    scanned: number;
    claimed: number;
    accepted: number;
    retrying: number;
    dead: number;
    cancelled: number;
    leaseLost: number;
}

interface ProcessNotificationOptions {
    limit?: number;
    concurrency?: number;
    dedupeKey?: string;
}

function retryDelay(attempts: number): number {
    const base = Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** Math.max(0, attempts - 1));
    return Math.floor(base * (0.8 + Math.random() * 0.4));
}

/**
 * 存量 retest 任务（旧版按 session 排期）发送前校验：
 * - 若用户已完成比 payload.lastTestAt 更新的测肤，视为过期提醒，取消不再发送；
 * - 防止主站 cron 与子站旧队列重复/过期提醒。
 */
async function hasNewerRetestSession(
    task: { userId: string; payload: unknown },
    db: NotificationDb
): Promise<boolean> {
    const payload = task.payload && typeof task.payload === "object" && !Array.isArray(task.payload)
        ? task.payload as Record<string, unknown>
        : null;
    const lastTestRaw = typeof payload?.lastTestAt === "string" ? payload.lastTestAt : "";
    const lastTestAt = lastTestRaw ? new Date(lastTestRaw) : null;
    if (!lastTestAt || Number.isNaN(lastTestAt.getTime())) return false;
    const newer = await db.advisorSession.findFirst({
        where: {
            userId: task.userId,
            completedAt: { gt: lastTestAt },
        },
        select: { id: true },
    });
    return !!newer;
}

export async function processNotificationTasks(
    options: ProcessNotificationOptions = {},
    db: NotificationDb = prisma
): Promise<NotificationWorkerStats> {
    const now = new Date();
    const limit = Math.max(1, Math.min(200, Math.floor(options.limit ?? 20)));
    const concurrency = Math.max(1, Math.min(10, Math.floor(options.concurrency ?? 5)));
    const claimable: Prisma.NotificationTaskWhereInput = {
        OR: [
            { status: { in: ["PENDING", "RETRY"] }, nextAttemptAt: { lte: now } },
            { status: "PROCESSING", leaseExpiresAt: { lt: now } },
        ],
        ...(options.dedupeKey ? { dedupeKey: options.dedupeKey } : {}),
    };
    const candidates = await db.notificationTask.findMany({
        where: claimable,
        orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
        take: limit,
    });
    const stats: NotificationWorkerStats = {
        scanned: candidates.length,
        claimed: 0,
        accepted: 0,
        retrying: 0,
        dead: 0,
        cancelled: 0,
        leaseLost: 0,
    };

    const processTask = async (task: (typeof candidates)[number]) => {
        const leaseToken = randomUUID();
        const claimedAt = new Date();
        const claimed = await db.notificationTask.updateMany({
            where: { id: task.id, ...claimable },
            data: {
                status: "PROCESSING",
                leaseToken,
                leaseExpiresAt: new Date(claimedAt.getTime() + DEFAULT_LEASE_MS),
                lastAttemptAt: claimedAt,
                attempts: { increment: 1 },
            },
        });
        if (claimed.count !== 1) {
            stats.leaseLost++;
            return;
        }
        stats.claimed++;

        let quotaReserved = false;
        let result: NotificationDeliveryResult;
        if (!isNotificationTopic(task.type)) {
            result = { success: false, retryable: false, error: `不支持的通知类型: ${task.type}` };
        } else if (!isActiveNotificationTopic(task.type)) {
            result = { success: false, retryable: false, cancelled: true, error: "该通知类型已停用" };
        } else if (!(await isNotificationEnabled(task.userId, task.type, db))) {
            result = { success: false, retryable: false, cancelled: true, error: "用户已关闭此类通知" };
        } else if (task.type === "retest" && await hasNewerRetestSession(task, db)) {
            result = { success: false, retryable: false, cancelled: true, error: "用户已完成新的测肤" };
        } else {
            quotaReserved = await reserveNotificationQuota(task.userId, task.type, db);
            if (!quotaReserved) {
                result = {
                    success: false,
                    retryable: true,
                    retryAfterMs: Math.max(1000, nextShanghaiDay().getTime() - Date.now()),
                    error: "已达到通知频率上限",
                };
            } else {
                result = task.channel === "wechat"
                    ? await deliverWechatTemplate(task.payload as Record<string, unknown>, task.dedupeKey)
                    : { success: false, retryable: false, error: `不支持的通知渠道: ${task.channel}` };
            }
        }
        const attempts = task.attempts + 1;
        if (quotaReserved && !result.success) {
            await releaseNotificationQuota(task.userId, task.type as Parameters<typeof releaseNotificationQuota>[1], db);
        }

        if (result.cancelled) {
            const updated = await db.notificationTask.updateMany({
                where: { id: task.id, leaseToken },
                data: {
                    status: "CANCELLED",
                    payload: {},
                    nextAttemptAt: null,
                    leaseToken: null,
                    leaseExpiresAt: null,
                    lastHttpStatus: result.status ?? null,
                    lastError: result.error ?? null,
                },
            });
            if (updated.count === 1) stats.cancelled++;
            else stats.leaseLost++;
            return;
        }

        if (result.success) {
            const updated = await db.notificationTask.updateMany({
                where: { id: task.id, leaseToken },
                data: {
                    status: "ACCEPTED",
                    payload: {},
                    acceptedAt: new Date(),
                    upstreamTaskIds: result.deliveryIds ?? [],
                    nextAttemptAt: null,
                    leaseToken: null,
                    leaseExpiresAt: null,
                    lastHttpStatus: result.status ?? 200,
                    providerMessageId: result.providerMessageId ?? null,
                    lastError: null,
                },
            });
            if (updated.count === 1) stats.accepted++;
            else stats.leaseLost++;
            return;
        }

        const dead = !result.retryable || attempts >= MAX_ATTEMPTS;
        const updated = await db.notificationTask.updateMany({
            where: { id: task.id, leaseToken },
            data: {
                status: dead ? "DEAD" : "RETRY",
                nextAttemptAt: dead ? null : new Date(Date.now() + (result.retryAfterMs ?? retryDelay(attempts))),
                leaseToken: null,
                leaseExpiresAt: null,
                lastHttpStatus: result.status ?? null,
                lastError: (result.error || "通知发送失败").slice(0, 1000),
            },
        });
        if (updated.count !== 1) {
            stats.leaseLost++;
        } else if (dead) {
            stats.dead++;
            logger.error("[NotificationWorker] 通知进入永久失败状态", {
                taskId: task.id,
                type: task.type,
                attempts,
                error: result.error,
            });
        } else {
            stats.retrying++;
            logger.warn("[NotificationWorker] 通知等待重试", {
                taskId: task.id,
                type: task.type,
                attempts,
                error: result.error,
            });
        }
    };

    let nextIndex = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, candidates.length) }, async () => {
        while (nextIndex < candidates.length) {
            const task = candidates[nextIndex++];
            await processTask(task);
        }
    }));
    return stats;
}

export async function requeueNotificationTasks(ids?: string[]): Promise<number> {
    const targetIds = ids && ids.length > 0
        ? ids.slice(0, 500)
        : (await prisma.notificationTask.findMany({
            where: { status: "DEAD" },
            select: { id: true },
            orderBy: { updatedAt: "asc" },
            take: 500,
        })).map((task) => task.id);
    if (targetIds.length === 0) return 0;
    const result = await prisma.notificationTask.updateMany({
        where: {
            status: "DEAD",
            id: { in: targetIds },
        },
        data: {
            status: "PENDING",
            attempts: 0,
            nextAttemptAt: new Date(),
            leaseToken: null,
            leaseExpiresAt: null,
            lastHttpStatus: null,
            lastError: null,
            upstreamTaskIds: Prisma.JsonNull,
            acceptedAt: null,
            deliveredAt: null,
        },
    });
    return result.count;
}

export async function cleanupNotificationTasks() {
    const now = Date.now();
    const sentCutoff = new Date(now - 90 * 86_400_000);
    const deadCutoff = new Date(now - 180 * 86_400_000);
    const cancelledCutoff = new Date(now - 90 * 86_400_000);
    const quotaCutoff = new Date(now - 7 * 86_400_000);
    const [sent, dead, cancelled, quotas] = await Promise.all([
        prisma.notificationTask.deleteMany({
            where: {
                status: { in: ["DELIVERED", "SENT"] },
                OR: [
                    { sentAt: { lt: sentCutoff } },
                    { sentAt: null, updatedAt: { lt: sentCutoff } },
                ],
            },
        }),
        prisma.notificationTask.deleteMany({
            where: { status: "DEAD", updatedAt: { lt: deadCutoff } },
        }),
        prisma.notificationTask.deleteMany({
            where: { status: "CANCELLED", updatedAt: { lt: cancelledCutoff } },
        }),
        prisma.notificationDailyQuota.deleteMany({
            where: { date: { lt: quotaCutoff } },
        }),
    ]);
    return {
        sent: sent.count,
        dead: dead.count,
        cancelled: cancelled.count,
        quotas: quotas.count,
    };
}

export async function getNotificationBacklogStats() {
    const [pending, processing, retry, accepted, delivered, dead, cancelled, oldestDead] = await Promise.all([
        prisma.notificationTask.count({ where: { status: "PENDING" } }),
        prisma.notificationTask.count({ where: { status: "PROCESSING" } }),
        prisma.notificationTask.count({ where: { status: "RETRY" } }),
        prisma.notificationTask.count({ where: { status: "ACCEPTED" } }),
        prisma.notificationTask.count({ where: { status: { in: ["DELIVERED", "SENT"] } } }),
        prisma.notificationTask.count({ where: { status: "DEAD" } }),
        prisma.notificationTask.count({ where: { status: "CANCELLED" } }),
        prisma.notificationTask.findFirst({
            where: { status: "DEAD" },
            orderBy: { updatedAt: "asc" },
            select: { updatedAt: true },
        }),
    ]);
    return {
        pending,
        processing,
        retry,
        accepted,
        delivered,
        dead,
        cancelled,
        oldestDeadAt: oldestDead?.updatedAt.toISOString() ?? null,
    };
}
