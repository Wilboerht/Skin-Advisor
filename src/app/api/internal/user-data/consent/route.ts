import { NextRequest, NextResponse } from "next/server";
import { guardInternalUserRequest } from "@/lib/internal-guard";
import { logger } from "@/lib/logger";
import { getConsentState, recordConsent, revokeConsent, type ConsentScope } from "@/lib/consent";
import { isConsentScope } from "@/lib/consent-constants";

export const maxDuration = 15;

/**
 * 内部接口：撤回用户授权（供主站撤回隐私政策/服务条款同意时跨端同步）
 *
 * POST /api/internal/user-data/consent?userId=<主站SSO sub>
 * body: { scopes: string[] }（仅接受 consent 白名单内的 scope）
 *
 * 鉴权：HMAC 签名（internal-guard，query 参与签名时 userId 不可篡改）。
 * 幂等：重复撤回已撤销的 scope 返回 ok:true。
 */
export async function POST(request: NextRequest) {
    const rawBody = await request.text();
    const guard = await guardInternalUserRequest(request, {
        scope: "user-data-consent",
        maxRequests: 30,
        rawBody,
    });
    if (guard.error) return guard.error;
    const userId = guard.userId;

    let body: unknown = null;
    try {
        body = JSON.parse(rawBody || "{}");
    } catch {
        body = null;
    }
    const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const scopes = Array.isArray(record.scopes)
        ? ([...new Set(record.scopes.filter(isConsentScope))] as ConsentScope[])
        : [];
    if (scopes.length === 0) {
        return NextResponse.json({ ok: false, error: "Missing scopes" }, { status: 400 });
    }

    const action = record.action === "grant" ? "grant" : "revoke";
    try {
        if (action === "grant") {
            await recordConsent(userId, scopes);
        } else {
            await revokeConsent(userId, scopes);
        }
        const state = await getConsentState(userId);
        logger.info("[internal/user-data] consent synced", { userId, scopes, action });
        return NextResponse.json({
            ok: true,
            userId,
            granted: state.granted,
            missing: state.missing,
        });
    } catch (error) {
        logger.error("[internal/user-data] consent revoke failed", {
            userId,
            scopes,
            error: String(error),
        });
        return NextResponse.json({ ok: false, error: "Internal error" }, { status: 500 });
    }
}
