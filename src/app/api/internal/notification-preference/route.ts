import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authorizeInternalRequest } from "@/lib/internal-api";
import {
    DEFAULT_NOTIFICATION_PREFERENCES,
    isNotificationTopic,
} from "@/lib/notification-policy";

/**
 * 内部接口：供主站通知 Outbox 在真正发送前再次确认用户通知偏好。
 * 独立站与主站数据库分离，偏好仅存储在独立站；主站入队后用户关闭偏好也能被拦截。
 */
export async function GET(request: NextRequest) {
    const auth = await authorizeInternalRequest(request, {
        legacy: "bearer-advisor-secret",
        requireSigned: true,
        allowedProjects: ["advisor"],
    });
    if (!auth.ok) {
        return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
    }

    const userId = request.nextUrl.searchParams.get("userId")?.trim() || "";
    const topic = request.nextUrl.searchParams.get("topic")?.trim() || "";
    if (!userId || !isNotificationTopic(topic)) {
        return NextResponse.json({ error: "参数无效" }, { status: 400 });
    }

    try {
        const saved = await prisma.notificationPreference.findUnique({
            where: { userId_topic: { userId, topic } },
            select: { enabled: true },
        });
        return NextResponse.json(
            {
                success: true,
                userId,
                topic,
                enabled: saved?.enabled ?? DEFAULT_NOTIFICATION_PREFERENCES[topic],
            },
            { headers: { "Cache-Control": "no-store" } }
        );
    } catch {
        return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
}
