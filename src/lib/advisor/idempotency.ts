import type { AdvisorProductCard } from "@/lib/advisor/product-context";
import { readSharedJson, writeSharedJson } from "@/lib/distributed-state";

const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 500;

export interface AdvisorChatResponsePayload {
  reply: string;
  profilePatch?: Record<string, string>;
  reportUsed?: boolean;
  reportExpired?: boolean;
  reportSessionId?: string | null;
  promptVersion?: string;
  productContext?: {
    productIds: string[];
    catalogVersion: string;
    count: number;
  } | null;
  productCards?: {
    version: number;
    catalogVersion: string;
    items: AdvisorProductCard[];
  } | null;
  usage?: {
    provider?: string;
    model?: string;
    promptTokens?: number;
    completionTokens?: number;
  };
}

interface CacheEntry {
  value: AdvisorChatResponsePayload;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

function keyFor(userId: string, requestId: string): string {
  return `${userId}:${requestId}`;
}

function purgeExpired(now: number): void {
  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(key);
  }
}

export function getAdvisorChatResponse(
  userId: string,
  requestId: string | null | undefined
): AdvisorChatResponsePayload | null {
  if (!requestId) return null;
  const now = Date.now();
  purgeExpired(now);
  const entry = cache.get(keyFor(userId, requestId));
  if (!entry || entry.expiresAt <= now) {
    if (entry) cache.delete(keyFor(userId, requestId));
    return null;
  }
  return entry.value;
}

export function setAdvisorChatResponse(
  userId: string,
  requestId: string | null | undefined,
  value: AdvisorChatResponsePayload
): void {
  if (!requestId) return;
  const now = Date.now();
  purgeExpired(now);
  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(keyFor(userId, requestId), { value, expiresAt: now + TTL_MS });
}

export function clearAdvisorChatCache(): void {
  cache.clear();
}

const SHARED_NAMESPACE = "advisor-chat";

function sharedKey(userId: string, requestId: string, bodyHash: string): string {
  return `${userId}:${bodyHash}:${requestId}`;
}

export async function getAdvisorChatResponseDistributed(
  userId: string,
  requestId: string | null | undefined,
  bodyHash: string
): Promise<AdvisorChatResponsePayload | null> {
  if (!requestId) return null;
  const shared = await readSharedJson<AdvisorChatResponsePayload>(
    SHARED_NAMESPACE,
    sharedKey(userId, requestId, bodyHash)
  );
  return shared.available ? (shared.value ?? null) : null;
}

export async function setAdvisorChatResponseDistributed(
  userId: string,
  requestId: string | null | undefined,
  bodyHash: string,
  value: AdvisorChatResponsePayload
): Promise<void> {
  if (!requestId) return;
  await writeSharedJson(
    SHARED_NAMESPACE,
    sharedKey(userId, requestId, bodyHash),
    value,
    TTL_MS
  );
}
