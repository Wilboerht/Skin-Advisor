import { createSignedInternalApiHeaders } from "@/lib/internal-api";
import { logger } from "@/lib/logger";
import { NOTIFICATION_TOPICS, type NotificationTopic } from "@/lib/notification-policy";

const AVAILABILITY_PATH = "/api/v1/internal/wechat/notification-availability";
const AVAILABILITY_CACHE_MS = 5 * 60 * 1000;
const FAILURE_COOLDOWN_MS = 45_000;

let availabilityCache: {
    topics: Partial<Record<NotificationTopic, boolean>>;
    expiresAt: number;
} | null = null;
let availabilityFailureUntil = 0;

/**
 * 查询主站各通知主题模板配置可用性（5 分钟缓存）。
 * 主站不可达时优先返回上一次成功结果（stale），没有任何已知结果时返回 null；
 * 调用方必须把 null 视为“暂时无法确认”，不能再按全部可用处理。
 */
export async function loadNotificationAvailability(): Promise<
    Partial<Record<NotificationTopic, boolean>> | null
> {
    const now = Date.now();
    if (availabilityCache && availabilityCache.expiresAt > now) {
        return availabilityCache.topics;
    }
    const staleTopics = availabilityCache?.topics ?? null;
    // 故障期负缓存：主站慢/不可达时避免每次打开通知偏好页都等 2.5s 超时
    if (availabilityFailureUntil > now) return staleTopics;

    const markFailure = (error?: unknown) => {
        availabilityFailureUntil = Date.now() + FAILURE_COOLDOWN_MS;
        if (error !== undefined) {
            logger.warn("[NotificationAvailability] 查询主站模板可用性失败，沿用上次已知结果", {
                error: String(error),
            });
        }
        return staleTopics;
    };

    try {
        const signed = await createSignedInternalApiHeaders("advisor", "GET", AVAILABILITY_PATH, "");
        if (!signed) return markFailure();
        const base = (process.env.OFFICIAL_API_URL || "https://nihplod.cn").replace(/\/+$/, "");
        const res = await fetch(`${base}${AVAILABILITY_PATH}`, {
            headers: signed.headers,
            signal: AbortSignal.timeout(2500),
            cache: "no-store",
        });
        if (!res.ok) return markFailure();
        const body = (await res.json().catch(() => null)) as {
            success?: boolean;
            data?: { topics?: Record<string, unknown> };
        } | null;
        if (!body?.success || !body.data?.topics) return markFailure();
        const topics: Partial<Record<NotificationTopic, boolean>> = {};
        for (const topic of NOTIFICATION_TOPICS) {
            if (typeof body.data.topics[topic] === "boolean") {
                topics[topic] = body.data.topics[topic];
            }
        }
        availabilityFailureUntil = 0;
        availabilityCache = { topics, expiresAt: Date.now() + AVAILABILITY_CACHE_MS };
        return topics;
    } catch (error) {
        return markFailure(error);
    }
}

export function resetNotificationAvailabilityCacheForTests(): void {
    availabilityCache = null;
    availabilityFailureUntil = 0;
}
