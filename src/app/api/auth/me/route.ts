import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifySsoAccessToken, getAccessToken, getIdTokenProfileClaims, fetchSsoUserinfo, upsertLocalUser, getLocalSessionDbUser, isLocalUserDisabled, isAccessTokenRevoked, normalizeSsoAvatarUrl, REFRESH_TOKEN_COOKIE, ACCESS_TOKEN_COOKIE, ID_TOKEN_COOKIE, refreshSsoTokensSingleFlight, assertSsoRotationCurrent } from "@/lib/sso-auth";
import { rotateLocalSession, assertLocalRotationCurrent, applyLocalSessionCookies, AUTH_REFRESH_COOKIE_NAME } from "@/lib/auth";
import { verifyRefreshToken } from "@/lib/auth-config";
import { SSO_INSECURE_LOCAL_DEV } from "@/lib/sso-config";
import { apiError } from "@/lib/api-response";
import { ErrorCode } from "@/lib/error-codes";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { isDisabledUser } from "@/lib/permissions";

export async function GET(req: NextRequest) {
    const ip = getClientIP(req);
    const limit = await rateLimit(`me-get-ip-${ip}`, "default", { maxRequests: 30, windowMs: 60 * 1000 });
    if (!limit.success) {
        return apiError(ErrorCode.RATE_LIMITED, "请求过于频繁，请稍后再试", 429);
    }

    const token = await getAccessToken(req);
    // 先检查登出撤销黑名单，再验证 access token。
    let payload = token && !(await isAccessTokenRevoked(token)) ? await verifySsoAccessToken(token) : null;

    // access_token（15 分钟）过期后，用 refresh_token 静默轮换，避免页面停留期间掉登录态
    // 单飞：并发 /api/auth/me 共享同一次轮换，避免一次性 refresh_token 互相踩踏
    let refreshed: Awaited<ReturnType<typeof refreshSsoTokensSingleFlight>> = null;
    if (!payload?.sub) {
        const cookieStore = await cookies();
        const refreshToken = cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;
        if (refreshToken) {
            refreshed = await refreshSsoTokensSingleFlight(refreshToken);
            if (refreshed && !(await assertSsoRotationCurrent(refreshToken, refreshed))) {
                refreshed = null;
            }
            if (refreshed && !(await isAccessTokenRevoked(refreshed.access_token))) {
                payload = await verifySsoAccessToken(refreshed.access_token);
            }
        }
    }

    if (!payload?.sub) {
        // 微信登录兜底：主站微信 exchange 流程不在主站域种 SSO 会话 Cookie，
        // 微信用户仅持有本地 JWT（__Host-auth_token）。此处按本地会话返回用户，
        // 保证前端显示已登录；tokenVersion 比对与禁用检查在 getLocalSessionDbUser 内完成
        const localUser = await getLocalSessionDbUser();
        if (!localUser) {
            // 本地 access token（30 分钟）已过期：用本地 refresh token 静默轮换。
            // 没有这条链路，微信用户每 30 分钟就会被前端当成未登录。
            const cookieStore = await cookies();
            const localRefreshToken = cookieStore.get(AUTH_REFRESH_COOKIE_NAME)?.value;
            if (localRefreshToken) {
                const rotated = await rotateLocalSession(localRefreshToken);
                if (rotated && !(await assertLocalRotationCurrent(localRefreshToken, rotated))) {
                    return NextResponse.json({ user: null });
                }
                if (rotated) {
                    const response = NextResponse.json({
                        user: {
                            id: rotated.user.id,
                            phone: rotated.user.phone || null,
                            name: rotated.user.name || "",
                            avatar: normalizeSsoAvatarUrl(rotated.user.avatar) ?? null,
                            membershipLevel: rotated.user.membershipLevel || null,
                            totalSpent: rotated.user.totalSpent ?? null,
                            gender: rotated.user.gender ?? null,
                            role: rotated.user.role || "user",
                        },
                    });
                    applyLocalSessionCookies(response, rotated.issued, !SSO_INSECURE_LOCAL_DEV);
                    return response;
                }
                if (localRefreshToken) {
                    try {
                        const localPayload = await verifyRefreshToken(localRefreshToken);
                        const localSub = typeof localPayload?.sub === "string" ? localPayload.sub : null;
                        if (localSub && (await isLocalUserDisabled(localSub))) {
                            return NextResponse.json({ user: null, accountDisabled: true });
                        }
                    } catch {
                        // ignore malformed/expired local refresh token
                    }
                }
            }
            return NextResponse.json({ user: null });
        }
        return NextResponse.json({
            user: {
                id: localUser.id,
                phone: localUser.phoneNumber || null,
                name: localUser.name || "",
                avatar: normalizeSsoAvatarUrl(localUser.avatarUrl) ?? null,
                membershipLevel: localUser.membershipLevel || null,
                totalSpent: localUser.totalSpent ?? null,
                gender: localUser.gender ?? null,
                role: localUser.role || "user",
            },
        });
    }

    // 顺带从 id_token 同步 nickname/avatar 到本地（introspect 的 access token 不含这些 claims）
    const profileClaims = await getIdTokenProfileClaims();
    let localUser = await upsertLocalUser(payload, profileClaims ?? undefined);
    // 管理端删除墓碑等导致无法建档：视为未登录，并标记账号受限
    if (!localUser) {
        const accountDisabled = await isLocalUserDisabled(payload.sub);
        return NextResponse.json({ user: null, ...(accountDisabled ? { accountDisabled: true } : {}) });
    }

    // 本地缺头像/手机号/会员等级时兜底：向主站 userinfo 拉一次并落库（仅缺失时触发，避免每次请求都回源）
    // userinfo 的 phone 是掩码格式（不落库），但弹层展示本来就要打码，可直接用于显示；
    // membershipLevel 只信 userinfo（服务端验证），不读 id_token Cookie。
    // 额外：profileSyncedAt 超过 30 分钟未刷新也强制回源——老用户三项齐全后 totalSpent/头像不再更新，
    // 银卡消费加赠会在两次登录（session-init）之间失效，主站改/删头像也需要及时同步到本地。
    const PROFILE_SYNC_TTL_MS = 30 * 60 * 1000;
    let maskedPhone: string | null = null;
    const profileStale =
        !localUser?.profileSyncedAt ||
        Date.now() - localUser.profileSyncedAt.getTime() > PROFILE_SYNC_TTL_MS;
    if (localUser && (!localUser.avatarUrl || !localUser.phoneNumber || !localUser.membershipLevel || profileStale)) {
        const userinfoToken = refreshed?.access_token ?? token;
        const info = userinfoToken ? await fetchSsoUserinfo(userinfoToken) : null;
        if (info) {
            maskedPhone = info.phone ?? null;
            localUser = await upsertLocalUser(payload, {
                nickname: info.nickname ?? profileClaims?.nickname,
                // 三态：userinfo 明确返回 null/空串表示主站已删头像，必须回写清除；
                // 只有 userinfo 缺省该字段时才回退 id_token 展示字段
                avatar: info.avatar !== undefined ? info.avatar : profileClaims?.avatar,
                // 手机号只接受已验证 access token（payload.phone）或服务端 userinfo；
                // id_token 未验签，不能用于落库/授权。
                phone: info.phone,
                membershipLevel: info.membershipLevel,
                totalSpent: info.totalSpent,
                gender: info.gender,
                birthday: info.birthday,
                hasPassword: info.hasPassword,
                accountCreatedAt: info.accountCreatedAt,
            }, { profileSyncedAt: new Date() });
        }
    }

    // 被禁用的用户视为未登录，前端会引导其退出并提示账号受限
    if (localUser && isDisabledUser(localUser.role)) {
        return NextResponse.json({ user: null, accountDisabled: true });
    }

    const response = NextResponse.json({
        user: {
            id: payload.sub,
            phone: localUser?.phoneNumber || payload.phone || maskedPhone,
            // 不再回退手机号：手机号只用于 phone 字段，昵称缺失时前端自行展示默认文案
            name: localUser?.name || "",
            avatar: normalizeSsoAvatarUrl(localUser?.avatarUrl) ?? null,
            membershipLevel: localUser?.membershipLevel || null,
            totalSpent: localUser?.totalSpent ?? null,
            gender: localUser?.gender ?? null,
            role: localUser?.role || "user",
        },
    });

    // 轮换成功：把新 token 种回 httpOnly Cookie（与 SSO 回调的 Cookie 约定一致）
    if (refreshed) {
        // 本地 HTTP 开发模式下关闭 Secure（与 SDK insecureLocalDev 的 Cookie 约定一致）
        const cookieOpts = { httpOnly: true, secure: !SSO_INSECURE_LOCAL_DEV, sameSite: "lax" as const, path: "/" };
        response.cookies.set(ACCESS_TOKEN_COOKIE, refreshed.access_token, {
            ...cookieOpts,
            maxAge: refreshed.expires_in,
        });
        response.cookies.set(REFRESH_TOKEN_COOKIE, refreshed.refresh_token, {
            ...cookieOpts,
            maxAge: refreshed.refresh_expires_in ?? 30 * 24 * 3600,
        });
        if (refreshed.id_token) {
            response.cookies.set(ID_TOKEN_COOKIE, refreshed.id_token, {
                ...cookieOpts,
                maxAge: refreshed.expires_in,
            });
        }
    }

    return response;
}

// 资料修改统一走 /api/account/profile，本端点仅保留 GET（会话查询）
