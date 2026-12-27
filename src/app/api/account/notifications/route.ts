import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser, isSubsiteAccountDisabled } from "@/lib/sso-auth";
import { rateLimit } from "@/lib/ratelimit";
import { createSignedInternalApiHeaders } from "@/lib/internal-api";
import { logger } from "@/lib/logger";
import {
    DEFAULT_NOTIFICATION_PREFERENCES,
    NOTIFICATION_TOPIC_LABELS,
    NOTIFICATION_TOPICS,
    type NotificationTopic,
} from "@/lib/notification-policy";

const AVAILABILITY_PATH = "/api/v1/internal/wechat/notification-availability";
const AVAILABILITY_CACHE_MS = 5 * 60 * 1000;
let availabilityCache: { topics: Partial<Record<NotificationTopic, boolean>>; expiresAt: number } | null = null;
let availabilityFailureUntil = 0;

/**
 * 查询主站各通知主题模板配置可用性（5 分钟缓存）。
 * 主站不可达/未配置内部密钥时返回 null（按全部可用处理，避免网络抖动导致偏好页不可编辑）。
 */
async function loadNotificationAvailability(): Promise<Partial<Record<NotificationTopic, boolean>> | null> {
    if (availabilityCache && availabilityCache.expiresAt > Date.now()) {
        return availabilityCache.topics;
    }
    // 故障期负缓存：主站慢/不可达时避免每次打开通知偏好页都等 2.5s 超时
    if (availabilityFailureUntil > Date.now()) return null;
    const markFailure = () => {
        availabilityFailureUntil = Date.now() + 45_000;
        return null;
    };
    try {
        const signed = await createSignedInternalApiHeaders("advisor", "GET", AVAILABILITY_PATH, "");
        if (!signed) return null;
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
        logger.warn("[NotificationAvailability] 查询主站模板可用性失败，按全部可用处理", {
            error: String(error),
        });
        return markFailure();
    }
}

const topicSchema = z.enum(NOTIFICATION_TOPICS);
const updateSchema = z.object({
    preferences: z.array(z.object({
        topic: topicSchema,
        enabled: z.boolean(),
    })).min(1).max(NOTIFICATION_TOPICS.length),
});

async function preferenceResponse(userId: string) {
    const [saved, availability] = await Promise.all([
        prisma.notificationPreference.findMany({
            where: { userId },
            select: { topic: true, enabled: true },
        }),
        loadNotificationAvailability(),
    ]);
    const savedByTopic = new Map(saved.map((item) => [item.topic, item]));
    return {
        success: true,
        preferences: NOTIFICATION_TOPICS.map((topic) => {
            const available = availability?.[topic] !== false;
            return {
                topic,
                label: NOTIFICATION_TOPIC_LABELS[topic],
                enabled: available
                    ? (savedByTopic.get(topic)?.enabled ?? DEFAULT_NOTIFICATION_PREFERENCES[topic])
                    : false,
                customized: savedByTopic.has(topic),
                available,
                ...(available ? {} : { unavailableReason: "该通知渠道暂未开通" }),
            };
        }),
    };
}

async function authorize(request: NextRequest) {
    const user = await getSessionUser(request);
    if (!user) return { error: NextResponse.json({ error: "请先登录" }, { status: 401 }) };
    if (await isSubsiteAccountDisabled(request)) {
        return { error: NextResponse.json({ error: "账号已被限制使用" }, { status: 403 }) };
    }
    const limit = await rateLimit(`notification-preferences-${user.id}`, "default", {
        maxRequests: 30,
        windowMs: 60_000,
    });
    if (!limit.success) {
        return { error: NextResponse.json({ error: "请求过于频繁" }, { status: 429 }) };
    }
    return { user };
}

export async function GET(request: NextRequest) {
    const auth = await authorize(request);
    if ("error" in auth) return auth.error!;
    return NextResponse.json(await preferenceResponse(auth.user.id), {
        headers: { "Cache-Control": "no-store" },
    });
}

export async function PUT(request: NextRequest) {
    const auth = await authorize(request);
    if ("error" in auth) return auth.error!;
    const parsed = updateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
        return NextResponse.json({ error: "通知偏好参数无效" }, { status: 400 });
    }
    const unique = new Map<NotificationTopic, boolean>();
    for (const preference of parsed.data.preferences) {
        unique.set(preference.topic, preference.enabled);
    }
    // 未配置模板的主题不允许被启用（防直接调用 API 绕过 UI 禁用）
    const availability = await loadNotificationAvailability();
    const effective = [...unique].map(([topic, enabled]) => ({
        topic,
        enabled: availability?.[topic] === false ? false : enabled,
    }));

    await prisma.$transaction(
        effective.map(({ topic, enabled }) => prisma.notificationPreference.upsert({
            where: { userId_topic: { userId: auth.user.id, topic } },
            create: { userId: auth.user.id, topic, enabled },
            update: { enabled },
        }))
    );
    return NextResponse.json(await preferenceResponse(auth.user.id));
}

export async function POST(request: NextRequest) {
    return PUT(request);
}
