import { fetchWithCsrf } from "@/lib/fetch-client";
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
        const res = await fetchWithCsrf("/api/account/consent", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                agreed: true,
                version: CONSENT_VERSION,
                scopes,
            }),
        });
        if (!res.ok) return null;
        const body = await res.json();
        const state = (body?.data ?? null) as ConsentApiState | null;
        if (state?.contentHashes && scopes.every((scope) => state.granted.includes(scope))) {
            savePrivacyConsent(state.contentHashes);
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
    const state = await fetchConsentState();
    if (!state) return "unavailable";
    if (scopes.every((scope) => state.granted.includes(scope))) return "granted";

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
    return scopes.every((scope) => recorded.granted.includes(scope)) ? "granted" : "required";
}
