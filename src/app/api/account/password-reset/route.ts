import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/api-response";
import { ErrorCode } from "@/lib/error-codes";
import prisma from "@/lib/prisma";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { incrementTokenVersion } from "@/lib/auth";
import { callOfficialApi, type OfficialApiResponse } from "@/lib/official-api";
import { validatePasswordStrength } from "@/lib/password";
import { logger } from "@/lib/logger";
import { PHONE_REGEX } from "@/lib/validation";

const SMS_CODE_RE = /^\d{6}$/;

/**
 * 小程序找回/重置密码
 * POST /api/account/password-reset { phone, code, password, confirmPassword }
 *
 * 代理主站 /api/auth/reset-password；成功后失效该手机号在子站的本地会话/refresh token。
 */
export async function POST(req: NextRequest) {
    try {
        const ip = getClientIP(req);
        const ipLimit = await rateLimit(`reset-password-ip-${ip}`, "login", {
            maxRequests: 5,
            windowMs: 15 * 60 * 1000,
        });
        if (!ipLimit.success) {
            return apiError(ErrorCode.RATE_LIMITED, "请求过于频繁，请稍后再试", 429);
        }

        const body = await req.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return apiError(ErrorCode.VALIDATION_ERROR, "参数错误", 400);
        }
        const phone = typeof body.phone === "string" ? body.phone.trim() : "";
        const code = typeof body.code === "string" ? body.code.trim() : "";
        const password = typeof body.password === "string" ? body.password : "";
        const confirmPassword =
            typeof body.confirmPassword === "string" ? body.confirmPassword : password;

        if (!phone || !PHONE_REGEX.test(phone)) {
            return apiError(ErrorCode.VALIDATION_ERROR, "请输入有效的手机号", 400);
        }
        if (!SMS_CODE_RE.test(code)) {
            return apiError(ErrorCode.VALIDATION_ERROR, "验证码为 6 位数字", 400);
        }
        if (!password) {
            return apiError(ErrorCode.VALIDATION_ERROR, "缺少必填项", 400);
        }
        if (password !== confirmPassword) {
            return apiError(ErrorCode.VALIDATION_ERROR, "两次密码不一致", 400);
        }
        const passwordCheck = validatePasswordStrength(password);
        if (!passwordCheck.valid) {
            return apiError(ErrorCode.VALIDATION_ERROR, passwordCheck.message || "密码不符合要求", 400);
        }

        const result = await callOfficialApi<OfficialApiResponse<{ message: string }>>({
            method: "POST",
            path: "/api/auth/reset-password",
            body: {
                phone,
                code,
                password,
                confirmPassword: password,
            },
            requireSignature: false,
            timeoutMs: 30000,
            clientIp: ip,
        });
        if (!result) {
            return apiError(ErrorCode.UPSTREAM_ERROR, "重置未成功：上游服务响应异常", 502);
        }

        const responseData = result.data;
        if (!result.ok || !responseData.success) {
            return NextResponse.json(
                {
                    success: false,
                    error: responseData.error || {
                        code: ErrorCode.VALIDATION_ERROR,
                        message: "重置未成功",
                    },
                },
                { status: result.status || 400 }
            );
        }

        const localUser = await prisma.user.findUnique({
            where: { phoneNumber: phone },
            select: { id: true },
        });
        if (localUser) {
            await incrementTokenVersion(localUser.id);
            await prisma.refreshToken.updateMany({
                where: { userId: localUser.id, revokedAt: null },
                data: { revokedAt: new Date() },
            });
        }

        return NextResponse.json({
            success: true,
            data: { message: responseData.data?.message || "密码已重置" },
        });
    } catch (error) {
        logger.error("MP Password Reset Error", error);
        return apiError(ErrorCode.INTERNAL_ERROR, "应用系统异常，请稍后重试", 500);
    }
}
