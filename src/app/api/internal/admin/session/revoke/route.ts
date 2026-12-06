import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authorizeInternalRequest } from "@/lib/internal-api";
import { logAdminAction } from "@/lib/admin-auth";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * POST /api/internal/admin/session/revoke?externalAdminId=...
 * 主站管理员登出或账号/权限变更时撤销对应测肤后台的本地会话。
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const auth = await authorizeInternalRequest(request, {
    legacy: "bearer-advisor-secret",
    rawBody,
    requireSigned: true,
    allowedProjects: ["advisor"],
  });
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  }

  const ip = getClientIP(request);
  const limit = await rateLimit(`internal-admin-session-revoke-${ip}`, "default", {
    maxRequests: 60,
    windowMs: 60_000,
  });
  if (!limit.success) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const externalAdminId = request.nextUrl.searchParams.get("externalAdminId") || "";
  if (!externalAdminId || externalAdminId.length > 128) {
    return NextResponse.json({ error: "Invalid externalAdminId" }, { status: 400 });
  }

  let reason: string | null = null;
  let operatorExternalAdminId: string | null = null;
  let eventAt = new Date();
  try {
    const parsed = JSON.parse(rawBody || "{}") as {
      reason?: unknown;
      operatorExternalAdminId?: unknown;
      eventAt?: unknown;
    };
    reason =
      typeof parsed.reason === "string" && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 100)
        : null;
    operatorExternalAdminId =
      typeof parsed.operatorExternalAdminId === "string"
        ? parsed.operatorExternalAdminId.slice(0, 128)
        : null;
    if (typeof parsed.eventAt === "string") {
      const parsedEventAt = new Date(parsed.eventAt);
      if (!Number.isNaN(parsedEventAt.getTime())) {
        eventAt = parsedEventAt;
      }
    }
  } catch {
    reason = null;
    operatorExternalAdminId = null;
  }

  try {
    const admin = await prisma.adminUser.findUnique({
      where: { externalAdminId },
      select: { id: true, sessionRevokedAt: true },
    });
    if (!admin) {
      return NextResponse.json({ success: true, data: { revoked: false } });
    }
    // 延迟重试不能把新的登录会话踢掉：只向前推进撤销水位。
    const revokeAt =
      admin.sessionRevokedAt && admin.sessionRevokedAt > eventAt
        ? admin.sessionRevokedAt
        : eventAt;
    await prisma.adminUser.update({
      where: { id: admin.id },
      data: { sessionRevokedAt: revokeAt, lastSyncedAt: new Date() },
    });
    const adminChange =
      reason !== null && reason !== "main_admin_logout";
    await logAdminAction({
      adminId: null,
      action: adminChange ? "admin_sso_admin_revoke" : "admin_sso_logout_revoke",
      resource: "AdminUser",
      resourceId: admin.id,
      details: {
        externalAdminId,
        reason: reason ?? "main_admin_logout",
        operatorExternalAdminId,
        eventAt: eventAt.toISOString(),
      },
      ip: "internal",
      userAgent: reason ?? "main-site-logout",
    });
    return NextResponse.json({ success: true, data: { revoked: true } });
  } catch (error) {
    logger.error("[internal/admin/session/revoke] failed", { error: String(error) });
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
