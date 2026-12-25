import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/sso-auth";
import { resolveOfficialAccessToken, OFFICIAL_BASE_URL } from "@/lib/account-bff";
import { rateLimit } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";
import { buildDevMembership, isDevPreviewUser } from "@/lib/dev-preview";

const OFFICIAL_MEMBERSHIP_TIMEOUT_MS = 8000;

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

async function syncLocalMembership(
    userId: string,
    data: Record<string, unknown>
): Promise<void> {
    const updateData: {
        membershipLevel?: string;
        totalSpent?: number;
        accountCreatedAt?: Date | null;
    } = {};
    if (typeof data.membershipLevel === "string" && data.membershipLevel) {
        updateData.membershipLevel = data.membershipLevel;
    }
    if (typeof data.totalSpent === "number" && Number.isFinite(data.totalSpent)) {
        updateData.totalSpent = Math.max(0, Math.floor(data.totalSpent));
    }
    if (typeof data.accountCreatedAt === "string") {
        const parsed = new Date(data.accountCreatedAt);
        if (!Number.isNaN(parsed.getTime())) updateData.accountCreatedAt = parsed;
    }
    if (Object.keys(updateData).length === 0) return;
    try {
        await prisma.user.updateMany({ where: { id: userId }, data: updateData });
    } catch (err) {
        logger.warn("[account/membership] 本地会员缓存回写失败", { userId, error: String(err) });
    }
}

// GET: 代理官网 GET /api/oauth/membership（Bearer 转发），原样透传且不缓存，
// 避免多实例进程内缓存不一致或兑换/补录后读到旧等级。
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user) {
        return NextResponse.json({ error: "unauthorized", message: "请先登录" }, { status: 401 });
    }

    if (isDevPreviewUser(user)) {
        return NextResponse.json(
            buildDevMembership({ id: user.id, phone: user.phone, name: user.name, membershipLevel: user.membershipLevel, totalSpent: user.totalSpent }),
            { headers: NO_STORE_HEADERS }
        );
    }

    // 按用户限流：回源走同一出口 IP，防单个用户耗尽全站共享的官网配额
    const limit = await rateLimit(`account:${user.id}`, "default", { maxRequests: 60, windowMs: 60_000 });
    if (!limit.success) {
        return NextResponse.json({ error: "rate_limited", message: "请求过于频繁，请稍后再试" }, { status: 429 });
    }

    const token = await resolveOfficialAccessToken(req, user.id);
    if (!token) {
        return NextResponse.json({ error: "unauthorized", message: "登录已过期，请重新登录" }, { status: 401 });
    }

    let res: Response;
    try {
        res = await fetch(`${OFFICIAL_BASE_URL}/api/oauth/membership`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
            signal: AbortSignal.timeout(OFFICIAL_MEMBERSHIP_TIMEOUT_MS),
        });
    } catch (err) {
        logger.warn("[account/membership] 官网不可达", { error: String(err) });
        return NextResponse.json({ error: "upstream_error", message: "官网服务连接失败，请稍后再试" }, { status: 502 });
    }

    if (res.status === 401) {
        return NextResponse.json({ error: "unauthorized", message: "登录已过期，请重新登录" }, { status: 401 });
    }

    const data = await res.json().catch(() => null);

    if (!res.ok) {
        // 保留官网状态码与错误码（如 403 insufficient_scope / account_disabled），
        // 不再统一折叠成 502——否则 scope 缺失等问题会被"官网服务暂时不可用"掩盖，排障困难
        const body = (data ?? {}) as { error?: string; error_description?: string };
        const code = body.error ? body.error.toUpperCase() : "UPSTREAM_ERROR";
        logger.warn("[account/membership] 官网响应异常", { status: res.status, code });
        return NextResponse.json(
            { error: code, message: body.error_description || "官网服务暂时不可用，请稍后再试" },
            { status: res.status }
        );
    }
    if (!data || typeof data !== "object") {
        return NextResponse.json({ error: "upstream_error", message: "官网服务暂时不可用，请稍后再试" }, { status: 502 });
    }

    await syncLocalMembership(user.id, data as Record<string, unknown>);
    return NextResponse.json(data, { headers: NO_STORE_HEADERS });
}
