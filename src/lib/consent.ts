import prisma from "@/lib/prisma";
import {
    ALL_CONSENT_SCOPES,
    CONSENT_VERSION,
    isConsentScope,
    type ConsentScope,
} from "@/lib/consent-constants";
import { createSignedInternalApiHeaders } from "@/lib/internal-api";
import { hashConsentSubject } from "@/lib/privacy";
import { logger } from "@/lib/logger";
import type { ConsentEventDocument } from "@prisma/client";

export type { ConsentScope } from "@/lib/consent-constants";

export const CONSENT_EVIDENCE_RETENTION_YEARS = 3;

export function consentRetentionUntil(from: Date = new Date()): Date {
    const until = new Date(from);
    until.setFullYear(until.getFullYear() + CONSENT_EVIDENCE_RETENTION_YEARS);
    return until;
}

const CONSENT_EVENT_DOCUMENT: Record<ConsentScope, ConsentEventDocument> = {
    privacy: "PRIVACY",
    terms: "TERMS",
    face: "FACE",
    health: "HEALTH",
    ai: "AI",
};

const LEGAL_CONTENT_HASH_PATH = "/api/internal/legal/content-hash";
const LEGAL_CONTENT_HASH_CACHE_MS = 5 * 60 * 1000;
interface LegalContentHash {
    hash: string;
    version: string;
}
const contentHashCache = new Map<
    string,
    { value: LegalContentHash; expiresAt: number }
>();

function consentVersionFor(legal: LegalContentHash | null): string {
    return legal?.version ? String(legal.version) : CONSENT_VERSION;
}

/**
 * 从主站读取“已发布完整政策正文”的 contentHash，而不是测肤摘要的哈希。
 * 主站不可用时返回 null，不阻断用户同意；版本号仍会记录。
 */
async function resolveContentHash(scope: ConsentScope): Promise<LegalContentHash | null> {
    if (scope !== "privacy" && scope !== "terms") return null;

    const requested = scope === "privacy" ? "PRIVACY" : "TERMS";
    const cached = contentHashCache.get(requested);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    try {
        const query = `document=${requested}`;
        const signed = await createSignedInternalApiHeaders(
            "advisor",
            "GET",
            LEGAL_CONTENT_HASH_PATH,
            "",
            { query }
        );
        if (!signed) return null;

        const base = (process.env.OFFICIAL_API_URL || "https://nihplod.cn").replace(/\/+$/, "");
        const response = await fetch(`${base}${LEGAL_CONTENT_HASH_PATH}?${query}`, {
            headers: signed.headers,
            signal: AbortSignal.timeout(3000),
            cache: "no-store",
        });
        if (!response.ok) {
            logger.warn("[Consent] 主站政策哈希查询失败", { status: response.status });
            return null;
        }
        const json = (await response.json().catch(() => null)) as {
            success?: boolean;
            data?: { contentHash?: unknown; version?: unknown };
        } | null;
        if (
            !json?.success ||
            typeof json.data?.contentHash !== "string" ||
            !json.data.contentHash
        ) {
            if (cached) return cached.value;
            return null;
        }
        const value: LegalContentHash = {
            hash: json.data.contentHash,
            version:
                typeof json.data.version === "number" || typeof json.data.version === "string"
                    ? String(json.data.version)
                    : CONSENT_VERSION,
        };
        contentHashCache.set(requested, {
            value,
            expiresAt: Date.now() + LEGAL_CONTENT_HASH_CACHE_MS,
        });
        return value;
    } catch (error) {
        logger.warn("[Consent] 主站政策哈希查询异常", { error: String(error) });
        // 主站短时不可用：继续使用上次成功解析的版本/哈希，避免把已同意
        // 记录判为失效或在重新同意时写入 null 覆盖证据。
        return cached?.value ?? null;
    }
}

export interface ConsentState {
    version: string;
    granted: ConsentScope[];
    missing: ConsentScope[];
    versions: Record<ConsentScope, string>;
    contentHashes: {
        privacy: string | null;
        terms: string | null;
    };
}

export async function getConsentState(userId: string): Promise<ConsentState> {
    const [records, privacyLegal, termsLegal] = await Promise.all([
        prisma.consentRecord.findMany({
            where: { userId, revokedAt: null },
            select: { scope: true, version: true, contentHash: true },
        }),
        resolveContentHash("privacy"),
        resolveContentHash("terms"),
    ]);
    const currentHashByScope: Partial<Record<ConsentScope, string | null>> = {
        privacy: privacyLegal?.hash ?? null,
        terms: termsLegal?.hash ?? null,
    };
    const versions = {
        privacy: consentVersionFor(privacyLegal),
        terms: consentVersionFor(termsLegal),
        face: CONSENT_VERSION,
        health: CONSENT_VERSION,
        ai: CONSENT_VERSION,
    } satisfies Record<ConsentScope, string>;

    const granted = new Set(
        records
            .filter((record) => {
                if (!isConsentScope(record.scope)) return false;
                if (record.version !== versions[record.scope]) return false;
                const currentHash = currentHashByScope[record.scope];
                return !currentHash || record.contentHash === currentHash;
            })
            .map((record) => record.scope as ConsentScope)
    );

    return {
        version: versions.privacy,
        granted: ALL_CONSENT_SCOPES.filter((scope) => granted.has(scope)),
        missing: ALL_CONSENT_SCOPES.filter((scope) => !granted.has(scope)),
        versions,
        contentHashes: {
            privacy: privacyLegal?.hash ?? null,
            terms: termsLegal?.hash ?? null,
        },
    };
}

export async function hasConsent(
    userId: string,
    scopes: ConsentScope[] = ALL_CONSENT_SCOPES
): Promise<boolean> {
    const state = await getConsentState(userId);
    return scopes.every((scope) => state.granted.includes(scope));
}

export async function recordConsent(
    userId: string,
    scopes: ConsentScope[],
    ipHash?: string | null
): Promise<ConsentState> {
    const uniqueScopes = [...new Set(scopes)];
    const now = new Date();
    const legalByScope = new Map<ConsentScope, LegalContentHash | null>();
    const versionByScope = new Map<ConsentScope, string>();
    await Promise.all(
        uniqueScopes.map(async (scope) => {
            const legal = await resolveContentHash(scope);
            legalByScope.set(scope, legal);
            versionByScope.set(scope, consentVersionFor(legal));
        })
    );

    const privacyUserUpdate = uniqueScopes.includes("privacy")
        ? prisma.user.update({
              where: { id: userId },
              data: {
                  privacyConsentAt: now,
                  privacyConsentVersion: versionByScope.get("privacy") ?? CONSENT_VERSION,
              },
          })
        : null;

    await prisma.$transaction([
        ...(privacyUserUpdate ? [privacyUserUpdate] : []),
        ...uniqueScopes.map((scope) => {
            const legal = legalByScope.get(scope) ?? null;
            const version = versionByScope.get(scope) ?? CONSENT_VERSION;
            return prisma.consentRecord.upsert({
                where: {
                    userId_scope_version: {
                        userId,
                        scope,
                        version,
                    },
                },
                update: {
                    grantedAt: now,
                    revokedAt: null,
                    // 主站短时不可用时保留已有 contentHash，不用 null 覆盖证据。
                    ...(legal?.hash ? { contentHash: legal.hash } : {}),
                    ipHash: ipHash ?? null,
                },
                create: {
                    userId,
                    scope,
                    version,
                    contentHash: legal?.hash ?? null,
                    grantedAt: now,
                    ipHash: ipHash ?? null,
                },
            });
        }),
        ...uniqueScopes.map((scope) => {
            const legal = legalByScope.get(scope) ?? null;
            const version = versionByScope.get(scope) ?? CONSENT_VERSION;
            return prisma.consentEvent.create({
                data: {
                    userId,
                    subjectType: "USER",
                    subjectHash: hashConsentSubject(userId),
                    project: "SKIN",
                    document: CONSENT_EVENT_DOCUMENT[scope],
                    version,
                    contentHash: legal?.hash ?? null,
                    action: "GRANTED",
                    channel: "skin",
                    occurredAt: now,
                    ipHash: ipHash ?? null,
                },
            });
        }),
    ]);

    return getConsentState(userId);
}

export async function revokeConsent(userId: string, scopes: ConsentScope[]): Promise<void> {
    const uniqueScopes = [...new Set(scopes)];
    const now = new Date();

    await prisma.$transaction(async (tx) => {
        const existing = await tx.consentRecord.findMany({
            where: {
                userId,
                scope: { in: uniqueScopes },
                revokedAt: null,
            },
            select: { scope: true, version: true, contentHash: true },
        });

        await tx.consentRecord.updateMany({
            where: {
                userId,
                scope: { in: uniqueScopes },
                revokedAt: null,
            },
            data: { revokedAt: now },
        });

        if (existing.length > 0) {
            await tx.consentEvent.createMany({
                data: existing.map(({ scope, version, contentHash }) => ({
                    userId,
                    subjectType: "USER",
                    subjectHash: hashConsentSubject(userId),
                    project: "SKIN",
                    document: CONSENT_EVENT_DOCUMENT[scope as ConsentScope],
                    version,
                    contentHash,
                    action: "REVOKED",
                    channel: "skin",
                    occurredAt: now,
                })),
            });
        }

        if (uniqueScopes.includes("privacy")) {
            await tx.user.update({
                where: { id: userId },
                data: {
                    privacyConsentAt: null,
                    privacyConsentVersion: null,
                },
            });
        }
    });
}
