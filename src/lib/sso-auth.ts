/**
 * SSO 认证工具
 *
 * 供子项目业务 API 路由验证 NIHPLOD 主站签发的 access_token。
 * 同时支持 Authorization: Bearer <token> 和 __Host-nihplod_sso_at Cookie。
 */

import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { createTokenVerifier, type VerifiedTokenPayload } from "@nihplod/sso-verify";
import { toInsecureCookieName } from "@nihplod/sso-sdk/next";
import { SSO_INSECURE_LOCAL_DEV, SSO_SERVER_BASE_URL } from "@/lib/sso-config";
import { AUTH_COOKIE_NAME, AUTH_REFRESH_COOKIE_NAME, verifyToken, verifyRefreshToken } from "@/lib/auth-config";
import { UserRole, isDisabledUser } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { isMainUserActive } from "@/lib/main-user-status";
import prisma from "@/lib/prisma";
import { mergeUserByPhone } from "@/lib/user-merge";
import {
    consumeOnce,
    exists,
    getDistributedStateMode,
    put,
    release,
} from "@/lib/distributed-state";
import type { SessionUser } from "@/lib/auth";
import { revokeSsoToken } from "@/lib/sso-revocation";
import { decodeSharedSecret, encodeSharedSecret } from "@/lib/shared-crypto";
import { isBackchannelRevoked } from "@/lib/backchannel-revocation-state";
import { clearPendingPhone, getPendingPhone } from "@/lib/pending-phone-sync";
import {
    poisonVersionedValue,
    readVersionedValue,
    writeVersionedValue,
} from "@/lib/versioned-shared-state";

const SSO_BASE_URL = process.env.NEXT_PUBLIC_SSO_BASE_URL || "https://nihplod.cn";
export { SSO_BASE_URL };
const SSO_CLIENT_ID = process.env.NEXT_PUBLIC_SSO_CLIENT_ID!;
// Confidential Client 密钥：仅服务端使用（introspect / refresh），切勿暴露到浏览器
const SSO_CLIENT_SECRET = process.env.SSO_CLIENT_SECRET;
/**
 * 微信小程序 OAuth 客户端 ID：主站小程序登录签发的 access token
 * aud 固定为该值（默认 "wechat-mp-skin"），与浏览器端 SSO_CLIENT_ID 区分。
 */
export const MP_CLIENT_ID = process.env.SSO_MP_CLIENT_ID?.trim() || "wechat-mp-skin";
/**
 * insecureLocalDev（本地 HTTP 开发）下 SDK 写入的 Cookie 名会去除
 * __Host-/__Secure- 前缀（浏览器拒绝在 HTTP 下写入带前缀的 Cookie），
 * 此处读取侧必须与 SDK 保持一致。
 */
const ssoCookieName = (name: string): string =>
    SSO_INSECURE_LOCAL_DEV ? toInsecureCookieName(name) : name;

export const ACCESS_TOKEN_COOKIE = ssoCookieName("__Host-nihplod_sso_at");
export const REFRESH_TOKEN_COOKIE = ssoCookieName("__Host-nihplod_sso_rt");
export const ID_TOKEN_COOKIE = ssoCookieName("__Host-nihplod_sso_id");

/**
 * 主站用户资料 claims。
 * 展示字段（nickname/avatar/phone）可来自 id_token Cookie；
 * membershipLevel 只接受服务端验证过的 userinfo 响应——它决定测肤额度，
 * 客户端可篡改自己的 Cookie，绝不从 id_token Cookie 读取该字段。
 */
export interface SsoProfileClaims {
    nickname?: string;
    /** undefined=本次未携带（不动本地值）；null/空串=主站明确清除头像 */
    avatar?: string | null;
    phone?: string;
    membershipLevel?: string;
    /** 主站累计消费金额（元，membership scope 的 total_spent claim） */
    totalSpent?: number;
    /** 性别（OIDC 标准 profile claim）。undefined=本次未携带（不动本地值）；
     * null=主站明确为未设置/保密（清除本地值）；male/female=设定值。
     * 仅作问卷默认值的体验优化，非权益判定依据，展示级字段可从 id_token 读取 */
    gender?: "male" | "female" | null;
    /** 主站生日（birthday scope ISO 字符串）；undefined=本次未携带；null=主站明确未设置 */
    birthday?: string | null;
    /** 主站是否已设置密码（profile scope has_password）；undefined=本次未携带 */
    hasPassword?: boolean;
    /** 主站账号创建时间（profile scope account_created_at ISO 字符串）；undefined=本次未携带 */
    accountCreatedAt?: string | null;
}

/**
 * 读取并解码 id_token Cookie 的 payload（不验签）。
 * id_token 由 SSO 回调的 SDK 验签后写入 httpOnly Cookie，此处只取
 * nickname/avatar 等展示字段；即便 Cookie 被篡改，最坏结果只是本人
 * 看到自己设置的昵称/头像，不影响身份与权限（sub 来自 access token）。
 *
 * 注意：phone 不从这里读取。id_token 未验签，手机号又会参与积分等
 * 授权查询，必须只接受已验证 access token 或服务端 userinfo 返回值。
 */
export async function getIdTokenProfileClaims(): Promise<SsoProfileClaims | null> {
    const cookieStore = await cookies();
    const idToken = cookieStore.get(ID_TOKEN_COOKIE)?.value;
    if (!idToken) return null;
    try {
        const parts = idToken.split(".");
        if (parts.length !== 3) return null;
        const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
        const payload = JSON.parse(json) as Record<string, unknown>;
        return {
            nickname: typeof payload.nickname === "string" ? payload.nickname : undefined,
            // 键存在才视为主站明确下发（含 null/空串=清除）；缺省键不动本地值
            avatar: "avatar" in payload
                ? (typeof payload.avatar === "string" && payload.avatar.trim() ? payload.avatar : null)
                : undefined,
        };
    } catch {
        return null;
    }
}

/** 主站头像可能是站内相对路径（/uploads/...）或协议相对地址（//cdn/...），统一补全为绝对地址 */
export function normalizeSsoAvatarUrl(avatar?: string | null): string | undefined {
    const trimmed = typeof avatar === "string" ? avatar.trim() : "";
    if (!trimmed) return undefined;
    if (trimmed.startsWith("//")) return `https:${trimmed}`;
    if (trimmed.startsWith("/")) return `${SSO_BASE_URL}${trimmed}`;
    return trimmed;
}

/**
 * 调用主站 OIDC userinfo 端点（Bearer access token），获取昵称/头像/手机号/会员等级。
 * id_token 不一定携带全部 claims，本地资料缺失时以此兜底。
 * membershipLevel 的唯一可信来源（服务端到服务端，凭证为真实的 access token）。
 * 注意：主站返回的 phone 可能是掩码格式（138****1234），调用方不得直接落库。
 */
export async function fetchSsoUserinfo(accessToken: string): Promise<SsoProfileClaims | null> {
    try {
        // 服务器间调用：配置了 SSO_SERVER_BASE_URL 时走内网直连
        const res = await fetch(`${SSO_SERVER_BASE_URL}/api/oauth/userinfo`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            // 资料同步是鉴权增强路径：主站不可达时 3 秒内放弃，不能拖住子站业务请求
            signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as Record<string, unknown>;
        return {
            nickname: typeof data.nickname === "string" ? data.nickname : undefined,
            // 键存在才视为"主站明确下发"（含 null/空串=清除），旧版主站无此字段时不动本地值
            avatar: "avatar" in data
                ? (typeof data.avatar === "string" && data.avatar.trim() ? data.avatar : null)
                : undefined,
            phone: typeof data.phone === "string" ? data.phone : undefined,
            membershipLevel: typeof data.membership_level === "string" ? data.membership_level : undefined,
            totalSpent: typeof data.total_spent === "number" && Number.isFinite(data.total_spent) ? data.total_spent : undefined,
            // 键存在才视为"主站明确下发"（含 null=清除），旧版主站无此字段时不动本地值
            gender: "gender" in data
                ? (data.gender === "male" || data.gender === "female" ? data.gender : null)
                : undefined,
            birthday: "birthday" in data
                ? (typeof data.birthday === "string" && data.birthday.trim() ? data.birthday : null)
                : undefined,
            hasPassword: typeof data.has_password === "boolean" ? data.has_password : undefined,
            accountCreatedAt: "account_created_at" in data
                ? (typeof data.account_created_at === "string" &&
                    !Number.isNaN(new Date(data.account_created_at).getTime())
                    ? data.account_created_at
                    : null)
                : undefined,
        };
    } catch {
        return null;
    }
}

export const ssoVerifier = createTokenVerifier({
    // introspect 是服务器间调用：走内网地址（若配置）；
    // issuer 校验仍用公网地址（token 中的 iss 按公网 origin 签发）
    introspectionEndpoint: `${SSO_SERVER_BASE_URL}/api/oauth/introspect`,
    // sso-verify 2.x 默认 auto：配置了 introspection 时优先实时校验（可即时感知
    // 撤销/封禁）；本地 JWKS 仅作为未配置 introspection 时的回退。主站 access
    // token 默认 8 小时，不能再依赖“本地验签 + 短 TTL”兜底撤销。
    jwksUri: `${SSO_SERVER_BASE_URL}/api/oauth/jwks`,
    clientId: SSO_CLIENT_ID,
    clientSecret: SSO_CLIENT_SECRET,
    audience: SSO_CLIENT_ID,
    issuer: SSO_BASE_URL,
    verificationMode: "auto",
});

/**
 * 微信小程序验签器：audience 与 introspection client 均为小程序 public client
 * （小程序登录签发的 access token aud = MP_CLIENT_ID）。
 * 供 Authorization: Bearer 通道使用——小程序请求不携带 Cookie。
 */
export const mpVerifier = createTokenVerifier({
    introspectionEndpoint: `${SSO_SERVER_BASE_URL}/api/oauth/introspect`,
    jwksUri: `${SSO_SERVER_BASE_URL}/api/oauth/jwks`,
    clientId: MP_CLIENT_ID,
    audience: MP_CLIENT_ID,
    issuer: SSO_BASE_URL,
    verificationMode: "auto",
});

function isDpopBound(payload: VerifiedTokenPayload | null): boolean {
    return payload?.token_type === "DPoP" || Boolean(payload?.cnf?.jkt);
}

export async function verifySsoAccessToken(token: string): Promise<VerifiedTokenPayload | null> {
    const payload = await ssoVerifier.verify(token);
    if (!payload || isDpopBound(payload) || (await isBackchannelRevoked(payload))) return null;
    return payload;
}

/**
 * 本地撤销集合：登出时已向主站撤销的 access token 在其剩余有效期内
 * 仍可能通过本地 RS256 验签（JWKS 路径不感知撤销）或 introspect 缓存，
 * 这里按 sha256(token) 记入分布式黑名单，verifySsoToken 命中即拒绝。
 *
 * 多实例通过 Redis 共享撤销状态；单实例回落内存。
 * 撤销窗口最长到 token 自然过期（主站 access token 默认 8 小时）。
 */
const DEFAULT_ACCESS_TOKEN_TTL_MS = 8 * 60 * 60 * 1000;

function hashAccessToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
}

/**
 * 标记 access token 已撤销。expiresAtMs 缺省时按 token JWT 的 exp 解析，
 * 解析失败按 8 小时兜底（主站 access token 默认有效期）。
 */
export async function markAccessTokenRevoked(token: string, expiresAtMs?: number): Promise<boolean> {
    let exp = expiresAtMs;
    if (exp === undefined) {
        try {
            const part = token.split(".")[1];
            const payload = JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
            exp = typeof payload.exp === "number" ? payload.exp * 1000 : undefined;
        } catch {
            exp = undefined;
        }
    }
    const until = exp ?? Date.now() + DEFAULT_ACCESS_TOKEN_TTL_MS;
    const ttlMs = until - Date.now();
    if (ttlMs <= 0) return true;
    return put("sso-revoked-at", hashAccessToken(token), ttlMs);
}

export async function isAccessTokenRevoked(token: string): Promise<boolean> {
    return exists("sso-revoked-at", hashAccessToken(token));
}

/** refresh_token 轮换后主站返回的 token 集 */
export interface RefreshedTokens {
    access_token: string;
    refresh_token: string;
    id_token?: string;
    expires_in: number;
    /** 主站返回的 refresh_token 剩余有效期（秒），缺省 30 天 */
    refresh_expires_in?: number;
    /** 共享缓存版本；仅用于写 Cookie 前的最终撤销校验 */
    cacheVersion?: number;
}

const inflightRefresh = new Map<string, Promise<RefreshedTokens | null>>();
const poisonedRefreshTokens = new Set<string>();
const REFRESH_RESULT_TTL_MS = 30 * 1000;
const REFRESH_LOCK_TTL_MS = 15 * 1000;
const SSO_REFRESH_STATE = "sso-refresh-state-v2";

function refreshStateKey(refreshToken: string): string {
    return hashAccessToken(refreshToken);
}

function withCacheVersion(tokens: RefreshedTokens | null, version: number): RefreshedTokens | null {
    return tokens ? { ...tokens, cacheVersion: version } : null;
}

function decodeRotationValue(value: string | null): RefreshedTokens | null {
    if (value === null) return null;
    try {
        return decodeSharedSecret<RefreshedTokens>(value, "sso-refresh-result");
    } catch {
        return null;
    }
}

async function readSharedRotation(refreshToken: string) {
    const cached = await readVersionedValue<string | null>(SSO_REFRESH_STATE, refreshStateKey(refreshToken));
    return {
        available: cached.available,
        version: cached.state.version,
        poisoned: cached.state.poisoned,
        found: cached.state.found,
        tokens: decodeRotationValue(cached.state.value),
    };
}

async function refreshSsoTokensCoordinated(refreshToken: string): Promise<RefreshedTokens | null> {
    if (getDistributedStateMode() === "memory") {
        const tokens = await refreshSsoTokens(refreshToken);
        return poisonedRefreshTokens.has(refreshToken) ? null : tokens;
    }

    const cached = await readSharedRotation(refreshToken);
    if (!cached.available || cached.poisoned) return null;
    if (cached.found) return withCacheVersion(cached.tokens, cached.version);

    const key = refreshStateKey(refreshToken);
    const locked = await consumeOnce("sso-refresh-lock", key, REFRESH_LOCK_TTL_MS);
    if (!locked) {
        for (let attempt = 0; attempt < 40; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            const waiting = await readSharedRotation(refreshToken);
            if (!waiting.available || waiting.poisoned) return null;
            if (waiting.found) return withCacheVersion(waiting.tokens, waiting.version);
        }
        return null;
    }

    try {
        const rotated = await refreshSsoTokens(refreshToken);
        const latest = await readSharedRotation(refreshToken);
        if (!latest.available || latest.poisoned) return null;
        if (latest.found) return withCacheVersion(latest.tokens, latest.version);
        const encoded = rotated === null ? null : encodeSharedSecret(rotated, "sso-refresh-result");
        const written = await writeVersionedValue(
            SSO_REFRESH_STATE,
            key,
            latest.version,
            { poisoned: false, hasValue: true, value: encoded },
            REFRESH_RESULT_TTL_MS
        );
        return written.success ? withCacheVersion(rotated, written.version) : null;
    } finally {
        await release("sso-refresh-lock", key).catch(() => undefined);
    }
}

export function refreshSsoTokensSingleFlight(refreshToken: string): Promise<RefreshedTokens | null> {
    const existing = inflightRefresh.get(refreshToken);
    if (existing) return existing;

    const promise = refreshSsoTokensCoordinated(refreshToken);
    inflightRefresh.set(refreshToken, promise);
    promise.finally(() => {
        setTimeout(() => {
            if (inflightRefresh.get(refreshToken) === promise) {
                inflightRefresh.delete(refreshToken);
            }
        }, REFRESH_RESULT_TTL_MS);
    });
    return promise;
}

export function awaitInflightRotation(refreshToken: string): Promise<RefreshedTokens | null> {
    const existing = inflightRefresh.get(refreshToken);
    if (!existing) return Promise.resolve(null);
    return existing.catch(() => null);
}

export async function assertSsoRotationCurrent(
    refreshToken: string,
    tokens: RefreshedTokens
): Promise<boolean> {
    if (tokens.cacheVersion === undefined || getDistributedStateMode() === "memory") return true;
    const current = await readSharedRotation(refreshToken);
    return current.available && !current.poisoned && current.version === tokens.cacheVersion;
}

export async function poisonRefreshCache(refreshToken: string): Promise<boolean> {
    poisonedRefreshTokens.add(refreshToken);
    const poisoned = Promise.resolve(null);
    inflightRefresh.set(refreshToken, poisoned);
    setTimeout(() => {
        poisonedRefreshTokens.delete(refreshToken);
        if (inflightRefresh.get(refreshToken) === poisoned) {
            inflightRefresh.delete(refreshToken);
        }
    }, REFRESH_RESULT_TTL_MS);
    if (getDistributedStateMode() === "memory") return true;

    const poisonedState = await poisonVersionedValue<string | null>(
        SSO_REFRESH_STATE,
        refreshStateKey(refreshToken),
        REFRESH_RESULT_TTL_MS
    );
    if (!poisonedState.success) return false;
    const tokens = decodeRotationValue(poisonedState.previous?.value ?? null);
    if (!tokens) return true;
    const results = await Promise.all([
        revokeSsoToken(tokens.refresh_token, "refresh_token"),
        revokeSsoToken(tokens.access_token, "access_token"),
        markAccessTokenRevoked(tokens.access_token),
    ]);
    return results.every(Boolean);
}

export { revokeSsoToken } from "@/lib/sso-revocation";

/**
 * access_token 过期/失效时的自愈：读 refresh_token Cookie 轮换新 token，
 * 并尽力把新 token 种回 httpOnly Cookie（Route Handler 可写；
 * Server Component 上下文 Cookie 只读，静默跳过，由下一次可写请求持久化）。
 */
export async function refreshSessionFromCookie(): Promise<VerifiedTokenPayload | null> {
    try {
        const cookieStore = await cookies();
        const refreshToken = cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;
        if (!refreshToken) return null;

        const rotated = await refreshSsoTokensSingleFlight(refreshToken);
        if (!rotated || !(await assertSsoRotationCurrent(refreshToken, rotated))) return null;

        const payload = await verifySsoAccessToken(rotated.access_token);
        if (!payload?.sub) return null;

        try {
            const cookieOpts = { httpOnly: true, secure: !SSO_INSECURE_LOCAL_DEV, sameSite: "lax" as const, path: "/" };
            cookieStore.set(ACCESS_TOKEN_COOKIE, rotated.access_token, { ...cookieOpts, maxAge: rotated.expires_in });
            cookieStore.set(REFRESH_TOKEN_COOKIE, rotated.refresh_token, { ...cookieOpts, maxAge: rotated.refresh_expires_in ?? 30 * 24 * 3600 });
            if (rotated.id_token) {
                cookieStore.set(ID_TOKEN_COOKIE, rotated.id_token, { ...cookieOpts, maxAge: rotated.expires_in });
            }
        } catch {
            // Server Component 等只读上下文：本轮验证已通过，Cookie 持久化留给后续可写请求
        }
        return payload;
    } catch {
        return null;
    }
}

/**
 * 用 refresh_token 向主站换取新 token（原子轮换）。
 * 仅服务端调用；Confidential Client 必须携带 client_secret。
 * 失败（refresh_token 过期/被撤销/网络异常）返回 null，调用方按未登录处理。
 */
export async function refreshSsoTokens(refreshToken: string): Promise<RefreshedTokens | null> {
    if (!SSO_CLIENT_SECRET) return null;
    try {
        // 服务器间调用：配置了 SSO_SERVER_BASE_URL 时走内网直连
        const res = await fetch(`${SSO_SERVER_BASE_URL}/api/oauth/token`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            // 主站不可达/Cloudflare 慢时，不能无限挂起：登出会等待在途轮换，
            // 刷新失败也应快速降级为未登录而不是卡住页面。
            signal: AbortSignal.timeout(8000),
            body: new URLSearchParams({
                grant_type: "refresh_token",
                refresh_token: refreshToken,
                client_id: SSO_CLIENT_ID,
                client_secret: SSO_CLIENT_SECRET,
            }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as RefreshedTokens;
        if (!data.access_token || !data.refresh_token) return null;
        return data;
    } catch {
        return null;
    }
}

export interface SsoAuthUser {
    id: string;
    phone?: string;
}

export async function getAccessToken(req?: NextRequest): Promise<string | null> {
    const authHeader = req?.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
        return authHeader.slice(7);
    }

    const cookieStore = await cookies();
    return cookieStore.get(ACCESS_TOKEN_COOKIE)?.value || null;
}

/**
 * 当前请求是否携带 SSO 会话 Cookie（access 或 refresh），**不要求令牌仍然有效**。
 *
 * 账号 BFF 用它区分登录体系：只要浏览器还处于 SSO 会话（即使 access 已过期、
 * refresh 已撤销），就不能回退到微信登录的 USER_* Cookie，否则切换账号/登录方式后
 * 可能拿上一账号残留的官网 token 去读取或消费当前账号的积分、地址等数据。
 */
export async function hasSsoSessionCookies(req?: NextRequest): Promise<boolean> {
    const cookieStore = await cookies();
    const read = (name: string) =>
        req?.cookies?.get(name)?.value ?? cookieStore.get(name)?.value;
    return Boolean(read(ACCESS_TOKEN_COOKIE) || read(REFRESH_TOKEN_COOKIE));
}

/**
 * 清除 SSO 会话 Cookie。
 *
 * 用于切换到微信本地会话时：若浏览器残留 SSO Cookie，账号 BFF 会认为仍处于
 * SSO 登录体系并拒绝回退 USER_* Cookie（防串号），导致微信用户账户接口 401。
 * 属性必须与 SDK / refreshSessionFromCookie 写入侧一致，否则 __Host- 删除会被浏览器拒绝。
 */
export function clearSsoSessionCookies(response: NextResponse): void {
    const cookieOpts = {
        httpOnly: true,
        secure: !SSO_INSECURE_LOCAL_DEV,
        sameSite: "lax" as const,
        path: "/",
        maxAge: 0,
    };
    response.cookies.set(ACCESS_TOKEN_COOKIE, "", cookieOpts);
    response.cookies.set(REFRESH_TOKEN_COOKIE, "", cookieOpts);
    response.cookies.set(ID_TOKEN_COOKIE, "", cookieOpts);
}

export async function verifySsoToken(req?: NextRequest): Promise<VerifiedTokenPayload | null> {
    const token = await getAccessToken(req);
    if (!token) return null;
    // 登出撤销窗口：本地黑名单命中直接拒绝（introspection 有 30s 缓存，前端登出需即时生效）
    if (await isAccessTokenRevoked(token)) return null;
    return verifySsoAccessToken(token);
}

/**
 * 验证微信小程序 Bearer token（Authorization: Bearer <token>）。
 * 没有该头或格式不符返回 null；验签失败同样返回 null。
 * Bearer 是公共面，失败只记 warn，不打 error 日志。
 */
export async function verifyMpBearerToken(req: NextRequest): Promise<VerifiedTokenPayload | null> {
    const authHeader = req.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    // 与 verifySsoToken 一致：登出撤销窗口由本地黑名单兜底
    if (await isAccessTokenRevoked(token)) return null;
    try {
        const payload = await mpVerifier.verify(token);
        if (payload && (isDpopBound(payload) || (await isBackchannelRevoked(payload)))) return null;
        if (!payload) {
            logger.warn("[MP Auth] Bearer token verification failed");
        }
        return payload;
    } catch (err) {
        logger.warn("[MP Auth] Bearer token verification error", {
            error: err instanceof Error ? err.message : String(err),
        });
        return null;
    }
}

export async function getSsoUser(req?: NextRequest): Promise<SsoAuthUser | null> {
    const payload = await verifySsoToken(req);
    if (!payload?.sub) return null;
    return {
        id: payload.sub,
        phone: payload.phone,
    };
}

/**
 * 判断当前请求是否携带“有效登录凭证但子站本地账号被禁用”。
 *
 * getSessionUser 对未登录和禁用都返回 null；路由据此只能回 401，客户端会误以为是
 * 登录过期并反复刷新/登录。需要区分时（小程序/官网账号被子站管理员禁用）调用本函数。
 *
 * 仅检查访问令牌本身，不主动刷新 Cookie 会话：令牌过期时返回 false，交给原 401 +
 * 客户端刷新流程；刷新后的下一次请求即可识别禁用状态。
 */
export async function isSubsiteAccountDisabled(req?: NextRequest): Promise<boolean> {
    if (!req) return false;

    let sub: string | null = null;
    if (req.headers.get("authorization")) {
        const payload = await verifyMpBearerToken(req);
        sub = typeof payload?.sub === "string" ? payload.sub : null;
    } else {
        const payload = await verifySsoToken(req);
        sub = typeof payload?.sub === "string" ? payload.sub : null;
    }
    if (!sub) return false;
    return isLocalUserDisabled(sub);
}

/**
 * 按子站本地 userId 判断账号是否被禁用。
 * 供内部接口（主站用户中心/商城按 userId 查询）复用，避免按手机号/会话两套口径。
 */
export async function isLocalUserDisabled(userId: string): Promise<boolean> {
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { role: true },
        });
        if (user && isDisabledUser(user.role)) return true;
        // 管理端删除后的墓碑：即使本地 User 行已被清理，也视为不可用，阻止自动重建复活
        if (prisma.userDeletionTombstone) {
            const tombstone = await prisma.userDeletionTombstone.findUnique({
                where: { userId },
                select: { userId: true },
            });
            if (tombstone) return true;
        }
        return false;
    } catch {
        // 状态查询失败不升级为 403，保持原接口的错误语义
        return false;
    }
}

export async function upsertLocalUser(
    payload: VerifiedTokenPayload,
    profile?: SsoProfileClaims,
    options?: { profileSyncedAt?: Date }
) {
    if (!payload.sub) return null;

    // 管理端删除墓碑：删除后不允许通过 SSO 自动重建本地账号
    if (prisma.userDeletionTombstone) {
        const tombstone = await prisma.userDeletionTombstone.findUnique({
            where: { userId: payload.sub },
            select: { userId: true },
        });
        if (tombstone) return null;
    }

    // 昵称只取 profile.nickname（id_token/userinfo），绝不回退手机号：
    // getSessionUser 等高频繁调用不携带 profile，一旦回退手机会把已存昵称覆盖成手机号
    const nickname = profile?.nickname?.trim() || undefined;
    // 主站 phone（access token claim 与 userinfo）都可能是掩码格式（138****1234），
    // 掩码值一律不落库——落库后会被当真实手机号查询主站积分等内部接口（zod 校验必 400）
    const claimsPhone = profile?.phone && !profile.phone.includes("*") ? profile.phone : undefined;
    const tokenPhone = payload.phone && !payload.phone.includes("*") ? payload.phone : undefined;
    // 首登前 profile webhook 暂存的真实手机号（仅当本次 userinfo/token 未提供真实号时回填）
    const pendingPhone = tokenPhone || claimsPhone ? null : await getPendingPhone(payload.sub);
    const phone = tokenPhone || claimsPhone || pendingPhone || undefined;
    const finalize = async <T>(value: T): Promise<T> => {
        // 只要本次 upsert 成功落库了任一手机号（来自 token/userinfo/pending），就清理暂存 key，
        // 避免旧 pending 手机号残留到后续同步覆盖/误用。
        if (phone) await clearPendingPhone(payload.sub);
        return value;
    };
    // 头像三态：undefined=本次未携带（不动）；null/空串=主站明确清除（回写 null）
    const avatarProvided = profile?.avatar !== undefined;
    const avatarUrl = normalizeSsoAvatarUrl(profile?.avatar);
    // membershipLevel 仅来自服务端验证过的 userinfo（见 SsoProfileClaims 注释）
    const membershipLevel = profile?.membershipLevel || undefined;
    // totalSpent 同理：仅接受 number，负值/小数兜底收敛，有值才覆盖本地
    const totalSpent =
        typeof profile?.totalSpent === "number" && Number.isFinite(profile.totalSpent)
            ? Math.max(0, Math.floor(profile.totalSpent))
            : undefined;
    const birthday = profile?.birthday;
    const hasPassword = typeof profile?.hasPassword === "boolean" ? profile.hasPassword : undefined;
    const parsedAccountCreatedAt =
        profile?.accountCreatedAt === null
            ? null
            : typeof profile?.accountCreatedAt === "string"
                ? new Date(profile.accountCreatedAt)
                : undefined;
    const accountCreatedAt =
        parsedAccountCreatedAt === null
            ? null
            : parsedAccountCreatedAt && !Number.isNaN(parsedAccountCreatedAt.getTime())
                ? parsedAccountCreatedAt
                : undefined;
    const officialProfileSyncedAt =
        options?.profileSyncedAt &&
        (birthday !== undefined || hasPassword !== undefined || accountCreatedAt !== undefined)
            ? options.profileSyncedAt
            : undefined;

    const select = {
        id: true,
        email: true,
        phoneNumber: true,
        name: true,
        avatarUrl: true,
        membershipLevel: true,
        totalSpent: true,
        gender: true,
        profileSyncedAt: true,
        role: true,
        dailyTestLimit: true,
        dailyTestLimitCustomized: true,
        tokenVersion: true,
    } as const;

    const updateData = {
        phoneNumber: phone,
        // 仅在本次拿到昵称时覆盖，避免无 profile 的调用（getSessionUser）洗掉已有昵称
        ...(nickname ? { name: nickname } : {}),
        ...(avatarProvided ? { avatarUrl: avatarUrl ?? null } : {}),
        ...(membershipLevel ? { membershipLevel } : {}),
        ...(totalSpent !== undefined ? { totalSpent } : {}),
        // gender 三态：undefined 不动；null 清除；male/female 设定（见 SsoProfileClaims）
        ...(profile?.gender !== undefined ? { gender: profile.gender } : {}),
        ...(birthday !== undefined ? { birthday } : {}),
        ...(hasPassword !== undefined ? { hasPassword } : {}),
        ...(accountCreatedAt !== undefined ? { accountCreatedAt } : {}),
        // userinfo 回源成功时由调用方传入当前时间，标记资料已同步（/api/auth/me 据此做 6 小时强制刷新）
        ...(options?.profileSyncedAt ? { profileSyncedAt: options.profileSyncedAt } : {}),
        ...(officialProfileSyncedAt ? { officialProfileSyncedAt } : {}),
    };

    try {
        return await finalize(await prisma.user.upsert({
            where: { id: payload.sub },
            update: updateData,
            create: {
                id: payload.sub,
                phoneNumber: phone || null,
                name: nickname || "",
                avatarUrl: avatarUrl || null,
                membershipLevel: membershipLevel || null,
                totalSpent: totalSpent ?? 0,
                gender: profile?.gender ?? null,
                birthday: birthday ?? null,
                hasPassword: hasPassword ?? null,
                accountCreatedAt: accountCreatedAt ?? null,
                profileSyncedAt: options?.profileSyncedAt ?? null,
                officialProfileSyncedAt: officialProfileSyncedAt ?? null,
                password: null,
                role: UserRole.USER,
                tokenVersion: 0,
            },
            select,
        }));
    } catch (err) {
        // P2002 唯一键冲突：并发首登或手机号已被其他本地账号占用
        if ((err as { code?: string })?.code === "P2002") {
            const existing = await prisma.user.findUnique({ where: { id: payload.sub }, select });
            if (existing) {
                // 目标账号已存在：去掉会冲突的 phoneNumber 重试一次，保留昵称/会员/头像等资料
                if (phone) {
                    // eslint-disable-next-line @typescript-eslint/no-unused-vars
                    const { phoneNumber: _phone, ...withoutPhone } = updateData;
                    try {
                        return await finalize(await prisma.user.update({
                            where: { id: payload.sub },
                            data: withoutPhone,
                            select,
                        }));
                    } catch {
                        return await finalize(existing);
                    }
                }
                return await finalize(existing);
            }

            // 目标账号不存在但手机号被旧账号占用：创建不含手机号的目标账号，
            // 合并旧账号业务数据后再写入手机号（与微信登录同口径）
            if (phone) {
                await prisma.user.create({
                    data: {
                        id: payload.sub,
                        phoneNumber: null,
                        name: nickname || "",
                        avatarUrl: avatarUrl || null,
                        membershipLevel: membershipLevel || null,
                        totalSpent: totalSpent ?? 0,
                        gender: profile?.gender ?? null,
                        birthday: birthday ?? null,
                        hasPassword: hasPassword ?? null,
                        accountCreatedAt: accountCreatedAt ?? null,
                        profileSyncedAt: options?.profileSyncedAt ?? null,
                        officialProfileSyncedAt: officialProfileSyncedAt ?? null,
                        password: null,
                        role: UserRole.USER,
                        tokenVersion: 0,
                    },
                });
                await mergeUserByPhone(payload.sub, phone);
                return await finalize(await prisma.user.update({
                    where: { id: payload.sub },
                    data: updateData,
                    select,
                }));
            }
        }
        throw err;
    }
}

/**
 * 本地会话兜底（微信登录用户）：主站微信 exchange 流程不在 nihplod.cn 域
 * 种 SSO 会话 Cookie，微信用户仅持有本站本地 JWT（__Host-auth_token，30min）。
 * SSO token 验证全部失败（含静默轮换失败）后用本地 JWT 定位 DB 用户。
 * 不做 upsert（微信回调流程已落库）；JWT 内嵌 tokenVersion 与 DB 不一致
 * 视为已撤销（管理员强制下线/改密即时生效）；被禁用用户返回 null。
 */
export async function getLocalSessionDbUser() {
    try {
        const cookieStore = await cookies();
        const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
        if (!token) return null;
        const payload = await verifyToken(token);
        if (!payload) return null;
        const sub = typeof payload.sub === "string" ? payload.sub : null;
        if (!sub) return null;
        const dbUser = await prisma.user.findUnique({
            where: { id: sub },
            select: {
                id: true,
                email: true,
                phoneNumber: true,
                name: true,
                avatarUrl: true,
                membershipLevel: true,
                totalSpent: true,
                profileSyncedAt: true,
                gender: true,
                role: true,
                dailyTestLimit: true,
                dailyTestLimitCustomized: true,
                tokenVersion: true,
            },
        });
        if (!dbUser) return null;
        if (typeof payload.tokenVersion === "number" && payload.tokenVersion !== dbUser.tokenVersion) return null;
        if (typeof payload.oauthSessionId === "string" && payload.oauthSessionId) {
            const activeSession = await prisma.refreshToken.findFirst({
                where: {
                    userId: sub,
                    oauthSessionId: payload.oauthSessionId,
                    revokedAt: null,
                    expiresAt: { gt: new Date() },
                },
                select: { id: true },
            });
            if (!activeSession) return null;
        }
        if (isDisabledUser(dbUser.role)) return null;
        return dbUser;
    } catch {
        return null;
    }
}

/**
 * 本地 access token 过期时的只读兜底：校验本地 refresh token（不轮换、不写 Cookie）。
 *
 * 仅用于 GET/读接口的会话识别（账户 BFF 的会员/积分读取、历史列表等）。
 * 写操作仍应通过 /api/auth/session-init 完成轮换，保证浏览器拿到新的 access/CSRF Cookie。
 */
async function getLocalSessionDbUserFromRefreshToken() {
    try {
        const cookieStore = await cookies();
        const token = cookieStore.get(AUTH_REFRESH_COOKIE_NAME)?.value;
        if (!token) return null;
        const payload = await verifyRefreshToken(token);
        const sub = typeof payload?.sub === "string" ? payload.sub : null;
        if (!sub) return null;

        const dbUser = await prisma.user.findUnique({
            where: { id: sub },
            select: {
                id: true,
                email: true,
                phoneNumber: true,
                name: true,
                avatarUrl: true,
                membershipLevel: true,
                totalSpent: true,
                profileSyncedAt: true,
                gender: true,
                role: true,
                dailyTestLimit: true,
                dailyTestLimitCustomized: true,
                tokenVersion: true,
            },
        });
        if (!dbUser) return null;
        if (typeof payload?.tokenVersion === "number" && payload.tokenVersion !== dbUser.tokenVersion) return null;
        if (isDisabledUser(dbUser.role)) return null;

        const tokenHash = createHash("sha256").update(token).digest("hex");
        const stored = await prisma.refreshToken.findFirst({
            where: {
                token: tokenHash,
                userId: sub,
                revokedAt: null,
                expiresAt: { gt: new Date() },
            },
            select: { id: true },
        });
        if (!stored) return null;

        return dbUser;
    } catch {
        return null;
    }
}

/** 本地用户资料回源间隔：与 Cookie 会话 /api/auth/me 的 30 分钟刷新口径一致 */
const PROFILE_SYNC_TTL_MS = 30 * 60 * 1000;
/** userinfo 回源失败后的按用户退避：主站故障时避免每个 Bearer 请求都等 3 秒，同时不阻塞其他用户 */
const PROFILE_SYNC_BACKOFF_MS = 60_000;
const PROFILE_SYNC_BACKOFF_MAX_USERS = 5_000;
const profileSyncBackoffUntil = new Map<string, number>();

/** 仅测试使用：重置 userinfo 回源退避状态 */
export function resetProfileSyncBackoffForTests(): void {
    profileSyncBackoffUntil.clear();
}

function getProfileSyncBackoffUntil(userId: string): number {
    return profileSyncBackoffUntil.get(userId) ?? 0;
}

function setProfileSyncBackoff(userId: string, until: number): void {
    if (profileSyncBackoffUntil.size >= PROFILE_SYNC_BACKOFF_MAX_USERS) {
        const now = Date.now();
        for (const [id, expiresAt] of profileSyncBackoffUntil) {
            if (expiresAt <= now) profileSyncBackoffUntil.delete(id);
        }
        if (profileSyncBackoffUntil.size >= PROFILE_SYNC_BACKOFF_MAX_USERS) {
            const oldest = profileSyncBackoffUntil.keys().next().value;
            if (oldest !== undefined) profileSyncBackoffUntil.delete(oldest);
        }
    }
    profileSyncBackoffUntil.set(userId, until);
}

/**
 * SSO/小程序 token 验证通过后的公共尾部：建档/同步本地用户并组装会话结构。
 *
 * 小程序 Bearer 通道首次访问时本地没有用户副本（或副本早已过期），
 * 仅 upsert(payload) 只能拿到 id/phone，name/membershipLevel 为空，
 * 会导致报告昵称回退“护肤达人”、test-limit 按 REGULAR 配额。
 * 因此携带 accessToken 时按 PROFILE_SYNC_TTL_MS 回源 userinfo 补齐资料；
 * 回源失败不阻断鉴权，保留本地已有资料。
 */
async function sessionUserFromVerifiedPayload(
    payload: VerifiedTokenPayload,
    accessToken?: string
): Promise<SessionUser | null> {
    let dbUser = await upsertLocalUser(payload);
    if (!dbUser) return null;

    if (accessToken) {
        const syncedAt = dbUser.profileSyncedAt ? new Date(dbUser.profileSyncedAt).getTime() : 0;
        // membershipLevel 为空时即使 profileSyncedAt 刚被 profile webhook 刷新，也要回源一次：
        // webhook 可能只带昵称/头像，不带 membership（会员权益判定不能依赖这种部分同步）。
        // 仅当 token 本身含 membership scope 时才因等级为空触发，避免旧 token 每请求都回源。
        const scope =
            typeof (payload as { scope?: unknown }).scope === "string"
                ? (payload as { scope: string }).scope
                : "";
        const canSyncMembership = scope.split(/\s+/).includes("membership");
        const stale = !syncedAt || Date.now() - syncedAt > PROFILE_SYNC_TTL_MS;
        const needsSync = stale || (canSyncMembership && !dbUser.membershipLevel);

        // 主站 userinfo 故障时按用户做 60 秒负缓存，避免每个请求都等满 3 秒超时
        if (needsSync && Date.now() >= getProfileSyncBackoffUntil(dbUser.id)) {
            try {
                const profile = await fetchSsoUserinfo(accessToken);
                if (profile) {
                    profileSyncBackoffUntil.delete(dbUser.id);
                    const synced = await upsertLocalUser(payload, profile, {
                        profileSyncedAt: new Date(),
                    });
                    if (synced) dbUser = synced;
                } else {
                    setProfileSyncBackoff(dbUser.id, Date.now() + PROFILE_SYNC_BACKOFF_MS);
                }
            } catch (err) {
                setProfileSyncBackoff(dbUser.id, Date.now() + PROFILE_SYNC_BACKOFF_MS);
                logger.warn("[MP Auth] profile sync failed", {
                    userId: payload.sub,
                    error: err instanceof Error ? err.message : String(err),
                });
            }
        }
    }

    // 被管理员禁用的用户不允许继续访问任何功能
    if (isDisabledUser(dbUser.role)) return null;

    return {
        id: dbUser.id,
        email: dbUser.email,
        phone: dbUser.phoneNumber || undefined,
        name: dbUser.name || undefined,
        avatar: normalizeSsoAvatarUrl(dbUser.avatarUrl) ?? null,
        role: dbUser.role,
        tokenVersion: dbUser.tokenVersion,
        dailyTestLimit: dbUser.dailyTestLimit,
        dailyTestLimitCustomized: dbUser.dailyTestLimitCustomized,
        membershipLevel: dbUser.membershipLevel,
        totalSpent: dbUser.totalSpent,
        totalSpentKnown: Boolean(dbUser.profileSyncedAt) || dbUser.totalSpent > 0,
    };
}

export async function getSessionUser(req?: NextRequest): Promise<SessionUser | null> {
    // 微信小程序 Bearer 通道：请求携带 Authorization 头时只走 mpVerifier 验签，
    // 失败直接视为未登录（由路由返回 401），不回落 Cookie 逻辑；
    // 没有 Authorization 头时行为与原来完全一致。
    if (req?.headers.get("authorization")) {
        const mpPayload = await verifyMpBearerToken(req);
        if (!mpPayload?.sub) return null;
        // 主站封禁/注销后，子站本地可能还没有禁用记录（状态 webhook 先于首次登录）；
        // Bearer 通道每次按 userId 回源一次（60s 缓存），避免旧 access token 继续访问。
        if (!(await isMainUserActive(mpPayload.sub))) return null;
        // 原始 token 用于回源主站 userinfo（仅服务端调用，不落日志）
        const accessToken = (req.headers.get("authorization") || "").slice("Bearer ".length).trim();
        return sessionUserFromVerifiedPayload(mpPayload, accessToken);
    }

    let payload = await verifySsoToken(req);
    // access_token（默认 8 小时）过期后用 refresh_token 静默轮换，
    // 避免用户在测肤等长流程中被误判为未登录（401 requireLogin）
    if (!payload?.sub) {
        payload = await refreshSessionFromCookie();
    }
    if (!payload?.sub) {
        // 微信登录兜底：仅本地 JWT 会话（无 SSO Cookie），不 upsert。
        // 本地 access JWT（30min）过期时，读接口用本地 refresh token 做只读兜底；
        // 写接口会在 CSRF 层 401，由 fetchWithCsrf → session-init 完成正式轮换。
        const localUser = (await getLocalSessionDbUser()) ?? (await getLocalSessionDbUserFromRefreshToken());
        if (!localUser) return null;
        if (isDisabledUser(localUser.role)) return null;
        // 微信本地会话也必须回源主站状态：状态 webhook 可能丢失/延迟，
        // 不能仅依赖本地 role 让被封禁/注销用户继续使用 30 天 refresh token。
        if (!(await isMainUserActive(localUser.id))) return null;
        return {
            id: localUser.id,
            email: localUser.email,
            phone: localUser.phoneNumber || undefined,
            name: localUser.name || undefined,
            avatar: normalizeSsoAvatarUrl(localUser.avatarUrl) ?? null,
            gender: localUser.gender === "male" || localUser.gender === "female" ? localUser.gender : null,
            role: localUser.role,
            tokenVersion: localUser.tokenVersion,
            dailyTestLimit: localUser.dailyTestLimit,
            dailyTestLimitCustomized: localUser.dailyTestLimitCustomized,
            membershipLevel: localUser.membershipLevel,
            totalSpent: localUser.totalSpent,
            totalSpentKnown: Boolean(localUser.profileSyncedAt) || localUser.totalSpent > 0,
        };
    }

    return sessionUserFromVerifiedPayload(payload);
}

export function isSsoConfigured(): boolean {
    return Boolean(SSO_CLIENT_ID && SSO_BASE_URL);
}
