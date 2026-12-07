import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { decodeJwt } from "jose";
import prisma from "@/lib/prisma";
import { getJwtSecret } from "@/lib/auth-config";
import { SSO_SERVER_BASE_URL } from "@/lib/sso-config";
import { logger } from "@/lib/logger";

export type SsoRevocationTokenType = "refresh_token" | "access_token";

const RETRY_DELAY_FLOOR_MS = 60_000;
const RETRY_DELAY_CAP_MS = 60 * 60_000;

function hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
}

function deriveKey(material: string | Uint8Array, purpose: string): Buffer {
    return createHash("sha256")
        .update(`${purpose}:`)
        .update(material)
        .digest();
}

/**
 * 加密候选密钥（按优先级排序）。
 *
 * - 配置 SSO_REVOCATION_ENCRYPTION_KEY 时优先使用稳定独立密钥：轮换 JWT_SECRET
 *   不会让队列中的撤销任务变成无法解密的孤儿；
 * - 始终保留旧 JWT_SECRET 派生密钥作为回退，保证升级前已入队的任务仍能重试。
 */
function encryptionKeys(): Buffer[] {
    const keys: Buffer[] = [];
    const stable = process.env.SSO_REVOCATION_ENCRYPTION_KEY?.trim();
    if (stable) keys.push(deriveKey(stable, "sso-revocation-task-v2"));
    keys.push(deriveKey(getJwtSecret(), "sso-revocation-task-v1"));
    return keys;
}

function encryptToken(token: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKeys()[0], iv);
    const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

function decryptToken(payload: string): string {
    const [iv, tag, encrypted] = payload.split(".");
    if (!iv || !tag || !encrypted) throw new Error("Invalid revocation task ciphertext");
    let lastError: unknown;
    for (const key of encryptionKeys()) {
        try {
            const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
            decipher.setAuthTag(Buffer.from(tag, "base64url"));
            return Buffer.concat([
                decipher.update(Buffer.from(encrypted, "base64url")),
                decipher.final(),
            ]).toString("utf8");
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError instanceof Error ? lastError : new Error("Unable to decrypt revocation task");
}

function tokenExpiresAt(token: string, tokenType: SsoRevocationTokenType): Date {
    try {
        const exp = decodeJwt(token).exp;
        if (typeof exp === "number") return new Date(exp * 1000);
    } catch {
        // Use the bounded fallback below.
    }
    const ttlMs = tokenType === "refresh_token" ? 30 * 24 * 60 * 60_000 : 8 * 60 * 60_000;
    return new Date(Date.now() + ttlMs);
}

interface RevocationAttemptResult {
    success: boolean;
    permanent: boolean;
    status?: number;
}

async function attemptRevocation(
    token: string,
    tokenType: SsoRevocationTokenType
): Promise<RevocationAttemptResult> {
    const clientId = process.env.NEXT_PUBLIC_SSO_CLIENT_ID;
    const clientSecret = process.env.SSO_CLIENT_SECRET;
    if (!clientId || !clientSecret) return { success: false, permanent: true };

    const body = new URLSearchParams({
        token,
        token_type_hint: tokenType,
        client_id: clientId,
        client_secret: clientSecret,
    });

    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const response = await fetch(`${SSO_SERVER_BASE_URL}/api/oauth/revoke`, {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body,
                redirect: "error",
                signal: AbortSignal.timeout(3000),
            });
            if (response.ok) return { success: true, permanent: false };
            if (attempt === 0 && (response.status >= 500 || response.status === 429)) {
                await new Promise((resolve) => setTimeout(resolve, 300));
                continue;
            }
            return {
                success: false,
                permanent: response.status >= 400 && response.status < 500 && response.status !== 429,
                status: response.status,
            };
        } catch {
            if (attempt === 0) {
                await new Promise((resolve) => setTimeout(resolve, 300));
                continue;
            }
        }
    }
    return { success: false, permanent: false };
}

export async function queueSsoTokenRevocation(
    token: string,
    tokenType: SsoRevocationTokenType,
    lastError = "revocation_request_failed"
): Promise<void> {
    const now = new Date();
    const tokenHash = hashToken(token);
    const tokenCiphertext = encryptToken(token);
    await prisma.ssoRevocationTask.upsert({
        where: { tokenHash },
        create: {
            tokenHash,
            tokenCiphertext,
            tokenType,
            expiresAt: tokenExpiresAt(token, tokenType),
            nextRetryAt: now,
            lastError,
        },
        update: {
            tokenCiphertext,
            tokenType,
            expiresAt: tokenExpiresAt(token, tokenType),
            nextRetryAt: now,
            lastError,
        },
    });
}

export async function revokeSsoToken(
    token: string,
    tokenType: SsoRevocationTokenType
): Promise<boolean> {
    const revoked = await attemptRevocation(token, tokenType);
    if (revoked.success) return true;
    try {
        await queueSsoTokenRevocation(token, tokenType);
    } catch (error) {
        logger.error("[SSO Revocation] Failed to persist revocation retry", {
            tokenType,
            error: String(error),
        });
    }
    return false;
}

interface SsoRevocationRetryOptions {
    limit?: number;
    concurrency?: number;
    timeBudgetMs?: number;
}

export interface SsoRevocationRetryStats {
    revoked: number;
    failed: number;
    expired: number;
    remaining: number;
    maxAttempts: number;
    permanentFailures: number;
    oldestRetryAt: string | null;
}

export async function retrySsoRevocationTasks(
    limitOrOptions: number | SsoRevocationRetryOptions = 50
): Promise<SsoRevocationRetryStats> {
    const options = typeof limitOrOptions === "number"
        ? { limit: limitOrOptions }
        : limitOrOptions;
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    const concurrency = Math.min(Math.max(options.concurrency ?? 5, 1), 20);
    const deadline = Date.now() + (options.timeBudgetMs ?? 45_000);
    const tasks = await prisma.ssoRevocationTask.findMany({
        where: { nextRetryAt: { lte: new Date() } },
        orderBy: { nextRetryAt: "asc" },
        take: limit,
    });
    let revoked = 0;
    let failed = 0;
    let expired = 0;
    let maxAttempts = 0;
    let permanentFailures = 0;
    let nextIndex = 0;

    const processTask = async (task: (typeof tasks)[number]) => {
        if (task.expiresAt <= new Date()) {
            await prisma.ssoRevocationTask.deleteMany({ where: { id: task.id } });
            expired++;
            return;
        }

        const claim = await prisma.ssoRevocationTask.updateMany({
            where: { id: task.id, nextRetryAt: task.nextRetryAt },
            data: { nextRetryAt: new Date(Date.now() + RETRY_DELAY_FLOOR_MS) },
        });
        if (claim.count === 0) return;

        let permanentFailure = false;
        try {
            const token = decryptToken(task.tokenCiphertext);
            const attempt = await attemptRevocation(token, task.tokenType as SsoRevocationTokenType);
            if (attempt.success) {
                await prisma.ssoRevocationTask.deleteMany({ where: { id: task.id } });
                revoked++;
                return;
            }
            permanentFailure = attempt.permanent;
            throw new Error(attempt.status ? `http_${attempt.status}` : "revocation_request_failed");
        } catch (error) {
            const attempts = task.attempts + 1;
            const delay = Math.min(RETRY_DELAY_FLOOR_MS * 2 ** Math.min(attempts, 10), RETRY_DELAY_CAP_MS);
            await prisma.ssoRevocationTask.updateMany({
                where: { id: task.id },
                data: {
                    attempts,
                    nextRetryAt: new Date(Date.now() + delay),
                    lastError: String(error).slice(0, 500),
                },
            });
            failed++;
            maxAttempts = Math.max(maxAttempts, attempts);
            if (permanentFailure) permanentFailures++;
        }
    };

    const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
        for (;;) {
            if (Date.now() >= deadline) return;
            const index = nextIndex++;
            if (index >= tasks.length) return;
            await processTask(tasks[index]);
        }
    });
    await Promise.all(workers);

    const [remaining, oldest] = await Promise.all([
        prisma.ssoRevocationTask.count({ where: { nextRetryAt: { lte: new Date() } } }),
        prisma.ssoRevocationTask.findFirst({
            where: { nextRetryAt: { lte: new Date() } },
            orderBy: { nextRetryAt: "asc" },
            select: { nextRetryAt: true },
        }),
    ]);
    return {
        revoked,
        failed,
        expired,
        remaining,
        maxAttempts,
        permanentFailures,
        oldestRetryAt: oldest?.nextRetryAt.toISOString() ?? null,
    };
}
