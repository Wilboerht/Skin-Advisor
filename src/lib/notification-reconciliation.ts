import { createSignedInternalApiHeaders } from "@/lib/internal-api";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { isNotificationTopic, releaseNotificationQuota } from "@/lib/notification-policy";
import { logger } from "@/lib/logger";

interface DeliveryStatus {
    id: string;
    status: string;
    providerMessageId?: string | null;
    sentAt?: string | null;
    lastError?: string | null;
}

export interface ReconciliationStats {
    checked: number;
    delivered: number;
    dead: number;
    cancelled: number;
    pending: number;
    failed: number;
}

async function fetchDeliveryStatuses(deliveryIds: string[]): Promise<DeliveryStatus[] | null> {
    const officialApiUrl = process.env.OFFICIAL_API_URL || "https://nihplod.cn";
    const path = "/api/v1/internal/wechat/delivery-status";
    const bodyText = JSON.stringify({ deliveryIds });
    try {
        const signed = await createSignedInternalApiHeaders("advisor", "POST", path, bodyText);
        if (!signed) return null;
        const res = await fetch(`${officialApiUrl}${path}`, {
            method: "POST",
            headers: signed.headers,
            body: bodyText,
            signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) return null;
        const body = await res.json().catch(() => null) as {
            success?: boolean;
            data?: { deliveries?: DeliveryStatus[] };
        } | null;
        return body?.success === true && Array.isArray(body.data?.deliveries)
            ? body.data.deliveries
            : null;
    } catch {
        return null;
    }
}

export async function reconcileNotificationDeliveries(
    options: { limit?: number } = {}
): Promise<ReconciliationStats> {
    const stats: ReconciliationStats = {
        checked: 0,
        delivered: 0,
        dead: 0,
        cancelled: 0,
        pending: 0,
        failed: 0,
    };
    const tasks = await prisma.notificationTask.findMany({
        where: { status: "ACCEPTED", upstreamTaskIds: { not: Prisma.JsonNull },
        },
        orderBy: { acceptedAt: "asc" },
        take: Math.max(1, Math.min(100, options.limit ?? 100)),
    });

    for (const task of tasks) {
        const deliveryIds = Array.isArray(task.upstreamTaskIds)
            ? task.upstreamTaskIds.filter((id): id is string => typeof id === "string")
            : [];
        if (deliveryIds.length === 0) continue;
        stats.checked++;
        const deliveries = await fetchDeliveryStatuses(deliveryIds);
        if (!deliveries) {
            stats.failed++;
            continue;
        }

        let delivered = false;
        let dead = false;
        let cancelled = false;
        let providerMessageId: string | null = null;
        let deliveredAt: Date | null = null;
        let lastError: string | null = null;
        for (const delivery of deliveries) {
            if (delivery.status === "SENT") {
                delivered = true;
                providerMessageId = delivery.providerMessageId ?? providerMessageId;
                deliveredAt = delivery.sentAt ? new Date(delivery.sentAt) : new Date();
            } else if (delivery.status === "DEAD") {
                dead = true;
                lastError = delivery.lastError ?? lastError;
            } else if (delivery.status === "SKIPPED") {
                cancelled = true;
                lastError = delivery.lastError ?? lastError;
            }
        }

        if (dead) {
            await prisma.notificationTask.updateMany({
                where: { id: task.id, status: "ACCEPTED" },
                data: {
                    status: "DEAD",
                    lastError: lastError ?? "主站投递失败",
                    nextAttemptAt: null,
                },
            });
            stats.dead++;
        } else if (delivered) {
            await prisma.notificationTask.updateMany({
                where: { id: task.id, status: "ACCEPTED" },
                data: {
                    status: "DELIVERED",
                    deliveredAt: deliveredAt ?? new Date(),
                    providerMessageId,
                    lastError: null,
                    payload: {},
                },
            });
            stats.delivered++;
        } else if (cancelled) {
            const updated = await prisma.notificationTask.updateMany({
                where: { id: task.id, status: "ACCEPTED" },
                data: {
                    status: "CANCELLED",
                    lastError: lastError ?? "主站未发送该通知",
                    nextAttemptAt: null,
                    payload: {},
                },
            });
            if (updated.count === 1) {
                stats.cancelled++;
                // 延迟取消（如 43101/未绑定）也要释放发送时预占的当日配额
                if (isNotificationTopic(task.type)) {
                    await releaseNotificationQuota(task.userId, task.type, prisma);
                }
            }
        } else {
            stats.pending++;
        }
    }
    return stats;
}

export async function reconcileWithErrorLogging(options: { limit?: number } = {}) {
    try {
        return await reconcileNotificationDeliveries(options);
    } catch (error) {
        logger.error("[NotificationReconciliation] 投递状态对账失败", { error: String(error) });
        return { checked: 0, delivered: 0, dead: 0, cancelled: 0, pending: 0, failed: 1 };
    }
}
