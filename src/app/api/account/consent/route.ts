import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/sso-auth";
import { apiError, apiSuccess } from "@/lib/api-response";
import { ErrorCode } from "@/lib/error-codes";
import { getClientIP } from "@/lib/ratelimit";
import { hashIP } from "@/lib/privacy";
import { logger } from "@/lib/logger";
import {
    getConsentState,
    recordConsent,
    revokeConsent,
    type ConsentScope,
} from "@/lib/consent";
import { CONSENT_COMPATIBLE_VERSIONS, CONSENT_VERSION, isConsentScope } from "@/lib/consent-constants";
import { syncOrQueueMainConsent } from "@/lib/main-consent-sync";

export const dynamic = "force-dynamic";

function parseScopes(value: unknown): ConsentScope[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter(isConsentScope))];
}

export async function GET(request: NextRequest) {
    const user = await getSessionUser(request);
    if (!user) return apiError(ErrorCode.UNAUTHORIZED, "请先登录", 401);

    try {
        const consent = await getConsentState(user.id);
        return apiSuccess(consent);
    } catch (error) {
        logger.error("[Consent] Failed to read consent state", { error: String(error), userId: user.id });
        return apiError(ErrorCode.INTERNAL_ERROR, "读取授权状态失败", 500);
    }
}

export async function POST(request: NextRequest) {
    const user = await getSessionUser(request);
    if (!user) return apiError(ErrorCode.UNAUTHORIZED, "请先登录", 401);

    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return apiError(ErrorCode.VALIDATION_ERROR, "无效的请求体", 400);
    }

    const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const scopes = parseScopes(record.scopes);
    const version = typeof record.version === "string" ? record.version : "";
    // 兼容旧客户端：旧版把「隐私政策 + 服务条款」放在同一个勾选里，
    // 但只上报 privacy，没有单独的 terms scope。旧版本同意时补记 terms，
    // 避免升级后旧客户端反复被 CONSENT_REQUIRED 拦截。
    if (version !== CONSENT_VERSION && scopes.includes("privacy") && !scopes.includes("terms")) {
        scopes.push("terms");
    }

    if (record.agreed !== true) {
        return apiError(ErrorCode.VALIDATION_ERROR, "请先确认授权", 400);
    }
    if (!(CONSENT_COMPATIBLE_VERSIONS as readonly string[]).includes(version)) {
        return apiError(ErrorCode.CONFLICT, "授权版本已更新，请刷新后重试", 409);
    }
    if (scopes.length === 0) {
        return apiError(ErrorCode.VALIDATION_ERROR, "缺少授权范围", 400);
    }

    try {
        const consent = await recordConsent(user.id, scopes, hashIP(getClientIP(request)));
        // 法律同意重新授予同步主站（隐私+条款同时同意时）：成功即清理队列；瞬时失败落持久化队列由 cron 重试
        if (scopes.includes("privacy") && scopes.includes("terms")) {
            const syncState = await syncOrQueueMainConsent({
                userId: user.id,
                action: "grant",
            });
            if (syncState === "failed") {
                return apiError(
                    ErrorCode.UPSTREAM_ERROR,
                    "授权已保存，但账号中心同步失败，请重试",
                    502
                );
            }
        }
        return apiSuccess(consent);
    } catch (error) {
        logger.error("[Consent] Failed to record consent", { error: String(error), userId: user.id });
        return apiError(ErrorCode.INTERNAL_ERROR, "保存授权失败", 500);
    }
}

export async function DELETE(request: NextRequest) {
    const user = await getSessionUser(request);
    if (!user) return apiError(ErrorCode.UNAUTHORIZED, "请先登录", 401);

    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return apiError(ErrorCode.VALIDATION_ERROR, "无效的请求体", 400);
    }

    const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const scopes = parseScopes(record.scopes);
    if (scopes.length === 0) {
        return apiError(ErrorCode.VALIDATION_ERROR, "缺少授权范围", 400);
    }

    try {
        await revokeConsent(user.id, scopes);
        // 法律同意撤回同步主站（隐私/条款）：主站为统一账号与法律同意证据源，瞬时失败入队由 cron 重试
        const legalDocs: string[] = [];
        if (scopes.includes("privacy")) legalDocs.push("PRIVACY");
        if (scopes.includes("terms")) legalDocs.push("TERMS");
        if (legalDocs.length > 0) {
            const document = legalDocs.length > 1 ? "ALL" : legalDocs[0];
            const syncState = await syncOrQueueMainConsent({
                userId: user.id,
                action: "revoke",
                document,
            });
            if (syncState === "failed") {
                return apiError(
                    ErrorCode.UPSTREAM_ERROR,
                    "授权已撤回，但账号中心同步失败，请重试",
                    502
                );
            }
        }
        return apiSuccess(await getConsentState(user.id));
    } catch (error) {
        logger.error("[Consent] Failed to revoke consent", { error: String(error), userId: user.id });
        return apiError(ErrorCode.INTERNAL_ERROR, "撤回授权失败", 500);
    }
}

export async function PUT() {
    return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
}
