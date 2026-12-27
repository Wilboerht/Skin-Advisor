import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireRole } from "@/lib/admin-auth";
import { AdminRole } from "@/lib/permissions";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";

// GET /api/admin/deleted-users - 已删除用户墓碑列表（仅超级管理员）
export const GET = requireRole(AdminRole.SUPER_ADMIN)(async (request: NextRequest) => {
    const ip = getClientIP(request);
    const limitResult = await rateLimit(`admin-deleted-users-${ip}`, "default", {
        maxRequests: 60,
        windowMs: 60 * 1000,
    });
    if (!limitResult.success) {
        return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
    }

    try {
        const { searchParams } = new URL(request.url);
        const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
        const search = (searchParams.get("search") || "").trim().slice(0, 128);
        const skip = (page - 1) * limit;

        const where = search
            ? { userId: { contains: search, mode: "insensitive" as const } }
            : {};

        const [tombstones, total] = await Promise.all([
            prisma.userDeletionTombstone.findMany({
                where,
                orderBy: { deletedAt: "desc" },
                skip,
                take: limit,
                select: { userId: true, deletedAt: true, deletedBy: true },
            }),
            prisma.userDeletionTombstone.count({ where }),
        ]);

        const operatorIds = [...new Set(tombstones.map((item) => item.deletedBy).filter((id): id is string => Boolean(id)))];
        const operators = operatorIds.length > 0
            ? await prisma.adminUser.findMany({
                where: { id: { in: operatorIds } },
                select: { id: true, username: true, name: true },
            })
            : [];
        const operatorById = new Map(operators.map((item) => [item.id, item]));

        return NextResponse.json({
            success: true,
            data: tombstones.map((item) => ({
                userId: item.userId,
                deletedAt: item.deletedAt.toISOString(),
                deletedBy: item.deletedBy,
                operatorName: item.deletedBy
                    ? operatorById.get(item.deletedBy)?.name ||
                      operatorById.get(item.deletedBy)?.username ||
                      item.deletedBy
                    : null,
            })),
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        });
    } catch (error) {
        logger.error("[admin/deleted-users] failed", { error: String(error) });
        return NextResponse.json({ error: "加载已删除用户失败" }, { status: 500 });
    }
});
