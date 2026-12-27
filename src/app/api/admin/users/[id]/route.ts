import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { apiError, apiSuccess } from "@/lib/api-response";
import { ErrorCode } from "@/lib/error-codes";
import prisma from "@/lib/prisma";
import { requireRole, getClientInfo, logAdminAction } from "@/lib/admin-auth";
import { canViewFullPII, UserRole, AdminRole } from "@/lib/permissions";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { purgeUserData } from "@/lib/purge-user";
import { invalidateAdvisorDashboardStatsCache } from "@/lib/admin-dashboard-stats";
import { getSkinTestUsageSummary } from "@/lib/usage-limit";
import { Prisma } from "@prisma/client";
import { logger } from "@/lib/logger";

function maskEmail(email: string | null): string | null {
    if (!email) return null;
    const [local, domain] = email.split("@");
    if (!domain) return "***";
    return `${local.charAt(0)}***@${domain}`;
}

function maskPhone(phone: string | null): string | null {
    if (!phone) return null;
    if (phone.length < 7) return "***";
    return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

// GET /api/admin/users/[id] - Get user details
// Available to super_admin and admin
export const GET = requireRole(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)(async (
    request: NextRequest,
    { admin, params }
) => {
    // Rate limit
    const ip = getClientIP(request);
    const limitResult = await rateLimit(`admin-user-get-${ip}`, "default", { maxRequests: 60, windowMs: 60 * 1000 });
    if (!limitResult.success) {
        return apiError(ErrorCode.RATE_LIMITED, "Too many requests", 429);
    }

    try {
        const { id } = await params;

        const [user, usage] = await Promise.all([
            prisma.user.findUnique({
                where: { id },
                select: {
                    id: true,
                    email: true,
                    phoneNumber: true,
                    name: true,
                    role: true,
                    previousRole: true,
                    localDisabled: true,
                    mainStatusDisabled: true,
                    membershipLevel: true,
                    totalSpent: true,
                    avatarUrl: true,
                    dailyTestLimit: true,
                    dailyTestLimitCustomized: true,
                    createdAt: true,
                    updatedAt: true,
                    advisorSessions: {
                        orderBy: { createdAt: "desc" },
                        take: 10,
                        select: {
                            id: true,
                            createdAt: true,
                            completedAt: true,
                            analysisSource: true,
                            resultShared: true,
                            shareMethod: true,
                            deviceType: true,
                            province: true,
                        }
                    },
                    _count: {
                        select: { advisorSessions: true }
                    }
                }
            }),
            getSkinTestUsageSummary(id).catch((error) => {
                logger.warn("Admin user GET usage summary failed:", error);
                return null;
            }),
        ]);

        if (!user) {
            return apiError(ErrorCode.NOT_FOUND, "用户不存在", 404);
        }

        const payload = { ...user, usage };

        // PII 保护：非 super_admin 脱敏邮箱和手机号
        if (!canViewFullPII(admin.role)) {
            return NextResponse.json({
                ...payload,
                email: maskEmail(user.email),
                phoneNumber: maskPhone(user.phoneNumber),
            });
        }

        return NextResponse.json(payload);
    } catch (error) {
        logger.error("Admin user GET error:", error);
        return apiError(ErrorCode.INTERNAL_ERROR, "Failed to fetch user", 500);
    }
});

// PATCH /api/admin/users/[id] - Update user (disable/enable, update role, dailyTestLimit, resetDailyTestLimit)
export const PATCH = requireRole(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)(async (
    request: NextRequest,
    { admin, params }
) => {
    // Rate limit
    const ip = getClientIP(request);
    const limitResult = await rateLimit(`admin-user-patch-${ip}`, "default", { maxRequests: 30, windowMs: 60 * 1000 });
    if (!limitResult.success) {
        return apiError(ErrorCode.RATE_LIMITED, "请求过于频繁，请稍后再试", 429);
    }

    try {
        const { id } = await params;
        const body = (await request.json().catch(() => null)) as
            | { role?: unknown; name?: unknown; dailyTestLimit?: unknown; resetDailyTestLimit?: unknown }
            | null;
        if (!body || typeof body !== "object") {
            return apiError(ErrorCode.VALIDATION_ERROR, "请求参数格式错误", 400);
        }
        const { role, name, dailyTestLimit, resetDailyTestLimit } = body;

        // Validate name length
        if (name !== undefined && (typeof name !== "string" || name.length > 200)) {
            return apiError(ErrorCode.VALIDATION_ERROR, "姓名最多 200 个字符", 400);
        }

        const RUNTIME_USER_ROLES: string[] = [UserRole.USER, UserRole.DISABLED];
        if (role !== undefined) {
            if (typeof role !== "string" || !RUNTIME_USER_ROLES.includes(role)) {
                return apiError(ErrorCode.VALIDATION_ERROR, "无效的用户角色", 400);
            }
        }

        if (dailyTestLimit !== undefined) {
            // 必须显式 number：JSON null 经 Number(null) 会变成 0，静默把用户额度改为 0。
            // 字符串数字也不再接受（管理端表单始终提交 number）。
            if (
                typeof dailyTestLimit !== "number" ||
                !Number.isFinite(dailyTestLimit) ||
                !Number.isInteger(dailyTestLimit) ||
                dailyTestLimit < 0 ||
                dailyTestLimit > 9999
            ) {
                return apiError(ErrorCode.VALIDATION_ERROR, "每日测试额度必须是 0-9999 的整数", 400);
            }
        }

        if (resetDailyTestLimit !== undefined && typeof resetDailyTestLimit !== "boolean") {
            return apiError(ErrorCode.VALIDATION_ERROR, "resetDailyTestLimit 必须为布尔值", 400);
        }
        if (resetDailyTestLimit === true && dailyTestLimit !== undefined) {
            return apiError(ErrorCode.VALIDATION_ERROR, "不能同时设置和重置每日测试额度", 400);
        }

        type TxOutcome =
            | { type: "not_found" }
            | { type: "main_banned" }
            | {
                type: "ok";
                changed: boolean;
                previous: {
                    role: string;
                    previousRole: string | null;
                    dailyTestLimit: number;
                    dailyTestLimitCustomized: boolean;
                    localDisabled: boolean;
                    mainStatusDisabled: boolean;
                };
                updated: {
                    id: string;
                    email: string | null;
                    phoneNumber: string | null;
                    name: string | null;
                    avatarUrl: string | null;
                    role: string;
                    previousRole: string | null;
                    localDisabled: boolean;
                    mainStatusDisabled: boolean;
                    membershipLevel: string | null;
                    totalSpent: number;
                    gender: string | null;
                    dailyTestLimit: number;
                    dailyTestLimitCustomized: boolean;
                    createdAt: Date;
                    updatedAt: Date;
                };
                roleChanged: boolean;
                revokedRefreshTokens: number;
                cancelledNotifications: number;
            };

        const outcome: TxOutcome = await prisma.$transaction(async (tx) => {
            const user = await tx.user.findUnique({
                where: { id },
                select: {
                    id: true,
                    role: true,
                    previousRole: true,
                    dailyTestLimit: true,
                    dailyTestLimitCustomized: true,
                    localDisabled: true,
                    mainStatusDisabled: true,
                },
            });
            if (!user) return { type: "not_found" as const };

            const previous = {
                role: user.role,
                previousRole: user.previousRole,
                dailyTestLimit: user.dailyTestLimit,
                dailyTestLimitCustomized: user.dailyTestLimitCustomized,
                localDisabled: user.localDisabled,
                mainStatusDisabled: user.mainStatusDisabled,
            };

            const updateData: Prisma.UserUpdateInput = {};
            if (name !== undefined) updateData.name = name as string;
            if (resetDailyTestLimit === true) {
                updateData.dailyTestLimit = 10;
                updateData.dailyTestLimitCustomized = false;
            } else if (dailyTestLimit !== undefined) {
                updateData.dailyTestLimit = dailyTestLimit as number;
                // 管理员显式设置额度（包括显式 10 / 0）：必须标记 customized，否则会被会员默认额度覆盖
                updateData.dailyTestLimitCustomized = true;
            }

            let roleChanged = false;
            let shouldCancelNotifications = false;

            if (role !== undefined) {
                if (role === UserRole.DISABLED) {
                    updateData.localDisabled = true;
                    shouldCancelNotifications = true;
                    if (user.role !== UserRole.DISABLED) {
                        // Disabling user: save current role to previousRole
                        updateData.role = UserRole.DISABLED;
                        updateData.previousRole = user.role;
                        updateData.tokenVersion = { increment: 1 };
                        roleChanged = true;
                    } else if (!user.localDisabled) {
                        updateData.localDisabled = true;
                    }
                } else if (role === UserRole.USER) {
                    if (user.mainStatusDisabled) {
                        return { type: "main_banned" as const };
                    }
                    if (user.role === UserRole.DISABLED || user.localDisabled) {
                        // Enabling user: restore previousRole if available, otherwise explicit role
                        const restoredRole =
                            user.previousRole && RUNTIME_USER_ROLES.includes(user.previousRole) && user.previousRole !== UserRole.DISABLED
                                ? user.previousRole
                                : (role as string);
                        updateData.role = restoredRole;
                        updateData.previousRole = null;
                        updateData.localDisabled = false;
                        updateData.tokenVersion = { increment: 1 };
                        roleChanged = true;
                    } else if (user.localDisabled) {
                        updateData.localDisabled = false;
                    }
                }
            }

            if (Object.keys(updateData).length === 0) {
                const current = await tx.user.findUnique({
                    where: { id },
                    select: {
                        id: true,
                        email: true,
                        phoneNumber: true,
                        name: true,
                        avatarUrl: true,
                        role: true,
                        previousRole: true,
                        localDisabled: true,
                        mainStatusDisabled: true,
                        membershipLevel: true,
                        totalSpent: true,
                        gender: true,
                        dailyTestLimit: true,
                        dailyTestLimitCustomized: true,
                        createdAt: true,
                        updatedAt: true,
                    },
                });
                if (!current) return { type: "not_found" as const };
                return {
                    type: "ok" as const,
                    changed: false,
                    previous,
                    updated: current,
                    roleChanged: false,
                    revokedRefreshTokens: 0,
                    cancelledNotifications: 0,
                };
            }

            const updated = await tx.user.update({
                where: { id },
                data: updateData,
                // 显式白名单：响应中不得出现 password / tokenVersion 等敏感字段
                select: {
                    id: true,
                    email: true,
                    phoneNumber: true,
                    name: true,
                    avatarUrl: true,
                    role: true,
                    previousRole: true,
                    localDisabled: true,
                    mainStatusDisabled: true,
                    membershipLevel: true,
                    totalSpent: true,
                    gender: true,
                    dailyTestLimit: true,
                    dailyTestLimitCustomized: true,
                    createdAt: true,
                    updatedAt: true,
                },
            });

            let revokedRefreshTokens = 0;
            let cancelledNotifications = 0;
            if (roleChanged) {
                const revoked = await tx.refreshToken.updateMany({
                    where: { userId: id, revokedAt: null },
                    data: { revokedAt: new Date() },
                });
                revokedRefreshTokens = revoked.count;
            }
            if (shouldCancelNotifications) {
                const cancelled = await tx.notificationTask.updateMany({
                    where: { userId: id, status: { in: ["PENDING", "RETRY"] } },
                    data: {
                        status: "CANCELLED",
                        payload: {},
                        nextAttemptAt: null,
                        leaseToken: null,
                        leaseExpiresAt: null,
                        lastError: "管理员已禁用账号",
                    },
                });
                cancelledNotifications = cancelled.count;
            }

            return {
                type: "ok" as const,
                changed: true,
                previous,
                updated,
                roleChanged,
                revokedRefreshTokens,
                cancelledNotifications,
            };
        });

        if (outcome.type === "not_found") {
            return apiError(ErrorCode.NOT_FOUND, "用户不存在", 404);
        }
        if (outcome.type === "main_banned") {
            return apiError(ErrorCode.CONFLICT, "该账号已被主站封禁，无法在子站启用", 409);
        }

        const clientInfo = getClientInfo(request);
        await logAdminAction({
            adminId: admin.adminId,
            action: "update",
            resource: "User",
            resourceId: id,
            details: {
                previousRole: outcome.previous.role,
                newRole: outcome.updated.role,
                previousDailyTestLimit: outcome.previous.dailyTestLimit,
                newDailyTestLimit: outcome.updated.dailyTestLimit,
                dailyTestLimitCustomized: outcome.updated.dailyTestLimitCustomized,
                resetDailyTestLimit: resetDailyTestLimit === true,
                previousLocalDisabled: outcome.previous.localDisabled,
                newLocalDisabled: outcome.updated.localDisabled,
                mainStatusDisabled: outcome.updated.mainStatusDisabled,
                roleChanged: outcome.roleChanged,
                cancelledNotifications: outcome.cancelledNotifications,
                restoredFromPreviousRole: outcome.previous.previousRole || null,
            },
            ...clientInfo,
        });

        invalidateAdvisorDashboardStatsCache();
        revalidateTag("admin-stats", "max");

        // 非超管响应同样脱敏，避免通过 PATCH 返回值绕过列表 PII 保护
        const safeUser = canViewFullPII(admin.role)
            ? outcome.updated
            : {
                ...outcome.updated,
                email: maskEmail(outcome.updated.email),
                phoneNumber: maskPhone(outcome.updated.phoneNumber),
            };
        return NextResponse.json(safeUser);
    } catch (error) {
        logger.error("Admin user PATCH error:", error);
        return apiError(ErrorCode.INTERNAL_ERROR, "更新用户失败", 500);
    }
});

// DELETE /api/admin/users/[id] - Delete user
export const DELETE = requireRole(AdminRole.SUPER_ADMIN)(async (
    request: NextRequest,
    { admin, params }
) => {
    // Rate limit
    const ip = getClientIP(request);
    const limitResult = await rateLimit(`admin-user-delete-${ip}`, "default", { maxRequests: 20, windowMs: 60 * 1000 });
    if (!limitResult.success) {
        return apiError(ErrorCode.RATE_LIMITED, "请求过于频繁，请稍后再试", 429);
    }

    try {
        const { id } = await params;

        const user = await prisma.user.findUnique({ where: { id } });
        if (!user) {
            return apiError(ErrorCode.NOT_FOUND, "用户不存在", 404);
        }

        // 先写墓碑：阻止删除后用户下一次 SSO 访问自动重建为活跃账号；清理失败则回滚墓碑
        await prisma.userDeletionTombstone.upsert({
            where: { userId: id },
            create: { userId: id, deletedBy: admin.adminId },
            update: { deletedAt: new Date(), deletedBy: admin.adminId },
        });

        let purged: Awaited<ReturnType<typeof purgeUserData>>;
        try {
            // 与主站注销共用同一套物理删除口径（会话/日记/测试/反馈/AI 日志匿名化 + 头像/人脸文件）
            purged = await purgeUserData(id);
        } catch (purgeError) {
            await prisma.userDeletionTombstone.deleteMany({ where: { userId: id } }).catch(() => {});
            throw purgeError;
        }
        logger.info("[admin/users] user purged", { adminId: admin.adminId, userId: id, ...purged });

        // Log admin action
        const clientInfo = getClientInfo(request);
        await logAdminAction({
            adminId: admin.adminId,
            action: "delete",
            resource: "User",
            resourceId: id,
            // 审计详情只保留非 PII 的最小上下文，避免普通 admin 通过审计日志绕过脱敏
            details: { role: user.role, hadEmail: Boolean(user.email), hadName: Boolean(user.name) },
            ...clientInfo,
        });

        invalidateAdvisorDashboardStatsCache();
        revalidateTag("admin-stats", "max");
        return apiSuccess();
    } catch (error) {
        logger.error("Admin user DELETE error:", error);
        return apiError(ErrorCode.INTERNAL_ERROR, "删除用户失败", 500);
    }
});
