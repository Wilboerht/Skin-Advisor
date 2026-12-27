import { createSignedInternalApiHeaders } from "@/lib/internal-api";
import { circuitBreaker } from "@/lib/circuit-breaker";
import { aiLogger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";

export const WECHAT_TEMPLATE_CIRCUIT_KEY = "official-wechat-template";
const WECHAT_TEMPLATE_TIMEOUT_MS = 15_000;

export interface NotificationDeliveryResult {
    success: boolean;
    retryable: boolean;
    cancelled?: boolean;
    status?: number;
    error?: string;
    retryAfterMs?: number;
    providerMessageId?: string;
    deliveryIds?: string[];
}

function parseJson(text: string): Record<string, unknown> | null {
    if (!text) return null;
    try {
        const value = JSON.parse(text) as unknown;
        return value && typeof value === "object" && !Array.isArray(value)
            ? value as Record<string, unknown>
            : null;
    } catch {
        return null;
    }
}

function nestedRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function errorCode(body: Record<string, unknown> | null): string | null {
    const error = nestedRecord(body?.error);
    const code = error?.code ?? body?.code;
    return typeof code === "string" || typeof code === "number" ? String(code) : null;
}

function errorMessage(body: Record<string, unknown> | null, fallback: string): string {
    const error = nestedRecord(body?.error);
    return typeof error?.message === "string"
        ? error.message
        : typeof body?.message === "string"
            ? body.message
            : fallback;
}

function isCancelled(body: Record<string, unknown> | null): boolean {
    const code = errorCode(body);
    if (code === "43101" || code === "WECHAT_UNSUBSCRIBED") return true;
    const data = nestedRecord(body?.data);
    // 主站已接受并写入 Outbox（accepted=true，如 MP-only 用户先入 MP 通知队列）时，
    // 即使公众号模板未发送（sent=false）也不能判为取消失败。
    if (data?.accepted === true) return false;
    if (data?.accepted === false) return true;
    if (data?.sent !== false) return false;
    const reason = typeof data.reason === "string" ? data.reason : "";
    return reason.includes("未绑定微信") || reason.includes("账户不可用");
}

function deliveryIds(body: Record<string, unknown> | null): string[] {
    const data = nestedRecord(body?.data);
    const value = data?.deliveryIds ?? data?.deliveryId;
    if (Array.isArray(value)) {
        return value.filter((item): item is string => typeof item === "string").slice(0, 10);
    }
    return typeof value === "string" ? [value] : [];
}

function providerMessageId(body: Record<string, unknown> | null): string | undefined {
    const data = nestedRecord(body?.data);
    const value = data?.messageId ?? data?.deliveryId ?? body?.messageId ?? body?.deliveryId;
    return typeof value === "string" || typeof value === "number" ? String(value) : undefined;
}

function retryAfterMs(response: Response): number | undefined {
    const value = response.headers.get("retry-after");
    if (!value) return undefined;
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 86_400_000);
    const timestamp = Date.parse(value);
    return Number.isNaN(timestamp) ? undefined : Math.max(0, Math.min(timestamp - Date.now(), 86_400_000));
}

export async function deliverWechatTemplate(
    payload: Record<string, unknown>,
    dedupeKey?: string
): Promise<NotificationDeliveryResult> {
    const limited = await rateLimit("notification-delivery-wechat", "default", {
        maxRequests: 45,
        windowMs: 60_000,
    });
    if (!limited.success) {
        return {
            success: false,
            retryable: true,
            retryAfterMs: Math.max(1000, limited.reset - Date.now()),
            error: "已达到微信通知发送频率上限",
        };
    }
    if (!circuitBreaker.allowRequest(WECHAT_TEMPLATE_CIRCUIT_KEY)) {
        return { success: false, retryable: true, error: "微信模板消息熔断器开启" };
    }

    const officialApiUrl = process.env.OFFICIAL_API_URL || "https://nihplod.cn";
    const path = "/api/v1/internal/wechat/send-template";
    const bodyText = JSON.stringify(dedupeKey ? { ...payload, dedupeKey } : payload);

    try {
        const signed = await createSignedInternalApiHeaders("advisor", "POST", path, bodyText);
        if (!signed) {
            aiLogger.error("[NotificationDelivery] 未配置内部 API 密钥，无法签名微信通知");
            return {
                success: false,
                retryable: true,
                retryAfterMs: 15 * 60 * 1000,
                error: "未配置内部 API 密钥",
            };
        }

        const res = await fetch(`${officialApiUrl}${path}`, {
            method: "POST",
            headers: {
                ...signed.headers,
                ...(dedupeKey ? { "X-Notification-Dedupe-Key": dedupeKey } : {}),
            },
            body: bodyText,
            signal: AbortSignal.timeout(WECHAT_TEMPLATE_TIMEOUT_MS),
        });
        const responseText = await res.text().catch(() => "");
        const body = parseJson(responseText);
        const cancelled = isCancelled(body);
        const explicitFailure = body?.success === false;
        const upstreamOk = res.ok && !explicitFailure && !cancelled;
        const code = errorCode(body);
        const message = errorMessage(body, responseText.slice(0, 500) || `HTTP ${res.status}`);
        const retryable = !cancelled && (
            res.status === 408 ||
            res.status === 429 ||
            res.status >= 500 ||
            code === "WECHAT_TOKEN_ERROR" ||
            code === "WECHAT_REQUEST_ERROR" ||
            explicitFailure
        );

        if (upstreamOk || cancelled) {
            circuitBreaker.recordSuccess(WECHAT_TEMPLATE_CIRCUIT_KEY);
            return {
                success: upstreamOk,
                retryable: false,
                cancelled,
                status: res.status,
                providerMessageId: providerMessageId(body),
                deliveryIds: deliveryIds(body),
            };
        }

        if (retryable && res.status !== 429) circuitBreaker.recordFailure(WECHAT_TEMPLATE_CIRCUIT_KEY);
        aiLogger.warn("[NotificationDelivery] 微信通知返回失败", {
            status: res.status,
            retryable,
            code,
            body: responseText.slice(0, 200),
        });
        return {
            success: false,
            retryable,
            status: res.status,
            error: code ? `${code}: ${message}` : message,
            retryAfterMs: retryAfterMs(res),
        };
    } catch (error) {
        circuitBreaker.recordFailure(WECHAT_TEMPLATE_CIRCUIT_KEY);
        aiLogger.warn("[NotificationDelivery] 微信通知调用异常", { error: String(error) });
        return { success: false, retryable: true, error: String(error) };
    }
}
