const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 500;

export interface AdvisorChatResponsePayload {
  reply: string;
  profilePatch?: Record<string, string>;
  reportUsed?: boolean;
  reportSessionId?: string | null;
  promptVersion?: string;
  productContext?: {
    productIds: string[];
    catalogVersion: string;
    count: number;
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
