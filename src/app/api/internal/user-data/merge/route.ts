import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { authorizeInternalRequest } from "@/lib/internal-api";
import { logAdminAction } from "@/lib/admin-auth";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { __internal as userMergeInternals, findUserMergeConflicts } from "@/lib/user-merge";
import { isDisabledUser } from "@/lib/permissions";
import { logger } from "@/lib/logger";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

type MergeMode = "preflight" | "execute";

function jsonError(code: string, message: string, status: number) {
  return NextResponse.json(
    { success: false, error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

/**
 * POST /api/internal/user-data/merge?sourceUserId=&targetUserId=&operationId=&mode=
 * 主站管理员账户合并：先预检，再幂等执行测肤侧数据迁移。
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const auth = await authorizeInternalRequest(request, {
    legacy: "bearer-advisor-secret",
    rawBody,
    allowedProjects: ["advisor"],
  });
  if (!auth.ok) {
    return jsonError("UNAUTHORIZED", "内部鉴权失败", auth.status ?? 401);
  }
  if (auth.mode !== "signed") {
    return jsonError("SIGNED_REQUEST_REQUIRED", "该接口只接受签名请求", 401);
  }

  const ip = getClientIP(request);
  const limit = await rateLimit(`internal-user-merge-${ip}`, "default", {
    maxRequests: 30,
    windowMs: 60_000,
  });
  if (!limit.success) return jsonError("RATE_LIMITED", "请求过于频繁", 429);

  const params = request.nextUrl.searchParams;
  const sourceUserId = params.get("sourceUserId") || "";
  const targetUserId = params.get("targetUserId") || "";
  const operationId = params.get("operationId") || "";
  const modeRaw = params.get("mode") || "";
  const mode: MergeMode | null =
    modeRaw === "preflight" || modeRaw === "execute" ? modeRaw : null;
  const sourcePhone = (params.get("sourcePhone") || "").trim();
  const targetPhone = (params.get("targetPhone") || "").trim();

  if (
    !sourceUserId ||
    !targetUserId ||
    !operationId ||
    sourceUserId.length > 128 ||
    targetUserId.length > 128 ||
    operationId.length > 128 ||
    sourcePhone.length > 32 ||
    targetPhone.length > 32 ||
    !mode
  ) {
    return jsonError("INVALID_PARAMS", "合并参数无效", 400);
  }
  if (sourceUserId === targetUserId) {
    return jsonError("INVALID_PARAMS", "源账户与目标账户不能相同", 400);
  }

  try {
    // 兼容 SSO 前的本地历史账号：主站 userId 与历史 Skin User.id 不一致时，
    // 允许用主站受信任的手机号定位源账号（手机号随内部签名请求传入）。
    const [sourceById, target, targetByPhone] = await Promise.all([
      prisma.user.findUnique({
        where: { id: sourceUserId },
        select: { id: true, role: true },
      }),
      prisma.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, role: true },
      }),
      targetPhone
        ? prisma.user.findUnique({
            where: { phoneNumber: targetPhone },
            select: { id: true, role: true },
          })
        : Promise.resolve(null),
    ]);
    const sourceByPhone =
      !sourceById && sourcePhone
        ? await prisma.user.findUnique({
            where: { phoneNumber: sourcePhone },
            select: { id: true, role: true },
          })
        : null;
    const source = sourceById ?? sourceByPhone;

    if (targetByPhone && targetByPhone.id !== targetUserId) {
      return jsonError(
        "TARGET_ID_MISMATCH",
        "测肤侧目标手机号已绑定其他本地账号，需先完成身份映射",
        409
      );
    }

    if (mode === "preflight") {
      // 源账户不存在（从未使用过测肤，或上一次合并已删除源账户）不是冲突：
      // 执行阶段会 no-op 或返回幂等结果。主站不能因此阻断整个账户合并。
      if (!source) {
        return NextResponse.json({
          success: true,
          canMerge: true,
          alreadyMerged: target !== null,
          message: "测肤侧源账户不存在，无需迁移",
        });
      }
      if (isDisabledUser(source.role)) {
        return NextResponse.json({
          success: true,
          canMerge: false,
          message: "测肤侧源账户已被禁用，拒绝合并",
        });
      }
      if (target && isDisabledUser(target.role)) {
        return NextResponse.json({
          success: true,
          canMerge: false,
          message: "测肤侧目标账户已被禁用，拒绝合并",
        });
      }
      const conflicts = await findUserMergeConflicts(source.id, targetUserId);
      if (conflicts.length > 0) {
        return NextResponse.json({
          success: true,
          canMerge: false,
          message: conflicts[0]?.message || "测肤侧存在合并冲突",
          conflicts,
        });
      }
      return NextResponse.json({
        success: true,
        canMerge: true,
        message: target ? "测肤侧账户可合并" : "测肤侧目标账户将在执行时创建",
      });
    }

    const existing = await prisma.mergeOperation.findUnique({
      where: { operationId },
    });
    // operationId 是幂等键，必须绑定同一对账户；复用旧 operationId 不能返回别人的合并结果
    if (
      existing &&
      (existing.sourceUserId !== sourceUserId || existing.targetUserId !== targetUserId)
    ) {
      return jsonError(
        "MERGE_OPERATION_CONFLICT",
        "operationId 已绑定其他账户，请使用新的 operationId",
        409
      );
    }
    if (existing?.status === "COMPLETED") {
      return NextResponse.json({
        success: true,
        data: { operationId, merged: false, duplicated: true, result: existing.result },
      });
    }
    const staleBefore = new Date(Date.now() - 5 * 60 * 1000);
    const staleRunning =
      existing?.status === "RUNNING" && existing.updatedAt < staleBefore;
    if (existing?.status === "RUNNING" && !staleRunning) {
      return jsonError("MERGE_IN_PROGRESS", "账户合并正在执行，请稍后重试", 409);
    }

    // 原子抢占执行权：并发 execute 只能有一个进入合并流程
    let claimed = false;
    if (!existing) {
      try {
        await prisma.mergeOperation.create({
          data: {
            operationId,
            sourceUserId,
            targetUserId,
            status: "RUNNING",
          },
        });
        claimed = true;
      } catch (claimError) {
        if ((claimError as { code?: string }).code !== "P2002") throw claimError;
      }
    } else {
      const claimedResult = await prisma.mergeOperation.updateMany({
        where: {
          operationId,
          OR: [
            { status: "FAILED" },
            { status: "RUNNING", updatedAt: { lt: staleBefore } },
          ],
        },
        data: {
          status: "RUNNING",
          result: Prisma.DbNull,
        },
      });
      claimed = claimedResult.count === 1;
    }
    if (!claimed) {
      return jsonError("MERGE_IN_PROGRESS", "账户合并正在执行，请稍后重试", 409);
    }

    if (!source) {
      await prisma.mergeOperation.update({
        where: { operationId },
        data: {
          status: "COMPLETED",
          result: { noop: true, reason: "source_missing" },
        },
      });
      return NextResponse.json({
        success: true,
        data: { operationId, merged: false, noop: true, reason: "source_missing" },
      });
    }
    if (isDisabledUser(source.role)) {
      await prisma.mergeOperation.update({
        where: { operationId },
        data: { status: "FAILED", result: { reason: "source_disabled" } },
      }).catch(() => {});
      return jsonError("SOURCE_DISABLED", "测肤侧源账户已被禁用，拒绝合并", 409);
    }
    if (target && isDisabledUser(target.role)) {
      await prisma.mergeOperation.update({
        where: { operationId },
        data: { status: "FAILED", result: { reason: "target_disabled" } },
      }).catch(() => {});
      return jsonError("TARGET_DISABLED", "测肤侧目标账户已被禁用，拒绝合并", 409);
    }

    try {
      if (!target) {
        await prisma.user.create({
          data: { id: targetUserId, phoneNumber: null },
        });
      }
      await userMergeInternals.mergeUserData(source.id, targetUserId);
      await prisma.mergeOperation.update({
        where: { operationId },
        data: {
          status: "COMPLETED",
          result: { merged: true },
        },
      });
      await logAdminAction({
        adminId: null,
        action: "account_merge",
        resource: "User",
        resourceId: targetUserId,
        details: {
          operationId,
          sourceUserId,
          targetUserId,
          skinSourceUserId: source.id,
          source: "main",
        },
        ip: "internal",
        userAgent: "main-site-account-merge",
      });
      return NextResponse.json({
        success: true,
        data: { operationId, merged: true },
      });
    } catch (error) {
      await prisma.mergeOperation.update({
        where: { operationId },
        data: { status: "FAILED", result: { error: String(error) } },
      }).catch(() => {});
      throw error;
    }
  } catch (error) {
    logger.error("[internal/user-data/merge] failed", { error: String(error) });
    return jsonError("INTERNAL_ERROR", "账户合并失败", 500);
  }
}

