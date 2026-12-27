import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-response";
import { getConsentState, type ConsentScope } from "@/lib/consent";
import prisma from "@/lib/prisma";

/**
 * 用户数据读取/写入接口的同意门禁。
 * 撤回隐私/条款/面部照片/健康信息任一授权后，停止继续读取或补充历史测肤/档案/反馈数据；
 * 账户类接口（登录、通知设置、同意管理）不在此守卫范围，确保用户始终可以重新同意或注销。
 * DELETE 等删除/撤回自身数据的操作不调用本守卫，保证撤回同意后仍可行使删除权。
 * 与 analyze/face-analyze 使用同一 CONSENT_ENFORCEMENT_ENABLED 开关，便于灰度回滚。
 *
 * 说明：为保证多实例部署下撤回即时生效，这里不做进程内缓存（每次直接以 DB 同意记录为准）；
 * 如未来引入 Redis 等共享失效机制，可再增加带版本号的共享短缓存。
 */
export const USER_DATA_CONSENT_SCOPES: ConsentScope[] = ["privacy", "terms", "face", "health"];

async function evaluateDataConsent(userId: string, scopes: ConsentScope[]): Promise<boolean> {
    const state = await getConsentState(userId);
    const missing = scopes.filter((scope) => !state.granted.includes(scope));
    if (missing.length === 0) return true;

    // 历史用户兼容：仅缺失 face/health 且从未有过这两类 ConsentRecord（包括已撤销/旧版本记录）时，
    // 视为旧版未单独记录敏感范围同意的存量用户，允许读取其既有历史数据；
    // 若存在任何记录（明确撤回或版本失效）则继续要求重新同意。
    const legacyOnly =
        missing.every((scope) => scope === "face" || scope === "health") &&
        state.granted.includes("privacy") &&
        state.granted.includes("terms");
    if (!legacyOnly) return false;

    try {
        const store = (prisma as unknown as {
            consentRecord?: { count?: (args: unknown) => Promise<number> };
        }).consentRecord;
        if (!store?.count) return false;
        const existingRecords = await store.count({
            where: { userId, scope: { in: missing } },
        });
        return existingRecords === 0;
    } catch {
        // 查询异常时保守要求重新同意，避免绕过撤回校验
        return false;
    }
}

/**
 * 仅返回布尔值（供 RSC 页面/服务端逻辑复用），异常向上抛出由调用方决定降级。
 */
export async function hasDataConsent(
    userId: string,
    scopes: ConsentScope[] = USER_DATA_CONSENT_SCOPES
): Promise<boolean> {
    if (process.env.CONSENT_ENFORCEMENT_ENABLED === "false") return true;
    return evaluateDataConsent(userId, scopes);
}

export async function enforceDataConsent(
    userId: string,
    scopes: ConsentScope[] = USER_DATA_CONSENT_SCOPES
): Promise<NextResponse | null> {
    if (process.env.CONSENT_ENFORCEMENT_ENABLED === "false") return null;
    try {
        if (await hasDataConsent(userId, scopes)) return null;
    } catch {
        // 依赖异常不能误判为“未同意”：返回可重试 503，避免数据库抖动时前端清本地同意或阻塞删除权
        return apiError("SERVICE_UNAVAILABLE", "授权状态暂时无法校验，请稍后重试", 503);
    }
    return apiError(
        "CONSENT_REQUIRED",
        "请先同意隐私政策、服务条款及面部/健康信息处理规则后再访问数据",
        403
    );
}
