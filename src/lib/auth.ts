import { compare, hash } from 'bcryptjs';
import { NextResponse } from 'next/server';
import { createHash } from 'crypto';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
    AUTH_COOKIE_NAME,
    AUTH_REFRESH_COOKIE_NAME,
    getJwtSecret,
    signToken,
    signRefreshToken,
    verifyToken,
    verifyRefreshToken,
    verifyTokenDetailed,
    accessCookieOptions,
    refreshCookieOptions,
    type VerifyTokenResult,
    type TokenVerificationError,
} from '@/lib/auth-config';
import { generateCsrfToken, CSRF_COOKIE_NAME } from '@/lib/csrf';
import { SSO_INSECURE_LOCAL_DEV } from '@/lib/sso-config';
import { isDisabledUser } from '@/lib/permissions';
import { logger } from '@/lib/logger';
import {
    consumeOnce,
    getDistributedStateMode,
    release,
} from '@/lib/distributed-state';
import { decodeSharedSecret, encodeSharedSecret } from '@/lib/shared-crypto';
import {
    poisonVersionedValue,
    readVersionedValue,
    writeVersionedValue,
} from '@/lib/versioned-shared-state';

export {
    AUTH_COOKIE_NAME,
    AUTH_REFRESH_COOKIE_NAME,
    getJwtSecret,
    signToken,
    signRefreshToken,
    verifyToken,
    verifyTokenDetailed,
    accessCookieOptions,
    refreshCookieOptions,
    type VerifyTokenResult,
    type TokenVerificationError,
};

export async function hashPassword(plain: string): Promise<string> {
    return hash(plain, 12);
}

export async function verifyPassword(plain: string, hashed: string): Promise<boolean> {
    return compare(plain, hashed);
}

export interface SessionUser {
    id: string;
    email?: string | null;
    phone?: string | null;
    name?: string;
    avatar?: string | null;
    gender?: "male" | "female" | null;
    role: string;
    tokenVersion: number;
    dailyTestLimit?: number | null;
    /** 管理员是否显式设置过 dailyTestLimit（true=按管理员值覆盖会员额度；false/null=沿用会员默认） */
    dailyTestLimitCustomized?: boolean | null;
    /** SSO 会员等级（REGULAR 普通/SILVER 银卡/GOLD 金卡/DIAMOND 钻石），null/未知视为普通；历史值 ADVANCED 按金卡兜底 */
    membershipLevel?: string | null;
    /** 主站累计消费金额（元），用于 SILVER 银卡测肤加赠 */
    totalSpent?: number | null;
    /** totalSpent 是否来自已同步的主站数据；false 时额度按普通档保守计算 */
    totalSpentKnown?: boolean;
}

export async function incrementTokenVersion(userId: string): Promise<number | null> {
    try {
        const updated = await prisma.user.update({
            where: { id: userId },
            data: { tokenVersion: { increment: 1 } },
            select: { tokenVersion: true }
        });
        return updated.tokenVersion;
    } catch (error) {
        console.error(`[auth] Failed to increment tokenVersion for user ${userId}:`, error);
        return null;
    }
}

function hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
}

type RefreshTokenDb = Pick<Prisma.TransactionClient, "refreshToken">;

async function saveRefreshTokenToDb(
    userId: string,
    token: string,
    db: RefreshTokenDb = prisma,
    options?: { oauthSessionId?: string; familyId?: string }
): Promise<void> {
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await db.refreshToken.create({
        data: {
            userId,
            token: tokenHash,
            expiresAt,
            oauthSessionId: options?.oauthSessionId ?? null,
            familyId: options?.familyId ?? null,
        },
    });
}

export interface IssuedLocalSession {
    accessToken: string;
    refreshToken: string;
    csrfToken: string;
}

export async function issueLocalSession(user: {
    id: string;
    email?: string | null;
    phone?: string | null;
    name?: string | null;
    role: string;
    tokenVersion: number;
    dailyTestLimit?: number | null;
}, db: RefreshTokenDb = prisma, options?: { oauthSessionId?: string; familyId?: string }): Promise<IssuedLocalSession | null> {
    try {
        const csrfToken = generateCsrfToken();
        const oauthSessionId = options?.oauthSessionId;
        // 新登录生成 familyId；轮转时传入旧 token 的 familyId，保证同一家族可被整体吊销。
        const familyId = options?.familyId ?? crypto.randomUUID();
        const accessToken = await signToken({
            sub: user.id,
            email: user.email ?? null,
            phone: user.phone ?? null,
            name: user.name,
            role: user.role,
            tokenVersion: user.tokenVersion,
            dailyTestLimit: user.dailyTestLimit ?? null,
            csrf: csrfToken,
            ...(oauthSessionId ? { oauthSessionId } : {}),
        }, "30m");

        const refreshToken = await signRefreshToken({
            sub: user.id,
            tokenVersion: user.tokenVersion,
            ...(oauthSessionId ? { oauthSessionId } : {}),
        });

        await saveRefreshTokenToDb(user.id, refreshToken, db, {
            ...options,
            familyId,
        });
        return { accessToken, refreshToken, csrfToken };
    } catch (err) {
        logger.error("[auth] Failed to issue local session", { userId: user.id, error: err });
        return null;
    }
}

/** 把已签发的本地双 Token + CSRF 写入响应 Cookie。 */
export function applyLocalSessionCookies(
    response: NextResponse,
    issued: IssuedLocalSession,
    secure: boolean = true
): void {
    response.cookies.set(AUTH_COOKIE_NAME, issued.accessToken, accessCookieOptions(secure));
    response.cookies.set(AUTH_REFRESH_COOKIE_NAME, issued.refreshToken, refreshCookieOptions(secure));
    response.cookies.set(CSRF_COOKIE_NAME, issued.csrfToken, {
        httpOnly: false,
        secure,
        sameSite: "strict" as const,
        path: "/",
        maxAge: 30 * 24 * 60 * 60,
    });
}

/**
 * 签发子站本地双 Token session（access + refresh + csrf）。
 */
export async function signLocalSession(
    response: NextResponse,
    user: {
        id: string;
        email?: string | null;
        phone?: string | null;
        name?: string | null;
        role: string;
        tokenVersion: number;
        dailyTestLimit?: number | null;
    },
    options?: { secure?: boolean; oauthSessionId?: string }
): Promise<boolean> {
    const secure = options?.secure ?? true;
    const issued = await issueLocalSession(user, prisma, { oauthSessionId: options?.oauthSessionId });
    if (!issued) return false;

    applyLocalSessionCookies(response, issued, secure);

    logger.info("[auth] Local session signed", {
        userId: user.id,
        authCookieName: AUTH_COOKIE_NAME,
        refreshCookieName: AUTH_REFRESH_COOKIE_NAME,
        csrfCookieName: CSRF_COOKIE_NAME,
        secure,
    });
    return true;
}

type LocalRotationValue = { user: SessionUser; issued: IssuedLocalSession; cacheVersion?: number };
type LocalRotatedSession = LocalRotationValue | null;

const localRefreshInflight = new Map<string, Promise<LocalRotatedSession>>();
const poisonedLocalRefreshTokens = new Set<string>();
/**
 * 旧 refresh token -> 刚签发的轮换结果（内存模式）。
 * 并发标签页/重试可能在 cookie 落地前再次提交旧 token；在宽限期内返回同一结果，
 * 而不是误判为重放并吊销整个 token family。
 */
const recentLocalRotationResults = new Map<
    string,
    { result: LocalRotationValue; expiresAt: number }
>();
const LOCAL_REFRESH_RESULT_TTL_MS = 30_000;
const LOCAL_REFRESH_REPLAY_GRACE_MS = 30_000;
const LOCAL_REFRESH_REPLAY_CACHE_MAX = 200;
const LOCAL_REFRESH_STATE = "local-refresh-state-v2";

function withLocalCacheVersion(result: LocalRotatedSession, version: number): LocalRotatedSession {
    return result ? { ...result, cacheVersion: version } : null;
}

function rememberLocalRotation(refreshToken: string, result: LocalRotationValue): void {
    const now = Date.now();
    for (const [key, entry] of recentLocalRotationResults) {
        if (entry.expiresAt <= now) recentLocalRotationResults.delete(key);
    }
    if (recentLocalRotationResults.size >= LOCAL_REFRESH_REPLAY_CACHE_MAX) {
        const oldest = recentLocalRotationResults.keys().next().value;
        if (oldest) recentLocalRotationResults.delete(oldest);
    }
    recentLocalRotationResults.set(refreshToken, {
        result,
        expiresAt: now + LOCAL_REFRESH_REPLAY_GRACE_MS,
    });
}

function readRecentLocalRotation(refreshToken: string): LocalRotationValue | null {
    const entry = recentLocalRotationResults.get(refreshToken);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
        recentLocalRotationResults.delete(refreshToken);
        return null;
    }
    return entry.result;
}

function clearRecentLocalRotationsForUser(userId: string): void {
    for (const [key, entry] of recentLocalRotationResults) {
        if (entry.result?.user.id === userId) recentLocalRotationResults.delete(key);
    }
}

function decodeLocalRotationValue(value: string | null): LocalRotatedSession {
    if (value === null) return null;
    try {
        return decodeSharedSecret<LocalRotatedSession>(value, "local-refresh-result");
    } catch {
        return null;
    }
}

async function readLocalRotation(refreshToken: string) {
    const cached = await readVersionedValue<string | null>(LOCAL_REFRESH_STATE, hashToken(refreshToken));
    return {
        available: cached.available,
        version: cached.state.version,
        poisoned: cached.state.poisoned,
        found: cached.state.found,
        result: decodeLocalRotationValue(cached.state.value),
    };
}

async function rotateLocalSessionCoordinated(refreshToken: string): Promise<LocalRotatedSession> {
    if (poisonedLocalRefreshTokens.has(refreshToken)) return null;

    // 宽限期重放：并发标签页/网络重试提交旧 token 时返回同一次轮换结果，
    // 避免把正常并发误判为 token 重放并吊销整个 family。
    const recent = readRecentLocalRotation(refreshToken);
    if (recent) return recent;

    if (getDistributedStateMode() === "memory") {
        const rotated = await rotateLocalSessionInternal(refreshToken);
        if (rotated && poisonedLocalRefreshTokens.has(refreshToken)) {
            await revokeLocalRefreshToken(rotated.issued.refreshToken);
            return null;
        }
        if (rotated) rememberLocalRotation(refreshToken, rotated);
        return rotated;
    }

    const cached = await readLocalRotation(refreshToken);
    if (!cached.available || cached.poisoned) return null;
    if (cached.found) {
        if (cached.result) rememberLocalRotation(refreshToken, cached.result);
        return withLocalCacheVersion(cached.result, cached.version);
    }

    const key = hashToken(refreshToken);
    const locked = await consumeOnce("local-refresh-lock", key, 15_000);
    if (!locked) {
        for (let attempt = 0; attempt < 40; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            const waiting = await readLocalRotation(refreshToken);
            if (!waiting.available || waiting.poisoned) return null;
            if (waiting.found) return withLocalCacheVersion(waiting.result, waiting.version);
        }
        return null;
    }

    try {
        const rotated = await rotateLocalSessionInternal(refreshToken);
        const latest = await readLocalRotation(refreshToken);
        if (!latest.available || latest.poisoned) {
            if (rotated) await revokeLocalRefreshToken(rotated.issued.refreshToken);
            return null;
        }
        if (latest.found) {
            if (latest.result) rememberLocalRotation(refreshToken, latest.result);
            return withLocalCacheVersion(latest.result, latest.version);
        }
        if (rotated) rememberLocalRotation(refreshToken, rotated);
        const encoded = rotated === null ? null : encodeSharedSecret(rotated, "local-refresh-result");
        const written = await writeVersionedValue(
            LOCAL_REFRESH_STATE,
            key,
            latest.version,
            { poisoned: false, hasValue: true, value: encoded },
            LOCAL_REFRESH_RESULT_TTL_MS
        );
        return written.success ? withLocalCacheVersion(rotated, written.version) : null;
    } finally {
        await release("local-refresh-lock", key).catch(() => undefined);
    }
}

export async function assertLocalRotationCurrent(
    refreshToken: string,
    rotated: LocalRotationValue
): Promise<boolean> {
    if (rotated.cacheVersion === undefined || getDistributedStateMode() === "memory") return true;
    const current = await readLocalRotation(refreshToken);
    return current.available && !current.poisoned && current.version === rotated.cacheVersion;
}

export async function poisonLocalRefreshCache(refreshToken: string): Promise<boolean> {
    poisonedLocalRefreshTokens.add(refreshToken);
    recentLocalRotationResults.delete(refreshToken);
    // 同一用户的其他旧 token 轮换缓存也一并失效：退出登录可能拿到的是刚轮换后的
    // 新 refresh token，而宽限期缓存仍挂在旧 token 上，必须按 sub 清理。
    try {
        const payload = await verifyRefreshToken(refreshToken);
        const sub = typeof payload?.sub === "string" ? payload.sub : null;
        if (sub) clearRecentLocalRotationsForUser(sub);
    } catch {
        // 令牌不可解析时仅清理当前 key
    }
    setTimeout(() => poisonedLocalRefreshTokens.delete(refreshToken), LOCAL_REFRESH_RESULT_TTL_MS);
    if (getDistributedStateMode() === "memory") return true;
    const poisoned = await poisonVersionedValue<string | null>(
        LOCAL_REFRESH_STATE,
        hashToken(refreshToken),
        LOCAL_REFRESH_RESULT_TTL_MS
    );
    if (!poisoned.success) return false;
    const cached = decodeLocalRotationValue(poisoned.previous?.value ?? null);
    return cached ? revokeLocalRefreshToken(cached.issued.refreshToken) : true;
}

export function rotateLocalSession(refreshToken: string): Promise<LocalRotatedSession> {
    const existing = localRefreshInflight.get(refreshToken);
    if (existing) return existing;

    const task = rotateLocalSessionCoordinated(refreshToken);
    localRefreshInflight.set(refreshToken, task);
    return task.finally(() => {
        localRefreshInflight.delete(refreshToken);
    });
}

async function rotateLocalSessionInternal(
    refreshToken: string
): Promise<{ user: SessionUser; issued: IssuedLocalSession } | null> {
    try {
        if (poisonedLocalRefreshTokens.has(refreshToken)) return null;
        const payload = await verifyRefreshToken(refreshToken);
        const sub = typeof payload?.sub === "string" ? payload.sub : null;
        if (!sub) return null;

        const rotated = await prisma.$transaction(async (tx) => {
            const tokenHash = hashToken(refreshToken);
            // 先读到家族信息：旧数据可能没有 familyId（升级前签发），
            // 本次轮转补写一个新 familyId，保证后继 token 可归族。
            const existing = await tx.refreshToken.findFirst({
                where: { token: tokenHash, userId: sub },
                select: { familyId: true, oauthSessionId: true, revokedAt: true },
            });
            const familyId = existing?.familyId ?? crypto.randomUUID();

            // 按 token 哈希一次性撤销所有匹配行：历史上同一秒签发的重复 token
            // 不能只撤销其中一行，否则旧 token 仍可重放。
            const consumed = await tx.refreshToken.updateMany({
                where: {
                    token: tokenHash,
                    userId: sub,
                    revokedAt: null,
                    expiresAt: { gt: new Date() },
                },
                data: { revokedAt: new Date(), familyId },
            });
            if (consumed.count === 0) {
                // Refresh token 重放：该 token 已被轮换/撤销过，仍被再次提交。
                // 只吊销同一 family（或同一 SSO session 的旧数据），不能吊销该用户
                // 之后重新登录产生的新 family，否则旧 token 泄漏可被用来反复踢下线。
                if (existing?.revokedAt) {
                    const familyWhere = existing.familyId
                        ? { userId: sub, familyId: existing.familyId, revokedAt: null }
                        : existing.oauthSessionId
                            ? { userId: sub, oauthSessionId: existing.oauthSessionId, revokedAt: null }
                            : null;
                    if (familyWhere) {
                        await tx.refreshToken.updateMany({
                            where: familyWhere,
                            data: { revokedAt: new Date() },
                        });
                    }
                    logger.warn("[auth] Refresh token replay detected; revoked token family", {
                        userId: sub,
                        familyId: existing.familyId ?? null,
                        oauthSessionId: existing.oauthSessionId ?? null,
                        familyResolved: Boolean(familyWhere),
                    });
                }
                return null;
            }

            const dbUser = await tx.user.findUnique({
                where: { id: sub },
                select: {
                    id: true,
                    email: true,
                    phoneNumber: true,
                    name: true,
                    avatarUrl: true,
                    gender: true,
                    role: true,
                    tokenVersion: true,
                    dailyTestLimit: true,
                    dailyTestLimitCustomized: true,
                    membershipLevel: true,
                    totalSpent: true,
                },
            });
            if (!dbUser || isDisabledUser(dbUser.role)) return null;
            if (typeof payload?.tokenVersion === "number" && payload.tokenVersion !== dbUser.tokenVersion) {
                return null;
            }

            const user: SessionUser = {
                id: dbUser.id,
                email: dbUser.email,
                phone: dbUser.phoneNumber,
                name: dbUser.name ?? undefined,
                avatar: dbUser.avatarUrl,
                gender: dbUser.gender === "male" || dbUser.gender === "female" ? dbUser.gender : null,
                role: dbUser.role,
                tokenVersion: dbUser.tokenVersion,
                dailyTestLimit: dbUser.dailyTestLimit,
                dailyTestLimitCustomized: dbUser.dailyTestLimitCustomized,
                membershipLevel: dbUser.membershipLevel,
                totalSpent: dbUser.totalSpent,
            };

            const issued = await issueLocalSession(user, tx, {
                oauthSessionId: typeof payload?.oauthSessionId === "string" ? payload.oauthSessionId : undefined,
                familyId,
            });
            if (!issued) throw new Error("Failed to issue rotated local session");
            return { user, issued };
        });
        if (!rotated) return null;

        if (poisonedLocalRefreshTokens.has(refreshToken)) {
            await revokeLocalRefreshToken(rotated.issued.refreshToken);
            return null;
        }

        return rotated;
    } catch (err) {
        logger.warn("[auth] Local session rotation failed", { error: String(err) });
        return null;
    }
}

/**
 * 清除子站本地 session Cookie（双 token + CSRF）。
 *
 * 不能用 response.cookies.delete()：其序列化结果不含 Secure 属性，
 * 而浏览器对 __Host- 前缀 Cookie 的删除指令同样强制校验前缀规则
 *（Secure + Path=/ + 无 Domain），缺 Secure 的删除会被静默拒绝，
 * 导致登出后本地 JWT 存活、被 /api/auth/me 的本地会话兜底"复活"登录态。
 * 删除属性必须与签发侧（signLocalSession）保持一致。
 */
export function clearLocalSession(response: NextResponse): void {
    const secure = !SSO_INSECURE_LOCAL_DEV;
    response.cookies.set(AUTH_COOKIE_NAME, "", { ...accessCookieOptions(secure), maxAge: 0 });
    response.cookies.set(AUTH_REFRESH_COOKIE_NAME, "", { ...refreshCookieOptions(secure), maxAge: 0 });
    response.cookies.set(CSRF_COOKIE_NAME, "", {
        httpOnly: false,
        secure,
        sameSite: "strict" as const,
        path: "/",
        maxAge: 0,
    });
}

/**
 * 撤销本地 refresh token（登出时调用）：按哈希标记 revokedAt。
 * 表保留记录供审计，由 data-cleanup 定时清除过期/已撤销数据。
 */
export async function revokeLocalRefreshToken(token: string): Promise<boolean> {
    try {
        await prisma.refreshToken.updateMany({
            where: { token: hashToken(token), revokedAt: null },
            data: { revokedAt: new Date() },
        });
        return true;
    } catch (err) {
        logger.warn("[auth] Failed to revoke local refresh token", { error: String(err) });
        return false;
    }
}

export async function revokeAllLocalRefreshTokens(
    userId: string,
    db: RefreshTokenDb = prisma
): Promise<number> {
    clearRecentLocalRotationsForUser(userId);
    const result = await db.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
    });
    return result.count;
}

export async function revokeLocalSessionBySid(userId: string, oauthSessionId: string): Promise<number> {
    clearRecentLocalRotationsForUser(userId);
    const result = await prisma.refreshToken.updateMany({
        where: { userId, oauthSessionId, revokedAt: null },
        data: { revokedAt: new Date() },
    });
    return result.count;
}

export async function revokeAllLocalSessionsAndInvalidateAccess(userId: string): Promise<number> {
    clearRecentLocalRotationsForUser(userId);
    return prisma.$transaction(async (tx) => {
        const result = await tx.refreshToken.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
        });
        await tx.user.updateMany({
            where: { id: userId },
            data: { tokenVersion: { increment: 1 } },
        });
        return result.count;
    });
}
