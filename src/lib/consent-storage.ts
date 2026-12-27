/**
 * 本地隐私同意记录读写（纯存储，不依赖 UI 组件）。
 * 供扫脸页/分析 hook/问卷页使用，避免把整个 PrivacyConsent UI 打进首屏包。
 */

import { STORAGE_KEYS } from "@/lib/storage-keys";
import { CONSENT_VERSION } from "@/lib/consent-constants";

export interface LocalConsentHashes {
    privacy: string | null;
    terms: string | null;
}

export interface LocalPrivacyConsent {
    version?: string;
    consentedAt?: string;
    /** 本机同意记录归属账号；账号变化后旧记录不得复用 */
    ownerId?: string;
    contentHashes?: LocalConsentHashes;
}

function currentOwnerId(): string {
    try {
        return localStorage.getItem(STORAGE_KEYS.ADVISOR_CLIENT_OWNER) || "";
    } catch {
        return "";
    }
}

function matchesOwner(data: LocalPrivacyConsent): boolean {
    const owner = currentOwnerId();
    // 旧版本记录没有 ownerId：有当前账号标记时视为不可复用，强制重新同意
    return !!owner && data.ownerId === owner;
}

export function hasPrivacyConsent(): boolean {
    if (typeof window === "undefined") return false;
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.ADVISOR_PRIVACY_CONSENT);
        if (!raw) return false;
        const data = JSON.parse(raw) as LocalPrivacyConsent;
        return data.version === CONSENT_VERSION && !!data.consentedAt && matchesOwner(data);
    } catch {
        return false;
    }
}

export function clearPrivacyConsent(): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_PRIVACY_CONSENT);
    } catch {
        // ignore
    }
}

export class ConsentRequiredError extends Error {
    constructor() {
        super("consent_required");
        this.name = "ConsentRequiredError";
    }
}

/** 检测 403 CONSENT_REQUIRED：清理本地同意记录并返回 true（调用方负责跳转同意流程） */
export async function isConsentRequiredResponse(res: Response): Promise<boolean> {
    if (res.status !== 403) return false;
    try {
        const data = (await res.clone().json()) as {
            error?: string | { code?: string };
            code?: string;
        } | null;
        const errObj = data?.error;
        const code =
            typeof errObj === "object" && errObj
                ? errObj.code
                : typeof errObj === "string"
                  ? errObj
                  : data?.code;
        if (String(code || "").toLowerCase() === "consent_required") {
            clearPrivacyConsent();
            return true;
        }
    } catch {
        // ignore non-json body
    }
    return false;
}

const CONSENT_RETURN_TO_KEY = "advisor_consent_return_to";

/** 只允许同源相对路径，拒绝协议相对 URL/反斜杠/控制字符/敏感接口路径，防止开放重定向 */
export function normalizeConsentReturnTo(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
    if (/[\u0000-\u001f\\]/.test(value)) return null;
    if (
        value.startsWith("/api/") ||
        value.startsWith("/auth/") ||
        value.startsWith("/logout") ||
        value.startsWith("/login") ||
        value.startsWith("/register")
    ) {
        return null;
    }
    return value;
}

export function saveConsentReturnTo(raw: unknown): void {
    if (typeof window === "undefined") return;
    const safe = normalizeConsentReturnTo(raw);
    if (!safe) return;
    try {
        sessionStorage.setItem(CONSENT_RETURN_TO_KEY, safe);
    } catch {
        // ignore
    }
}

export function consumeConsentReturnTo(): string | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = sessionStorage.getItem(CONSENT_RETURN_TO_KEY);
        sessionStorage.removeItem(CONSENT_RETURN_TO_KEY);
        return normalizeConsentReturnTo(raw);
    } catch {
        return null;
    }
}

export function clearConsentReturnTo(): void {
    if (typeof window === "undefined") return;
    try {
        sessionStorage.removeItem(CONSENT_RETURN_TO_KEY);
    } catch {
        // ignore
    }
}

export function redirectToConsentFlow(): void {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams({ start: "1", consent: "required" });
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const returnTo = normalizeConsentReturnTo(current);
    if (returnTo) params.set("return_to", returnTo);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/?${params.toString()}`);
}

export function getPrivacyConsentPayload(): LocalPrivacyConsent | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.ADVISOR_PRIVACY_CONSENT);
        if (!raw) return null;
        const data = JSON.parse(raw) as LocalPrivacyConsent;
        return matchesOwner(data) ? data : null;
    } catch {
        return null;
    }
}

/** 显式同意后写入（只有用户点击同意才调用，不在分析流程中自动授予） */
export function savePrivacyConsent(
    contentHashes?: LocalConsentHashes
): LocalPrivacyConsent | null {
    if (typeof window === "undefined") return null;
    const payload: LocalPrivacyConsent = {
        version: CONSENT_VERSION,
        consentedAt: new Date().toISOString(),
        ownerId: currentOwnerId(),
        contentHashes: contentHashes ?? getPrivacyConsentPayload()?.contentHashes,
    };
    try {
        localStorage.setItem(STORAGE_KEYS.ADVISOR_PRIVACY_CONSENT, JSON.stringify(payload));
        return payload;
    } catch {
        return null;
    }
}
