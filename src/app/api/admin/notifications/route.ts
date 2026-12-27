import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, logAdminAction, getClientInfo } from "@/lib/admin-auth";
import { AdminRole } from "@/lib/permissions";
import { getNotificationBacklogStats, requeueNotificationTasks } from "@/lib/notifications";
import prisma from "@/lib/prisma";
import { rateLimit, getClientIP } from "@/lib/ratelimit";

async function checkRateLimit(request: NextRequest) {
    const result = await rateLimit(`admin-notifications-${getClientIP(request)}`, "default", {
        maxRequests: 30,
        windowMs: 60_000,
    });
    return result.success;
}

export const GET = requireRole(AdminRole.SUPER_ADMIN)(async (request) => {
    if (!(await checkRateLimit(request))) {
        return NextResponse.json({ error: "请求过于频繁" }, { status: 429 });
    }
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
    const skip = (page - 1) * limit;
    const [backlog, deadTasks, deadTotal] = await Promise.all([
        getNotificationBacklogStats(),
        prisma.notificationTask.findMany({
            where: { status: "DEAD" },
            orderBy: { updatedAt: "desc" },
            skip,
            take: limit,
            select: {
                id: true,
                type: true,
                userId: true,
                sessionId: true,
                attempts: true,
                lastHttpStatus: true,
                lastError: true,
                payload: true,
                updatedAt: true,
            },
        }),
        prisma.notificationTask.count({ where: { status: "DEAD" } }),
    ]);
    return NextResponse.json({
        success: true,
        backlog,
        deadTasks,
        deadPagination: {
            page,
            limit,
            total: deadTotal,
            totalPages: Math.ceil(deadTotal / limit),
        },
    });
});

export const POST = requireRole(AdminRole.SUPER_ADMIN)(async (request, { admin }) => {
    if (!(await checkRateLimit(request))) {
        return NextResponse.json({ error: "请求过于频繁" }, { status: 429 });
    }
    const schema = z.object({
        ids: z.array(z.string().min(1)).max(500).optional(),
        all: z.literal(true).optional(),
    }).refine((value) => value.all === true || (value.ids && value.ids.length > 0), {
        message: "请选择要重放的通知任务",
    });
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
        return NextResponse.json({ error: "请选择要重放的通知任务" }, { status: 400 });
    }

    const requeued = await requeueNotificationTasks(parsed.data.all ? undefined : parsed.data.ids);
    const client = getClientInfo(request);
    await logAdminAction({
        adminId: admin.adminId,
        action: "requeue",
        resource: "NotificationTask",
        details: { requeued, all: parsed.data.all === true, ids: parsed.data.ids },
        ...client,
    });
    return NextResponse.json({ success: true, requeued });
});
