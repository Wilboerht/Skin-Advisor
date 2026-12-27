import prisma from "@/lib/prisma";
import { createSignedInternalApiHeaders } from "@/lib/internal-api";
import { logger } from "@/lib/logger";

const SYNC_PATH = "/api/internal/user-consent/sync";
const PENDING_KEY_PREFIX = "consent_sync_pending:";
const MAX_ATTEMPTS = 20;

export function mainConsentSyncPendingKey(userId: string): string {
    return `${PENDING_KEY_PREFIX}${userId}`;
}

export type MainConsentSyncAction = "grant" | "revoke";

export interface MainConsentSyncPayload {
    userId: string;
    action: MainConsentSyncAction;
    document?: string;
}

export type MainConsentSyncResult = "ok" | "skipped" | "failed";

function pendingKey(userId: string): string {
    return mainConsentSyncPendingKey(userId);
}

function officialBaseUrl(): string {
    return (process.env.OFFICIAL_API_URL || "https://nihplod.cn").replace(/\/+$/, "");
}

function scopesFor(document?: string): string[] {
    if (document === "PRIVACY") return ["privacy"];
    if (document === "TERMS") return ["terms"];
    return ["privacy", "terms"];
}

/**
 * 通过 HMAC 内部接口把法律同意授予/撤回同步到主站（不依赖用户 access token，可由 cron 重试）。
 * - 网络/超时/5xx/429 重试一次；
 * - 4xx/未配置密钥返回 skipped（无法通过重试恢复，仅告警不阻断本地）；
 * - 最终失败返回 failed，调用方应落持久化重试队列。
 */
export async function syncMainLegalConsentViaInternal(
    payload: MainConsentSyncPayload
): Promise<MainConsentSyncResult> {
    const body = JSON.stringify({
        userId: payload.userId,
        action: payload.action,
        scopes: scopesFor(payload.document),
    });
    for (let attempt = 1; attempt <= 2; attempt++) {
        let signed: Awaited<ReturnType<typeof createSignedInternalApiHeaders>>;
        try {
            signed = await createSignedInternalApiHeaders("advisor", "POST", SYNC_PATH, body);
        } catch (error) {
            logger.warn("[MainConsentSync] 内部签名失败", { error: String(error) });
            return "skipped";
        }
        if (!signed) {
            logger.warn("[MainConsentSync] 未配置内部 API 密钥，跳过主站同意同步");
            return "skipped";
        }
        try {
            const res = await fetch(`${officialBaseUrl()}${SYNC_PATH}`, {
                method: "POST",
                headers: { ...signed.headers, "Content-Type": "application/json" },
                body,
                signal: AbortSignal.timeout(4000),
                cache: "no-store",
            });
            if (res.ok) return "ok";
            if (res.status >= 500 || res.status === 429) {
                if (attempt < 2) {
                    await new Promise((resolve) => setTimeout(resolve, 250));
                    continue;
                }
                logger.warn("[MainConsentSync] 主站同意同步失败", {
                    status: res.status,
                    action: payload.action,
                });
                return "failed";
            }
            // 4xx（密钥/部署未就绪/参数错误）也不静默丢弃：入队重试并告警，避免法律同意长期单边状态
            logger.warn("[MainConsentSync] 主站同意同步被拒绝，进入重试队列", {
                status: res.status,
                action: payload.action,
            });
            return "failed";
        } catch (error) {
            if (attempt < 2) {
                await new Promise((resolve) => setTimeout(resolve, 250));
                continue;
            }
            logger.warn("[MainConsentSync] 主站同意同步异常", {
                error: String(error),
                action: payload.action,
            });
            return "failed";
        }
    }
    return "failed";
}

function settingStoreAvailable(): boolean {
    const store = (prisma as unknown as {
        setting?: { upsert?: unknown; findMany?: unknown; deleteMany?: unknown };
    }).setting;
    return Boolean(store?.upsert && store?.findMany && store?.deleteMany);
}

/**
 * 将失败同步写入持久化队列（Setting 表，无需迁移）。
 * 使用原子 upsert 直接覆盖为最新意图（attempts 从 0 重新计），避免 findUnique→upsert 并发竞态。
 */
export async function enqueueMainConsentSync(payload: MainConsentSyncPayload): Promise<boolean> {
    if (!settingStoreAvailable()) return false;
    try {
        const value = {
            action: payload.action,
            document: payload.document,
            attempts: 0,
            updatedAt: new Date().toISOString(),
        };
        await prisma.setting.upsert({
            where: { key: pendingKey(payload.userId) },
            create: { key: pendingKey(payload.userId), value },
            update: { value },
        });
        return true;
    } catch (error) {
        logger.error("[MainConsentSync] 写入重试队列失败", { error: String(error) });
        return false;
    }
}

export async function clearMainConsentSyncPending(userId: string): Promise<void> {
    if (!settingStoreAvailable()) return;
    try {
        await prisma.setting.deleteMany({ where: { key: pendingKey(userId) } });
    } catch {
        // ignore
    }
}

/**
 * 即时同步：成功/无需同步则清理旧队列并返回 ok；可重试失败则入队并返回 queued；
 * 仅当既同步失败又入队失败时返回 failed（调用方返回 502 让用户重试）。
 */
export async function syncOrQueueMainConsent(
    payload: MainConsentSyncPayload
): Promise<"ok" | "queued" | "failed"> {
    const result = await syncMainLegalConsentViaInternal(payload);
    if (result === "ok") {
        await clearMainConsentSyncPending(payload.userId);
        return "ok";
    }
    if (result === "skipped") {
        // 未配置内部密钥：不清理已有队列，并确保当前意图进入持久化队列；
        // 环境修复后由 cron 自动重放（配置缺失期间 cron 会保留队列行等待恢复）。
        await enqueueMainConsentSync(payload);
        return "ok";
    }
    const queued = await enqueueMainConsentSync(payload);
    return queued ? "queued" : "failed";
}

/** cron：重放队列中待同步的主站同意状态，最多重试 MAX_ATTEMPTS 次 */
export async function processPendingMainConsentSync(
    options: { limit?: number } = {}
): Promise<{ processed: number; synced: number; failed: number; dropped: number }> {
    const stats = { processed: 0, synced: 0, failed: 0, dropped: 0 };
    if (!settingStoreAvailable()) return stats;
    let rows: Array<{ key: string; value: unknown }> = [];
    try {
        rows = await prisma.setting.findMany({
            where: { key: { startsWith: PENDING_KEY_PREFIX } },
            orderBy: { updatedAt: "asc" },
            take: Math.max(1, Math.min(50, options.limit ?? 20)),
        });
    } catch (error) {
        logger.warn("[MainConsentSync] 读取重试队列失败", { error: String(error) });
        return stats;
    }
    for (const row of rows) {
        stats.processed += 1;
        const userId = row.key.slice(PENDING_KEY_PREFIX.length);
        const value = (row.value ?? {}) as {
            action?: unknown;
            document?: unknown;
            attempts?: unknown;
        };
        const action = value.action === "grant" || value.action === "revoke" ? value.action : null;
        const document = typeof value.document === "string" ? value.document : undefined;
        const attempts = typeof value.attempts === "number" && Number.isFinite(value.attempts)
            ? value.attempts
            : 0;
        if (!userId || !action) {
            await prisma.setting.deleteMany({ where: { key: row.key } }).catch(() => {});
            stats.dropped += 1;
            continue;
        }
        const result = await syncMainLegalConsentViaInternal({ userId, action, document });
        if (result === "skipped") {
            // 内部密钥未配置时整批重试无意义：保留队列行，等待配置恢复后再处理
            stats.failed += 1;
            break;
        }
        if (result === "ok") {
            await prisma.setting.deleteMany({ where: { key: row.key } }).catch(() => {});
            stats.synced += 1;
            continue;
        }
        if (attempts + 1 >= MAX_ATTEMPTS) {
            await prisma.setting.deleteMany({ where: { key: row.key } }).catch(() => {});
            logger.error("[MainConsentSync] 同意同步重试耗尽，已丢弃", {
                userId,
                action,
                attempts: attempts + 1,
            });
            stats.dropped += 1;
            continue;
        }
        await prisma.setting
            .update({
                where: { key: row.key },
                data: {
                    value: {
                        action,
                        document,
                        attempts: attempts + 1,
                        updatedAt: new Date().toISOString(),
                    },
                },
            })
            .catch(() => {});
        stats.failed += 1;
    }
    return stats;
}
