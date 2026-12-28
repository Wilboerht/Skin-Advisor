import { fetchWithCsrf } from "@/lib/fetch-client";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import {
    ALL_CONSENT_SCOPES,
    CONSENT_VERSION,
    type ConsentScope,
} from "@/lib/consent-constants";
import {
    getPrivacyConsentPayload,
    savePrivacyConsent,
    type LocalConsentHashes,
} from "@/lib/consent-storage";

export interface ConsentApiState {
    version: string;
    granted: ConsentScope[];
    missing: ConsentScope[];
    contentHashes: LocalConsentHashes;
}

/** 授权检查结果：区分“确实未同意”和“服务端暂时不可用”，避免把网络错误误报成未同意 */
export type ConsentCheckResult = "granted" | "required" | "unavailable";

// 同一登录账号/标签页内，服务端刚确认过的完整授权在短时间内复用，
// 避免问卷页 → 扫脸页 → 分析提交重复请求授权接口造成等待。
const CONSENT_CACHE_TTL_MS = 10 * 60 * 1000;
const CONSENT_CACHE_PREFIX = "advisor_consent_granted:";

function consentCacheKey(scopes: ConsentScope[]): string | null {
    try {
        const owner = localStorage.getItem(STORAGE_KEYS.ADVISOR_CLIENT_OWNER) || "";
        if (!owner) return null;
        return `${CONSENT_CACHE_PREFIX}${owner}:${CONSENT_VERSION}:${scopes.join(",")}`;
    } catch {
        return null;
    }
}

function readConsentCache(key: string | null): boolean {
    if (!key) return false;
    try {
        const at = Number(sessionStorage.getItem(key) || "0");
        return Number.isFinite(at) && at > 0 && Date.now() - at < CONSENT_CACHE_TTL_MS;
    } catch {
        return false;
    }
}

function writeConsentCache(key: string | null): void {
    if (!key) return;
    try {
        sessionStorage.setItem(key, String(Date.now()));
    } catch { /* ignore */ }
}

export async function fetchConsentState(): Promise<ConsentApiState | null> {
    // 旧 Safari/WebView 不支持 AbortSignal.timeout，用 AbortController 做兼容降级
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetchWithCsrf("/api/account/consent", {
            cache: "no-store",
            signal: controller.signal,
        });
        if (!res.ok) return null;
        const body = await res.json();
        return body?.data ?? null;
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

export async function recordClientConsent(
    scopes: ConsentScope[] = ALL_CONSENT_SCOPES
): Promise<ConsentApiState | null> {
    try {
        const res = await fetchWithCsrf(
            "/api/account/consent",
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    agreed: true,
                    version: CONSENT_VERSION,
                    scopes,
                }),
            },
            // 与 fetchConsentState 对齐 8s 超时：提交同意是进入问卷前的阻塞步骤，
            // 不能沿用默认 30s 让用户长时间停在加载态
            { timeoutMs: 8000 }
        );
        if (!res.ok) return null;
        const body = await res.json();
        const state = (body?.data ?? null) as ConsentApiState | null;
        if (state?.contentHashes && scopes.every((scope) => state.granted.includes(scope))) {
            savePrivacyConsent(state.contentHashes);
            writeConsentCache(consentCacheKey(scopes));
        }
        return state;
    } catch {
        return null;
    }
}

/**
 * 确保服务端已有当前版本完整授权。
 *
 * - granted：服务端已授予全部 scope
 * - required：服务端明确缺少授权，且本地记录无法迁移（需重新展示同意页）
 * - unavailable：服务端/网络异常，不能判定用户未同意
 *
 * 只在本地存在显式同意记录时做一次迁移写入；没有本地同意时返回 required（或 unavailable），
 * 由调用方引导用户重新阅读并同意，不能在分析流程里静默 `agreed: true`。
 */
export async function ensureClientConsent(
    scopes: ConsentScope[] = ALL_CONSENT_SCOPES
): Promise<ConsentCheckResult> {
    const cacheKey = consentCacheKey(scopes);
    if (readConsentCache(cacheKey)) return "granted";

    const state = await fetchConsentState();
    if (!state) return "unavailable";
    if (scopes.every((scope) => state.granted.includes(scope))) {
        writeConsentCache(cacheKey);
        return "granted";
    }

    const local = getPrivacyConsentPayload();
    if (!local?.consentedAt || !local.contentHashes || local.version !== CONSENT_VERSION) {
        return "required";
    }

    // 本地同意必须和服务器当前发布内容 hash 一致，才允许迁移写入；
    // 否则说明政策内容已变化，必须重新展示同意页，不能静默补写。
    const current = state.contentHashes;
    if (
        !current?.privacy ||
        !current?.terms ||
        local.contentHashes.privacy !== current.privacy ||
        local.contentHashes.terms !== current.terms
    ) {
        return "required";
    }

    const recorded = await recordClientConsent(scopes);
    if (!recorded) return "unavailable";
    const granted = scopes.every((scope) => recorded.granted.includes(scope));
    if (granted) writeConsentCache(cacheKey);
    return granted ? "granted" : "required";
}
