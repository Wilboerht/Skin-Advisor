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

function encryptionKey(): Buffer {
    return createHash("sha256")
        .update("sso-revocation-task-v1:")
        .update(getJwtSecret())
        .digest();
}

function encryptToken(token: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

function decryptToken(payload: string): string {
    const [iv, tag, encrypted] = payload.split(".");
    if (!iv || !tag || !encrypted) throw new Error("Invalid revocation task ciphertext");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
        decipher.update(Buffer.from(encrypted, "base64url")),
        decipher.final(),
    ]).toString("utf8");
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

async function attemptRevocation(token: string, tokenType: SsoRevocationTokenType): Promise<boolean> {
    const clientId = process.env.NEXT_PUBLIC_SSO_CLIENT_ID;
    const clientSecret = process.env.SSO_CLIENT_SECRET;
    if (!clientId || !clientSecret) return false;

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
            if (response.ok) return true;
            if (attempt === 0 && (response.status >= 500 || response.status === 429)) {
                await new Promise((resolve) => setTimeout(resolve, 300));
                continue;
            }
            return false;
        } catch {
            if (attempt === 0) {
                await new Promise((resolve) => setTimeout(resolve, 300));
                continue;
            }
        }
    }
    return false;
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
    if (revoked) return true;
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

export async function retrySsoRevocationTasks(limit = 50): Promise<{
    revoked: number;
    failed: number;
    expired: number;
}> {
    const tasks = await prisma.ssoRevocationTask.findMany({
        where: { nextRetryAt: { lte: new Date() } },
        orderBy: { nextRetryAt: "asc" },
        take: Math.min(Math.max(limit, 1), 200),
    });
    let revoked = 0;
    let failed = 0;
    let expired = 0;

    for (const task of tasks) {
        if (task.expiresAt <= new Date()) {
            await prisma.ssoRevocationTask.deleteMany({ where: { id: task.id } });
            expired++;
            continue;
        }

        const claim = await prisma.ssoRevocationTask.updateMany({
            where: { id: task.id, nextRetryAt: task.nextRetryAt },
            data: { nextRetryAt: new Date(Date.now() + RETRY_DELAY_FLOOR_MS) },
        });
        if (claim.count === 0) continue;

        try {
            const token = decryptToken(task.tokenCiphertext);
            const success = await attemptRevocation(token, task.tokenType as SsoRevocationTokenType);
            if (success) {
                await prisma.ssoRevocationTask.deleteMany({ where: { id: task.id } });
                revoked++;
                continue;
            }
            throw new Error("revocation_request_failed");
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
        }
    }

    return { revoked, failed, expired };
}
