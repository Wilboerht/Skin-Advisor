import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { authorizeInternalRequest } from "@/lib/internal-api";
import { isDisabledUser } from "@/lib/permissions";
import { logger } from "@/lib/logger";

/**
 * 内部接口：校验某 sessionId 是否属于指定手机号用户的可见测肤历史。
 * 仅供 NIHPLOD 商城服务端调用。
 * 鉴权：优先 HMAC 签名（X-Internal-API-*），过渡期兼容旧版 x-internal-key。
 * 轻量 count 查询，不受 mp-skin 分页上限约束，任意历史深度均可校验。
 */

const PHONE_RE = /^1[3-9]\d{9}$/;
const USER_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const SESSION_ID_RE = /^[0-9A-Za-z-]{8,128}$/;

export async function GET(request: NextRequest) {
    const auth = await authorizeInternalRequest(request, {
        legacy: "x-internal-key",
        requireSigned: true,
        allowedProjects: ["advisor", "mall"],
    });
    if (!auth.ok) {
        return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
    }

    const userIdParam = request.nextUrl.searchParams.get("userId") || "";
    const phone = request.nextUrl.searchParams.get("phone") || "";
    const sessionId = request.nextUrl.searchParams.get("sessionId") || "";
    if (
        (userIdParam ? !USER_ID_RE.test(userIdParam) : !PHONE_RE.test(phone)) ||
        !SESSION_ID_RE.test(sessionId)
    ) {
        return NextResponse.json({ error: "Invalid params" }, { status: 400 });
    }
    const subjectKey = userIdParam || phone;

    // 限流分两层：
    // 1. IP 级桶（600/min）：主站 BFF 经 127.0.0.1 调用时无转发头，所有用户共享 "unknown" 桶，
    //    不能用 30/min 的严格值，否则高并发时会把全站报告归属校验打满并静默丢弃报告上下文；
    // 2. 手机号/用户级桶（30/min），防止针对单一账号暴力枚举 sessionId。
    const ip = getClientIP(request);
    const ipLimitResult = await rateLimit(`internal-session-ownership-ip-${ip}`, "default", { maxRequests: 600, windowMs: 60 * 1000 });
    if (!ipLimitResult.success) {
        logger.warn("internal session-ownership ip rate limited", { ip });
        return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }
    const phoneLimitResult = await rateLimit(`internal-session-ownership-phone-${subjectKey}`, "advisor");
    if (!phoneLimitResult.success) {
        logger.warn("internal session-ownership subject rate limited", {
            phonePrefix: phone ? phone.slice(0, 3) : undefined,
            hasUserId: Boolean(userIdParam),
        });
        return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    try {
        const user = userIdParam
            ? await prisma.user.findUnique({
                  where: { id: userIdParam },
                  select: { id: true, role: true },
              })
            : await prisma.user.findUnique({
                  where: { phoneNumber: phone },
                  select: { id: true, role: true },
              });

        if (!user) {
            return NextResponse.json({ owned: false });
        }
        // 子站账号被禁用：商城侧会话归属校验按未归属处理
        if (isDisabledUser(user.role)) {
            return NextResponse.json({ owned: false, disabled: true });
        }

        const count = await prisma.advisorSession.count({
            where: {
                userId: user.id,
                sessionId,
                completedAt: { not: null },
                archivedAt: null, // 冷层归档摘要对用户不可见
            },
        });

        return NextResponse.json({ owned: count > 0 });
    } catch (error) {
        logger.error("session-ownership failed", { error: String(error) });
        return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
}
