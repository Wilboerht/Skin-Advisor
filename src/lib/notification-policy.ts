import { startOfTodayShanghai } from "@/lib/time";
import type { NotificationDb } from "@/lib/notifications";

export const NOTIFICATION_TOPICS = [
    "report_ready",
    "lifecycle_day1",
    "lifecycle_day3",
    "lifecycle_day7",
    "season_change",
    "retest",
] as const;

export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];

/**
 * 当前线上仅开启两个核心服务通知；其余主题（生命周期回顾/产品建议/反馈邀请/换季推荐）
 * 保留类型与历史数据兼容，但不再展示、不再允许保存偏好，也不会被排期或投递。
 */
export const ACTIVE_NOTIFICATION_TOPICS = ["report_ready", "retest"] as const;
export type ActiveNotificationTopic = (typeof ACTIVE_NOTIFICATION_TOPICS)[number];

export const NOTIFICATION_TOPIC_LABELS: Record<NotificationTopic, string> = {
    report_ready: "报告完成通知",
    lifecycle_day1: "报告回顾提醒",
    lifecycle_day3: "产品护肤建议",
    lifecycle_day7: "使用反馈邀请",
    season_change: "换季护肤与活动推荐",
    retest: "定期复测提醒",
};

export const DEFAULT_NOTIFICATION_PREFERENCES: Record<NotificationTopic, boolean> = {
    report_ready: true,
    lifecycle_day1: true,
    lifecycle_day3: false,
    lifecycle_day7: true,
    season_change: false,
    retest: true,
};

const QUOTAS: Record<NotificationTopic, { key: string; limit: number }> = {
    report_ready: { key: "report_ready", limit: 10 },
    lifecycle_day1: { key: "transactional", limit: 5 },
    lifecycle_day3: { key: "promotional", limit: 1 },
    lifecycle_day7: { key: "transactional", limit: 5 },
    season_change: { key: "promotional", limit: 1 },
    retest: { key: "transactional", limit: 5 },
};

export function isNotificationTopic(type: string): type is NotificationTopic {
    return (NOTIFICATION_TOPICS as readonly string[]).includes(type);
}

export function isActiveNotificationTopic(type: string): type is ActiveNotificationTopic {
    return (ACTIVE_NOTIFICATION_TOPICS as readonly string[]).includes(type);
}

export async function isNotificationEnabled(
    userId: string,
    topic: NotificationTopic,
    db: NotificationDb
): Promise<boolean> {
    const preference = await db.notificationPreference.findUnique({
        where: { userId_topic: { userId, topic } },
        select: { enabled: true },
    });
    return preference?.enabled ?? DEFAULT_NOTIFICATION_PREFERENCES[topic];
}

export async function reserveNotificationQuota(
    userId: string,
    topic: NotificationTopic,
    db: NotificationDb
): Promise<boolean> {
    const quota = QUOTAS[topic];
    const date = startOfTodayShanghai();
    const rows = await db.$queryRaw<Array<{ count: number }>>`
        INSERT INTO "NotificationDailyQuota" ("userId", "date", "topic", "count", "createdAt", "updatedAt")
        VALUES (${userId}, ${date}, ${quota.key}, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT ("userId", "date", "topic")
        DO UPDATE SET "count" = "NotificationDailyQuota"."count" + 1, "updatedAt" = CURRENT_TIMESTAMP
        WHERE "NotificationDailyQuota"."count" < ${quota.limit}
        RETURNING "count"
    `;
    return rows.length === 1;
}

export async function releaseNotificationQuota(
    userId: string,
    topic: NotificationTopic,
    db: NotificationDb
): Promise<void> {
    const quota = QUOTAS[topic];
    await db.notificationDailyQuota.updateMany({
        where: {
            userId,
            date: startOfTodayShanghai(),
            topic: quota.key,
            count: { gt: 0 },
        },
        data: { count: { decrement: 1 } },
    });
}

export function nextShanghaiDay(): Date {
    return new Date(startOfTodayShanghai().getTime() + 86_400_000);
}

export function buildPrimaryConcern(concerns: string[]): string {
    if (concerns.length === 0) return "肤色暗沉或不均";
    return concerns
        .slice(0, 3)
        .map((concern) => concern.trim().slice(0, 30))
        .filter(Boolean)
        .join("、")
        .slice(0, 100) || "肤色暗沉或不均";
}
