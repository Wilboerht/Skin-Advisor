import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import prisma from "@/lib/prisma";
import {
  AdminSsoError,
  fetchMainAdminStatuses,
  getAdminSsoConfig,
  type MainAdminStatus,
} from "@/lib/admin-sso";
import { logAdminAction } from "@/lib/admin-auth";
import { logger } from "@/lib/logger";

export const maxDuration = 60;

const BATCH_SIZE = 100;

function authorized(request: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;
  const authHeader = request.headers.get("authorization") || "";
  const expected = `Bearer ${cronSecret}`;
  const providedBuf = Buffer.from(authHeader);
  const expectedBuf = Buffer.from(expected);
  return (
    providedBuf.length === expectedBuf.length &&
    providedBuf.length > 0 &&
    timingSafeEqual(providedBuf, expectedBuf)
  );
}

/**
 * 主站允许邮箱复用：旧影子被删除后必须释放 email，否则新管理员登录会
 * 撞 `EMAIL_CONFLICT`。只释放 inactive 行；active 行仍然拒绝覆盖。
 */
async function releaseInactiveEmail(
  email: string,
  keepId: string
): Promise<boolean> {
  if (!email) return true;
  const conflict = await prisma.adminUser.findFirst({
    where: {
      id: { not: keepId },
      email: { equals: email, mode: "insensitive" },
    },
    select: { id: true, active: true },
  });
  if (!conflict) return true;
  if (conflict.active) return false;
  await prisma.adminUser.update({
    where: { id: conflict.id },
    data: { email: null },
  });
  return true;
}

function localRoleFromStatus(status: MainAdminStatus): "super_admin" | "admin" | null {
  const permissions = Array.isArray(status.permissions) ? status.permissions : [];
  if (status.advisorRole === "super_admin" && (status.role === "owner" || permissions.includes("advisor:admin"))) {
    return "super_admin";
  }
  if (status.advisorRole === "admin" && permissions.includes("advisor:access")) {
    return "admin";
  }
  return null;
}

// GET /api/cron/admin-sso-sync
// 每 5 分钟同步主站管理员状态/角色/权限版本；禁用/改权后撤销子站会话。
export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (process.env.ADMIN_SSO_ENABLED !== "true") {
    return NextResponse.json({ success: true, skipped: true, reason: "sso_disabled" });
  }

  let config: ReturnType<typeof getAdminSsoConfig>;
  try {
    config = getAdminSsoConfig();
  } catch (error) {
    logger.error("[AdminSSOSync] 配置缺失", { error: String(error) });
    return NextResponse.json(
      { success: false, error: "Admin SSO is not configured" },
      { status: 500 }
    );
  }

  const shadowAdmins = await prisma.adminUser.findMany({
    where: { authSource: "sso", externalAdminId: { not: null } },
    select: {
      id: true,
      externalAdminId: true,
      externalTokenVersion: true,
      externalRole: true,
      role: true,
      active: true,
      email: true,
      name: true,
      mainTotpEnabled: true,
    },
    orderBy: { id: "asc" },
  });

  if (shadowAdmins.length === 0) {
    return NextResponse.json({ success: true, updated: 0, revoked: 0 });
  }

  let updated = 0;
  let revoked = 0;
  const now = new Date();

  try {
    for (let offset = 0; offset < shadowAdmins.length; offset += BATCH_SIZE) {
      const batch = shadowAdmins.slice(offset, offset + BATCH_SIZE);
      const ids = batch
        .map((admin) => admin.externalAdminId)
        .filter((id): id is string => Boolean(id));
      const statuses = await fetchMainAdminStatuses(ids, config);
      const statusById = new Map(statuses.map((status) => [status.id, status]));

      for (const shadow of batch) {
        const status = shadow.externalAdminId
          ? statusById.get(shadow.externalAdminId)
          : undefined;

        if (
          !status ||
          status.status !== "ACTIVE" ||
          status.deletedAt ||
          !status.advisorRole
        ) {
          if (shadow.active) {
            await prisma.adminUser.update({
              where: { id: shadow.id },
              data: {
                active: false,
                email: null,
                sessionRevokedAt: now,
                lastSyncedAt: now,
              },
            });
            revoked += 1;
            await logAdminAction({
              adminId: null,
              action: "admin_sso_sync_revoke",
              resource: "AdminUser",
              resourceId: shadow.id,
              details: {
                reason: !status ? "not_found" : "inactive_or_no_access",
                externalAdminId: shadow.externalAdminId,
              },
              ip: "cron",
              userAgent: "admin-sso-sync",
            });
          } else {
            await prisma.adminUser.update({
              where: { id: shadow.id },
              data: {
                lastSyncedAt: now,
                ...(shadow.email ? { email: null } : {}),
              },
            });
          }
          continue;
        }

        const localRole = localRoleFromStatus(status);
        if (!localRole) {
          if (shadow.active) {
            await prisma.adminUser.update({
              where: { id: shadow.id },
              data: {
                active: false,
                email: null,
                sessionRevokedAt: now,
                lastSyncedAt: now,
              },
            });
            revoked += 1;
          }
          continue;
        }

        const versionMissing = shadow.externalTokenVersion === null;
        const versionChanged =
          shadow.externalTokenVersion !== null &&
          shadow.externalTokenVersion !== status.ver;
        // 主站邮箱可能被复用：先释放指向同一邮箱的 inactive 旧影子。
        // active 冲突不覆盖，保留旧值并记录日志，避免唯一约束导致整轮同步失败。
        const emailAllowed = await releaseInactiveEmail(status.email, shadow.id);
        if (!emailAllowed) {
          logger.warn("[AdminSSOSync] 邮箱被其他 active 影子占用，跳过邮箱更新", {
            adminId: shadow.id,
            email: status.email,
          });
        }
        const nextEmail = emailAllowed ? status.email : shadow.email;
        // active=false 但主站已重新启用时也要恢复；versionMissing 时先补写版本，
        // 避免影子账号永远停留在 null 导致后续版本变化检测失效。
        const roleChanged =
          shadow.role !== localRole ||
          shadow.externalRole !== status.role ||
          shadow.mainTotpEnabled !== status.totpEnabled ||
          shadow.email !== nextEmail ||
          shadow.name !== status.name ||
          versionMissing ||
          !shadow.active;

        if (versionChanged) {
          await prisma.adminUser.update({
            where: { id: shadow.id },
            data: {
              role: localRole,
              email: nextEmail,
              name: status.name,
              externalRole: status.role,
              externalTokenVersion: status.ver,
              mainTotpEnabled: status.totpEnabled,
              active: true,
              sessionRevokedAt: now,
              lastSyncedAt: now,
            },
          });
          revoked += 1;
          updated += 1;
          await logAdminAction({
            adminId: null,
            action: "admin_sso_sync_revoke",
            resource: "AdminUser",
            resourceId: shadow.id,
            details: {
              reason: "token_version_changed",
              externalAdminId: shadow.externalAdminId,
              role: localRole,
            },
            ip: "cron",
            userAgent: "admin-sso-sync",
          });
        } else if (roleChanged) {
          await prisma.adminUser.update({
            where: { id: shadow.id },
            data: {
              role: localRole,
              email: nextEmail,
              name: status.name,
              externalRole: status.role,
              externalTokenVersion: status.ver,
              mainTotpEnabled: status.totpEnabled,
              active: true,
              lastSyncedAt: now,
            },
          });
          updated += 1;
          await logAdminAction({
            adminId: null,
            action: "admin_sso_sync_update",
            resource: "AdminUser",
            resourceId: shadow.id,
            details: {
              externalAdminId: shadow.externalAdminId,
              role: localRole,
              mainRole: status.role,
            },
            ip: "cron",
            userAgent: "admin-sso-sync",
          });
        } else {
          await prisma.adminUser.update({
            where: { id: shadow.id },
            data: { lastSyncedAt: now },
          });
        }
      }
    }
  } catch (error) {
    if (error instanceof AdminSsoError) {
      logger.error("[AdminSSOSync] 主站状态接口失败", {
        code: error.code,
        message: error.message,
      });
      return NextResponse.json(
        { success: false, error: "主站状态同步失败", code: error.code },
        { status: 502 }
      );
    }
    logger.error("[AdminSSOSync] sync failed", { error: String(error) });
    return NextResponse.json(
      { success: false, error: "同步失败" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    success: true,
    checked: shadowAdmins.length,
    updated,
    revoked,
  });
}
