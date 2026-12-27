import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/api-response";
import { ErrorCode } from "@/lib/error-codes";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { callOfficialApi, type OfficialApiResponse } from "@/lib/official-api";
import { logger } from "@/lib/logger";
import { PHONE_REGEX } from "@/lib/validation";

/**
 * 小程序重置密码：发送短信验证码
 * POST /api/account/password-reset/send-code { phone }
 *
 * 无浏览器 Cookie，靠 IP 限流 + 短信验证码本身保护；服务端代理主站
 * /api/auth/send-code（type=reset），由 callOfficialApi 自动完成主站 CSRF 转发。
 */
export async function POST(req: NextRequest) {
    try {
        const ip = getClientIP(req);
        // 与现有 /api/auth/send-code 共享 IP 限流桶，防止绕道轰炸短信
        const ipLimit = await rateLimit(`sms-send-ip-${ip}`, "login", {
            maxRequests: 3,
            windowMs: 5 * 60 * 1000,
        });
        if (!ipLimit.success) {
            return apiError(ErrorCode.RATE_LIMITED, "验证码发送过于频繁，请稍后再试", 429);
        }

        const body = await req.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return apiError(ErrorCode.VALIDATION_ERROR, "参数错误", 400);
        }
        const phone = typeof body.phone === "string" ? body.phone.trim() : "";
        if (!phone || !PHONE_REGEX.test(phone)) {
            return apiError(ErrorCode.VALIDATION_ERROR, "请输入有效的手机号", 400);
        }

        const result = await callOfficialApi<OfficialApiResponse<{ expiresIn: number }>>({
            method: "POST",
            path: "/api/auth/send-code",
            body: { phone, type: "reset" },
            requireSignature: false,
            timeoutMs: 30000,
            clientIp: ip,
        });
        if (!result) {
            return apiError(ErrorCode.UPSTREAM_ERROR, "验证码发送未成功：上游服务响应异常", 502);
        }
        const responseData = result.data;
        if (!result.ok || !responseData.success) {
            return NextResponse.json(
                {
                    success: false,
                    error: responseData.error || {
                        code: ErrorCode.UPSTREAM_ERROR,
                        message: "验证码发送未成功",
                    },
                },
                { status: !result.ok ? result.status : 502 }
            );
        }
        return NextResponse.json(responseData);
    } catch (error) {
        logger.error("MP Password Reset SendCode Error", error);
        return apiError(ErrorCode.INTERNAL_ERROR, "应用系统异常，请稍后重试", 500);
    }
}
