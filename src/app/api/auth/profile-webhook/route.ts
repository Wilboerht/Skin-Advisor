import { NextRequest, NextResponse } from "next/server";
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from "jose";
import prisma from "@/lib/prisma";
import { normalizeSsoAvatarUrl, SSO_BASE_URL } from "@/lib/sso-auth";
import { SSO_SERVER_BASE_URL } from "@/lib/sso-config";
import { logger } from "@/lib/logger";
import { consumeOnce, exists } from "@/lib/distributed-state";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { readJsonWithLimit } from "@/lib/http-body";
import { clearPendingPhone, storePendingPhone } from "@/lib/pending-phone-sync";

/**
 * 主站资料/会员变更 Webhook（服务端到服务端，无浏览器 Cookie）
 *
 * 主站（nihplod.cn，OIDC Provider）在用户资料或会员信息变更时推送：
 *   POST /api/auth/profile-webhook
 *   Body: { "event_token": "<RS256 JWT>" }
 *
 * event_token claims（与主站约定）：
 *   type: "profile_event"，iss = 主站 base url，aud = 本站 client_id，
 *   sub = 本站 User.id，exp ≤ 5 分钟，
 *   profile?: { nickname, avatar, birthday, gender }（gender 三态：缺省键=不动，
 *   null=主站明确未设置则清除本地值，male/female=设定值；旧版主站无此字段，保持兼容），
 *   membership?: { level, totalSpent }（纯资料变更时可能缺省）
 *
 * 安全说明：
 * - membershipLevel / totalSpent 决定测肤四档配额（银卡加赠等），属于权限数据，
 *   必须通过主站 JWKS 验签 + iss/aud/exp 校验后才可信，绝不信任未验签的请求体。
 * - 若主站未配置 RS256 而降级为 HS256 签名，本站没有对应密钥，
 *   无法验证真伪，直接拒绝（401）并记日志，等待主站修复配置后重试。
 */

const SSO_ISSUER = SSO_BASE_URL.replace(/\/+$/, "");
const SSO_CLIENT_ID = process.env.NEXT_PUBLIC_SSO_CLIENT_ID;
const PROFILE_EVENT_TYPE = "profile_event";
// 允许的主站事件 audience：除本站 Web 客户端外，小程序直登（wechat-mp-skin）也需同步资料/会员
const EXTRA_WEBHOOK_AUDIENCES = (process.env.PROFILE_WEBHOOK_ALLOWED_AUDIENCES || "wechat-mp-skin")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
const ALLOWED_WEBHOOK_AUDIENCES = [SSO_CLIENT_ID, ...EXTRA_WEBHOOK_AUDIENCES].filter(
    (value): value is string => Boolean(value)
);

// JWKS 首次拉取后由 jose 内部缓存（含自动刷新），无需自行实现缓存。
// JWKS 拉取是服务器间调用：走内网地址（若配置）；issuer 校验仍用公网地址
//（event_token 的 iss 按公网 origin 签发）
const jwks = createRemoteJWKSet(new URL(`${SSO_SERVER_BASE_URL}/api/oauth/jwks`));

/**
 * jti 分布式防重放：
 * - 已成功处理且在有效期内的 jti 再次到达即拒绝
 * - 仅在事件处理成功后登记——处理失败（返回 500）时主站会用同一 token 重投
 * - 多实例通过 Redis 共享状态；单实例回落内存
 */
async function hasSeenJti(jti: string): Promise<boolean> {
    return exists("profile-webhook-jti", jti);
}

async function markJtiSeen(jti: string, expiresAtMs: number): Promise<void> {
    const ttlMs = Math.max(60_000, expiresAtMs - Date.now());
    await consumeOnce("profile-webhook-jti", jti, ttlMs);
}

/** 验签失败 / claims 不符的统一响应（不区分具体原因，避免泄露校验细节） */
function unauthorized(reason: string, context?: Record<string, unknown>) {
    logger.warn(`[profile-webhook] 拒绝事件 token: ${reason}`, context);
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export async function POST(request: NextRequest) {
    // ---------- 解析请求体 ----------
    const ip = getClientIP(request);
    const limit = await rateLimit(`profile-webhook-ip-${ip}`, "default", {
        maxRequests: 60,
        windowMs: 60 * 1000,
    });
    if (!limit.success) {
        return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    const parsedBody = await readJsonWithLimit<Record<string, unknown>>(request, 16 * 1024);
    if (!parsedBody.ok) {
        return NextResponse.json(
            { error: parsedBody.reason === "too_large" ? "Payload Too Large" : "Invalid JSON body" },
            { status: parsedBody.reason === "too_large" ? 413 : 400 }
        );
    }
    const body = parsedBody.data;
    if (typeof body?.event_token !== "string" || !body.event_token) {
        return NextResponse.json({ error: "Missing event_token" }, { status: 400 });
    }
    const eventToken = body.event_token;

    // ---------- 验签（签名 + iss + aud + exp 由 jwtVerify 一并校验） ----------
    // 主站降级为 HS256 时本站无共享密钥，直接拒绝（jwtVerify 也会失败，此处提前给出明确日志）
    let alg: string | undefined;
    try {
        alg = decodeProtectedHeader(eventToken).alg;
    } catch {
        return unauthorized("token 格式非法，无法解析 header");
    }
    if (alg !== "RS256") {
        return unauthorized(`非 RS256 签名（alg=${alg}），主站可能未配置 RS256 密钥对`);
    }
    if (!SSO_CLIENT_ID) {
        logger.error("[profile-webhook] NEXT_PUBLIC_SSO_CLIENT_ID 未配置");
        return NextResponse.json({ error: "Server Configuration Error" }, { status: 500 });
    }

    let payload;
    try {
        ({ payload } = await jwtVerify(eventToken, jwks, {
            issuer: SSO_ISSUER,
            audience: ALLOWED_WEBHOOK_AUDIENCES,
            // 主站 event_token exp=5min：maxTokenAge 仅 5 分钟窗口真正生效
            //（iat 距今超过窗口即拒绝），clockTolerance 容忍两端时钟偏差
            maxTokenAge: "5m",
            clockTolerance: 60,
        }));
    } catch (error) {
        return unauthorized("验签失败", { error: String(error) });
    }

    // ---------- claims 校验 ----------
    if (payload.type !== PROFILE_EVENT_TYPE) {
        return unauthorized(`type 不符: ${String(payload.type)}`);
    }
    const userId = payload.sub;
    if (!userId) {
        return unauthorized("缺少 sub");
    }
    const events = payload.events as Record<string, unknown> | undefined;
    if (!events || !events["https://nihplod.cn/event/profile_update"]) {
        return unauthorized("缺少 profile_update event");
    }

    // jti 防重放：已成功处理过的 event_token 重复投递直接拒绝。
    // 处理失败（下方返回 500）的 token 不登记，主站可用同一 token 合法重投
    const jti = typeof payload.jti === "string" ? payload.jti : "";
    if (!jti) {
        return unauthorized("缺少 jti");
    }
    if (await hasSeenJti(jti)) {
        return unauthorized("jti 重放", { jti });
    }
    const jtiExpiresAt = (typeof payload.exp === "number" ? payload.exp * 1000 : Date.now()) + 60_000;
    // 优先使用主站保留的原始事件时间 event_at，其次才回退 iat（重投重新签发 iat 时防止旧事件覆盖新资料）
    const eventAtSeconds =
        typeof payload.event_at === "number" && Number.isFinite(payload.event_at)
            ? payload.event_at
            : typeof payload.iat === "number" && Number.isFinite(payload.iat)
              ? payload.iat
              : Date.now() / 1000;
    const eventAt = new Date(eventAtSeconds * 1000);

    // ---------- 更新本地用户 ----------
    // membershipLevel/totalSpent 来自验签后的 token，是除 userinfo 回源外
    // 唯一可信的会员数据写入口（见 src/lib/sso-auth.ts SsoProfileClaims 注释）
    try {
        const profile = (payload.profile ?? {}) as Record<string, unknown>;
        const membership = payload.membership as Record<string, unknown> | undefined;

        const data: Record<string, unknown> = {};

        // nickname 三态：键存在时允许显式 null 清除；空字符串也视为清除。
        if ("nickname" in profile) {
            data.name =
                typeof profile.nickname === "string" && profile.nickname
                    ? profile.nickname
                    : null;
        }
        // gender 三态（与 sso-auth.ts 口径一致）：键存在才处理——
        // male/female 设定；null 或其他值视为主站明确未设置，清除本地值；
        // 旧版 payload 无 gender 键时不触碰本地值（向后兼容）
        if ("gender" in profile) {
            data.gender = profile.gender === "male" || profile.gender === "female" ? profile.gender : null;
        }
        if ("avatar" in profile) {
            const avatarUrl = normalizeSsoAvatarUrl(
                typeof profile.avatar === "string" ? profile.avatar : undefined
            );
            data.avatarUrl = avatarUrl ?? null;
        }
        if ("birthday" in profile) {
            data.birthday =
                typeof profile.birthday === "string" && profile.birthday.trim()
                    ? profile.birthday
                    : null;
        }
        // 受信任服务端 webhook 携带的真实手机号（需 scope 含 phone/phone:write）：仅用于账号匹配/安全撤销，不对外展示
        if (typeof profile.phone === "string" && /^1[3-9]\d{9}$/.test(profile.phone)) {
            const phoneConflict = await prisma.user.findFirst({
                where: { phoneNumber: profile.phone, id: { not: userId } },
                select: { id: true },
            });
            if (phoneConflict) {
                // phoneNumber 唯一约束：已被另一本地账号占用时跳过手机号字段，避免整条资料/会员更新失败并触发主站无意义重投
                logger.warn("[profile-webhook] 手机号已被其他本地账号占用，跳过手机号同步", { userId });
            } else {
                data.phoneNumber = profile.phone;
            }
        }

        // membership 为可选字段：纯资料变更事件不携带，此时不动会员字段。
        // profileSyncedAt 只表示会员数据回源时间，纯资料事件不能推进它，
        // 否则会错误抑制后续 6 小时用户信息回源。
        if (membership && typeof membership === "object") {
            data.profileSyncedAt = new Date();
            if (typeof membership.level === "string" && membership.level) {
                data.membershipLevel = membership.level;
            }
            // totalSpent 仅接受有限 number，负值/小数兜底收敛（与 sso-auth 口径一致）
            if (typeof membership.totalSpent === "number" && Number.isFinite(membership.totalSpent)) {
                data.totalSpent = Math.max(0, Math.floor(membership.totalSpent));
            }
        }

        // updateMany 而非 update：用户可能尚未登录过子站（本地无记录），此时空操作返回 200，
        // 让主站视为投递成功（用户首次登录时会通过 userinfo 回源拿到最新资料）。
        // 同时用 lastProfileEventAt 防乱序：旧事件（iat 更早）重试晚到时不覆盖新数据。
        data.lastProfileEventAt = eventAt;
        const result = await prisma.user.updateMany({
            where: {
                id: userId,
                OR: [
                    { lastProfileEventAt: null },
                    { lastProfileEventAt: { lte: eventAt } },
                ],
            },
            data,
        });
        await markJtiSeen(jti, jtiExpiresAt);
        if (result.count === 0) {
            // 首次小程序登录等场景：webhook 可能早于本地用户创建，暂存真实手机号待首登建号时回填
            if (typeof data.phoneNumber === "string") {
                await storePendingPhone(userId, data.phoneNumber);
            }
            logger.info("[profile-webhook] 本地无此用户或事件已过期，跳过更新", {
                userId,
                storedPendingPhone: typeof data.phoneNumber === "string",
            });
        } else {
            if (typeof data.phoneNumber === "string") {
                await clearPendingPhone(userId);
            }
            logger.info("[profile-webhook] 用户资料已同步", {
                userId,
                hasMembership: Boolean(membership),
            });
        }
        return NextResponse.json({ ok: true });
    } catch (error) {
        // 返回 500 让主站按失败重试，避免资料静默丢失
        logger.error("[profile-webhook] 更新用户失败", { userId, error: String(error) });
        return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
}
