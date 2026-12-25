import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser, normalizeSsoAvatarUrl, upsertLocalUser } from "@/lib/sso-auth";
import { maskPhone, resolveOfficialAccessToken, OFFICIAL_BASE_URL } from "@/lib/account-bff";
import { rateLimit } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";

const OFFICIAL_PROFILE_TIMEOUT_MS = 3000;
const PATCH_TIMEOUT_MS = 8000;
const PROFILE_SYNC_RATE_LIMIT = { maxRequests: 30, windowMs: 60_000 } as const;

const LOCAL_PROFILE_SELECT = {
    name: true,
    avatarUrl: true,
    gender: true,
    phoneNumber: true,
    membershipLevel: true,
    accountCreatedAt: true,
    birthday: true,
    hasPassword: true,
    profileSyncedAt: true,
    officialProfileSyncedAt: true,
} as const;

interface LocalProfileRow {
    name: string | null;
    avatarUrl: string | null;
    gender: string | null;
    phoneNumber: string | null;
    membershipLevel: string | null;
    accountCreatedAt: Date | null;
    birthday: string | null;
    hasPassword: boolean | null;
    profileSyncedAt: Date | null;
    officialProfileSyncedAt: Date | null;
}

type OfficialStatus = "ok" | "unavailable" | "unauthorized" | "cached" | "unknown";

interface OfficialProfileData {
    birthday?: string | null;
    hasPassword?: boolean | null;
    accountCreatedAt?: string | null;
    avatar?: string | null;
}

interface OfficialProfileResult {
    status: "ok" | "unavailable" | "unauthorized";
    data?: OfficialProfileData;
}

// GET: 默认只读本地快照（毫秒级返回，不阻塞于主站）；?sync=1 时才回源主站 userinfo，
// 并把生日/密码状态/主站账号创建时间/头像回写本地缓存，同时返回明确的 officialStatus。
// officialStatus 区分 ok/cached（本地有缓存）/unavailable（主站超时或异常）/unauthorized（官方凭证失效需重新登录）。
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user) {
        return NextResponse.json({ error: "unauthorized", message: "请先登录" }, { status: 401 });
    }

    const wantsSync = req.nextUrl?.searchParams?.get("sync") === "1";
    const rateKey = wantsSync ? `account-sync:${user.id}` : `account:${user.id}`;
    const limit = await rateLimit(
        rateKey,
        "default",
        wantsSync ? PROFILE_SYNC_RATE_LIMIT : { maxRequests: 60, windowMs: 60_000 }
    );
    if (!limit.success) {
        return NextResponse.json({ error: "rate_limited", message: "请求过于频繁，请稍后再试" }, { status: 429 });
    }

    try {
        if (!wantsSync) {
            const local = await prisma.user.findUnique({
                where: { id: user.id },
                select: LOCAL_PROFILE_SELECT,
            });
            return NextResponse.json(
                buildProfileResponse(local, local?.officialProfileSyncedAt ? "cached" : "unknown")
            );
        }

        const [localRow, official] = await Promise.all([
            prisma.user.findUnique({
                where: { id: user.id },
                select: LOCAL_PROFILE_SELECT,
            }),
            fetchOfficialProfile(req, user.id),
        ]);

        let local = localRow;
        if (local && official.status === "ok") {
            const data = official.data ?? {};
            const next: LocalProfileRow = { ...local };
            if ("avatar" in data) {
                next.avatarUrl = normalizeSsoAvatarUrl(data.avatar) ?? null;
            }
            if ("birthday" in data) {
                next.birthday = data.birthday ?? null;
            }
            if ("hasPassword" in data) {
                next.hasPassword = data.hasPassword ?? null;
            }
            if ("accountCreatedAt" in data) {
                const parsed = data.accountCreatedAt ? new Date(data.accountCreatedAt) : null;
                next.accountCreatedAt = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
            }
            next.profileSyncedAt = new Date();
            next.officialProfileSyncedAt = next.profileSyncedAt;

            const updateData: {
                avatarUrl?: string | null;
                birthday?: string | null;
                hasPassword?: boolean | null;
                accountCreatedAt?: Date | null;
                profileSyncedAt: Date;
                officialProfileSyncedAt: Date;
            } = {
                profileSyncedAt: next.profileSyncedAt,
                officialProfileSyncedAt: next.officialProfileSyncedAt,
            };
            if (next.avatarUrl !== local.avatarUrl) updateData.avatarUrl = next.avatarUrl;
            if (next.birthday !== local.birthday) updateData.birthday = next.birthday;
            if (next.hasPassword !== local.hasPassword) updateData.hasPassword = next.hasPassword;
            if (
                (next.accountCreatedAt?.getTime() ?? null) !==
                (local.accountCreatedAt?.getTime() ?? null)
            ) {
                updateData.accountCreatedAt = next.accountCreatedAt;
            }

            try {
                local = await prisma.user.update({
                    where: { id: user.id },
                    data: updateData,
                    select: LOCAL_PROFILE_SELECT,
                });
            } catch (err) {
                logger.warn("[account/profile] 官方资料同步到本地失败", {
                    userId: user.id,
                    error: String(err),
                });
                local = next;
            }
        }

        return NextResponse.json(buildProfileResponse(local, official.status));
    } catch (err) {
        logger.error("[account/profile] GET error:", err);
        return NextResponse.json({ error: "internal_error", message: "服务暂时不可用，请稍后再试" }, { status: 500 });
    }
}

function buildProfileResponse(local: LocalProfileRow | null, officialStatus: OfficialStatus) {
    return {
        nickname: local?.name ?? null,
        avatar: normalizeSsoAvatarUrl(local?.avatarUrl) ?? null,
        gender: local?.gender ?? null,
        phone: maskPhone(local?.phoneNumber),
        membershipLevel: local?.membershipLevel ?? null,
        accountCreatedAt: local?.accountCreatedAt ? local.accountCreatedAt.toISOString() : null,
        birthday: local?.birthday ?? null,
        hasPassword: local?.hasPassword ?? null,
        officialStatus,
        officialSyncedAt: local?.officialProfileSyncedAt
            ? local.officialProfileSyncedAt.toISOString()
            : null,
    };
}

/** 回源官网 userinfo 取生日/密码状态/账号创建时间/头像；超时或异常返回明确状态，不抛出 */
async function fetchOfficialProfile(
    req: NextRequest,
    userId: string
): Promise<OfficialProfileResult> {
    const token = await resolveOfficialAccessToken(req, userId);
    if (!token) return { status: "unauthorized" };
    try {
        const res = await fetch(`${OFFICIAL_BASE_URL}/api/oauth/userinfo`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
            signal: AbortSignal.timeout(OFFICIAL_PROFILE_TIMEOUT_MS),
        });
        if (res.status === 401) return { status: "unauthorized" };
        if (!res.ok) return { status: "unavailable" };
        const raw = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (!raw) return { status: "unavailable" };

        const data: OfficialProfileData = {};
        if ("avatar" in raw) {
            data.avatar = typeof raw.avatar === "string" && raw.avatar.trim() ? raw.avatar : null;
        }
        if ("birthday" in raw) {
            data.birthday = typeof raw.birthday === "string" && raw.birthday.trim() ? raw.birthday : null;
        }
        if (typeof raw.has_password === "boolean") {
            data.hasPassword = raw.has_password;
        }
        if ("account_created_at" in raw) {
            if (raw.account_created_at === null) {
                data.accountCreatedAt = null;
            } else if (typeof raw.account_created_at === "string") {
                const parsed = new Date(raw.account_created_at);
                if (!Number.isNaN(parsed.getTime())) data.accountCreatedAt = parsed.toISOString();
            }
        }
        return { status: "ok", data };
    } catch {
        return { status: "unavailable" };
    }
}

function isHttpUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
    } catch {
        return false;
    }
}

function isIsoDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const patchSchema = z
    .object({
        nickname: z.string().trim().min(1, "昵称不能为空").max(20, "昵称最长 20 个字符").optional(),
        avatar: z.string().refine(isHttpUrl, "头像必须是 http(s) URL").optional(),
        birthday: z.string().refine(isIsoDate, "生日格式应为 YYYY-MM-DD").nullish(),
        gender: z.enum(["male", "female"]).nullish(),
    })
    .refine(
        (obj) => obj.nickname !== undefined || obj.avatar !== undefined ||
            obj.birthday !== undefined || obj.gender !== undefined,
        { message: "至少提供一项待更新字段" }
    );

// PATCH: 校验后代理官网 PATCH /api/oauth/userinfo（Bearer 转发），
// 成功后把昵称/头像/性别同步回本地副本；birthday_locked 透传 403。
export async function PATCH(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user) {
        return NextResponse.json({ error: "unauthorized", message: "请先登录" }, { status: 401 });
    }

    // 写操作限流略严于读操作
    const limit = await rateLimit(`account-write:${user.id}`, "default", { maxRequests: 20, windowMs: 60_000 });
    if (!limit.success) {
        return NextResponse.json({ error: "rate_limited", message: "操作过于频繁，请稍后再试" }, { status: 429 });
    }

    let rawBody: unknown;
    try {
        rawBody = await req.json();
    } catch {
        return NextResponse.json({ error: "validation_error", message: "请求体不是合法的 JSON" }, { status: 400 });
    }

    const parsed = patchSchema.safeParse(rawBody);
    if (!parsed.success) {
        const message = parsed.error.issues[0]?.message || "参数校验失败";
        return NextResponse.json({ error: "validation_error", message }, { status: 400 });
    }

    const token = await resolveOfficialAccessToken(req, user.id);
    if (!token) {
        return NextResponse.json({ error: "unauthorized", message: "登录已过期，请重新登录" }, { status: 401 });
    }

    let res: Response;
    try {
        res = await fetch(`${OFFICIAL_BASE_URL}/api/oauth/userinfo`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(parsed.data),
            cache: "no-store",
            signal: AbortSignal.timeout(PATCH_TIMEOUT_MS),
        });
    } catch (err) {
        logger.warn("[account/profile] PATCH 官网不可达", { error: String(err) });
        return NextResponse.json({ error: "upstream_error", message: "官网服务连接失败，请稍后再试" }, { status: 502 });
    }

    const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        nickname?: string | null;
        avatar?: string | null;
        gender?: "male" | "female" | null;
        birthday?: string | null;
        has_password?: boolean;
        account_created_at?: string | null;
        error?: string;
        error_description?: string;
        message?: string;
    } | null;

    if (res.status === 401) {
        return NextResponse.json({ error: "unauthorized", message: "登录已过期，请重新登录" }, { status: 401 });
    }
    if (res.status === 403) {
        if (data?.error === "birthday_locked") {
            return NextResponse.json(
                { error: "birthday_locked", message: "生日修改次数已用完，如需修改请联系客服" },
                { status: 403 }
            );
        }
        if (data?.error === "insufficient_scope") {
            // 多为 client 未配置 profile:write scope（官网后台/子站 NEXT_PUBLIC_SSO_SCOPES），
            // 用 error 级日志保证配置缺失可被发现
            logger.error("[account/profile] PATCH 官网拒绝：insufficient_scope（请检查 client scopes 配置）");
        }
        return NextResponse.json({ error: "forbidden", message: "当前账号没有修改资料的权限" }, { status: 403 });
    }
    if (!res.ok || !data) {
        if (res.status >= 400 && res.status < 500) {
            return NextResponse.json(
                {
                    error: data?.error || "upstream_rejected",
                    message: data?.error_description || data?.message || "资料修改未通过校验，请检查后重试",
                },
                { status: res.status }
            );
        }
        logger.warn("[account/profile] PATCH 官网响应异常", { status: res.status });
        return NextResponse.json({ error: "upstream_error", message: "官网服务暂时不可用，请稍后再试" }, { status: 502 });
    }
    if (data.success === false) {
        return NextResponse.json(
            { error: data.error || "profile_update_failed", message: data.message || "资料保存未成功" },
            { status: 400 }
        );
    }

    // 头像响应统一归一化（主站可能返回 /uploads/... 相对路径，直接给前端会解析到子站域名导致破图）
    const normalizedAvatar = normalizeSsoAvatarUrl(data.avatar) ?? null;

    // 同步本地副本（含生日与官方字段缓存），并刷新 profileSyncedAt
    try {
        await upsertLocalUser(
            { sub: user.id } as Parameters<typeof upsertLocalUser>[0],
            {
                nickname: typeof data.nickname === "string" ? data.nickname : undefined,
                // 三态透传：未下发不动本地；null/空串清除本地头像
                avatar: data.avatar,
                ...(data.gender !== undefined ? { gender: data.gender } : {}),
                ...("birthday" in data ? { birthday: data.birthday ?? null } : {}),
                ...(typeof data.has_password === "boolean" ? { hasPassword: data.has_password } : {}),
                ...(typeof data.account_created_at === "string"
                    ? { accountCreatedAt: data.account_created_at }
                    : {}),
            },
            { profileSyncedAt: new Date() }
        );
    } catch (err) {
        // 官网已更新成功，本地同步失败不阻断本次响应
        logger.warn("[account/profile] PATCH 本地副本同步失败", { userId: user.id, error: String(err) });
    }

    return NextResponse.json({
        nickname: data.nickname ?? null,
        avatar: normalizedAvatar,
        gender: data.gender ?? null,
        birthday: data.birthday ?? null,
    });
}
