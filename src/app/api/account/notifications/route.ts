import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser, isSubsiteAccountDisabled } from "@/lib/sso-auth";
import { rateLimit } from "@/lib/ratelimit";
import { loadNotificationAvailability } from "@/lib/notification-availability";
import {
    ACTIVE_NOTIFICATION_TOPICS,
    DEFAULT_NOTIFICATION_PREFERENCES,
    NOTIFICATION_TOPIC_LABELS,
    type ActiveNotificationTopic,
} from "@/lib/notification-policy";

const UNAVAILABLE_REASON = "该通知渠道暂未开通";
const UNKNOWN_REASON = "暂时无法确认通知渠道状态，请稍后重试";

const topicSchema = z.enum(ACTIVE_NOTIFICATION_TOPICS);
const updateSchema = z.object({
    preferences: z.array(z.object({
        topic: topicSchema,
        enabled: z.boolean(),
    })).min(1).max(ACTIVE_NOTIFICATION_TOPICS.length),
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
    const availabilityKnown = availability !== null;
    return {
        success: true,
        availabilityKnown,
        preferences: ACTIVE_NOTIFICATION_TOPICS.map((topic) => {
            const available = availabilityKnown && availability[topic] !== false;
            return {
                topic,
                label: NOTIFICATION_TOPIC_LABELS[topic],
                enabled: available
                    ? (savedByTopic.get(topic)?.enabled ?? DEFAULT_NOTIFICATION_PREFERENCES[topic])
                    : false,
                customized: savedByTopic.has(topic),
                available,
                ...(available
                    ? {}
                    : { unavailableReason: availabilityKnown ? UNAVAILABLE_REASON : UNKNOWN_REASON }),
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
    const unique = new Map<ActiveNotificationTopic, boolean>();
    for (const preference of parsed.data.preferences) {
        unique.set(preference.topic, preference.enabled);
    }
    // 未配置模板的主题不允许被启用（防直接调用 API 绕过 UI 禁用）
    const availability = await loadNotificationAvailability();
    if (availability === null) {
        return NextResponse.json(
            { error: "通知服务暂时不可用，请稍后重试" },
            { status: 503 }
        );
    }
    const effective = [...unique].map(([topic, enabled]) => ({
        topic,
        enabled: availability[topic] === false ? false : enabled,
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
