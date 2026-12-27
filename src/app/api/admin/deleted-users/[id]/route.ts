import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { requireRole, logAdminAction, getClientInfo } from "@/lib/admin-auth";
import { AdminRole } from "@/lib/permissions";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";
import { apiError, apiSuccess } from "@/lib/api-response";
import { ErrorCode } from "@/lib/error-codes";

// DELETE /api/admin/deleted-users/[id] - 解除删除墓碑限制（仅超级管理员）
// 解除后该用户下次 SSO 访问会重新创建本地账号（历史数据已被清理，不可恢复）。
export const DELETE = requireRole(AdminRole.SUPER_ADMIN)(async (
    request: NextRequest,
    { admin, params }
) => {
    const ip = getClientIP(request);
    const limitResult = await rateLimit(`admin-deleted-user-delete-${ip}`, "default", {
        maxRequests: 20,
        windowMs: 60 * 1000,
    });
    if (!limitResult.success) {
        return apiError(ErrorCode.RATE_LIMITED, "请求过于频繁，请稍后再试", 429);
    }

    try {
        const { id } = await params;
        const userId = id || "";
        if (!userId) {
            return apiError(ErrorCode.VALIDATION_ERROR, "缺少用户 ID", 400);
        }
        const tombstone = await prisma.userDeletionTombstone.findUnique({
            where: { userId },
            select: { userId: true, deletedAt: true, deletedBy: true },
        });
        if (!tombstone) {
            return apiError(ErrorCode.NOT_FOUND, "删除记录不存在", 404);
        }

        await prisma.userDeletionTombstone.delete({ where: { userId } });

        const clientInfo = getClientInfo(request);
        await logAdminAction({
            adminId: admin.adminId,
            action: "delete_tombstone",
            resource: "UserDeletionTombstone",
            resourceId: userId,
            details: {
                userId,
                deletedAt: tombstone.deletedAt.toISOString(),
                deletedBy: tombstone.deletedBy,
                note: "历史本地数据已清理，解除后用户下次登录会重新建档",
            },
            ...clientInfo,
        });

        return apiSuccess();
    } catch (error) {
        logger.error("[admin/deleted-users] clear tombstone failed", { error: String(error) });
        return apiError(ErrorCode.INTERNAL_ERROR, "解除删除限制失败", 500);
    }
});
