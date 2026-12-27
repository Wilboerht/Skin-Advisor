import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/api-response";
import { ErrorCode } from "@/lib/error-codes";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { callOfficialApi, pickOfficialForwardCookies, type OfficialApiResponse } from "@/lib/official-api";
import { cookies } from "next/headers";
import { logger } from "@/lib/logger";
import { PHONE_REGEX } from "@/lib/validation";
import { isSameOriginRequest } from "@/lib/same-origin";



export async function POST(req: NextRequest) {
    try {
        // 该端点豁免了 proxy CSRF，必须自行校验同源，防止跨站短信轰炸
        if (!isSameOriginRequest(req)) {
            return apiError(ErrorCode.FORBIDDEN, "请求来源无效", 403);
        }

        const ip = getClientIP(req);
        // Shared rate limit key with forgot-password: 3 req/5min per IP
        const ipLimit = await rateLimit(`sms-send-ip-${ip}`, "login", { maxRequests: 3, windowMs: 5 * 60 * 1000 });
        if (!ipLimit.success) {
            return apiError(ErrorCode.RATE_LIMITED, "验证码发送过于频繁，请稍后再试", 429);
        }

        const body = await req.json();

        if (!body.phone || !PHONE_REGEX.test(body.phone)) {
            return apiError(ErrorCode.VALIDATION_ERROR, "请输入有效的手机号", 400);
        }

        const validTypes = ["register", "login", "reset"];
        if (!body.type || !validTypes.includes(body.type)) {
            return apiError(ErrorCode.VALIDATION_ERROR, "无效的验证码类型", 400);
        }

        const cookieStore = await cookies();
        // 只转发官网会话所需 Cookie；本地 auth_token/csrf_token/admin_session 不得外传
        const authCookies = pickOfficialForwardCookies(cookieStore.getAll());

        const result = await callOfficialApi<OfficialApiResponse<{ expiresIn: number }>>({
            method: "POST",
            path: "/api/auth/send-code",
            body,
            cookies: authCookies,
            requireSignature: false,
            timeoutMs: 30000,
            // 透传真实客户端 IP：配置 SUBSITE_PROXY_KEY 后主站按真实 IP 限流并记录 SmsCode.ipAddress
            clientIp: ip,
        });

        if (!result) {
            return apiError(ErrorCode.UPSTREAM_ERROR, "验证码发送未成功：上游服务响应异常", 502);
        }

        const responseData = result.data;

        if (!result.ok || !responseData.success) {
            return NextResponse.json(
                { success: false, error: responseData.error || { code: ErrorCode.UPSTREAM_ERROR, message: "验证码发送未成功" } },
                { status: !result.ok ? result.status : 502 }
            );
        }

        return NextResponse.json(responseData);

    } catch (e) {
        logger.error("SendCode Proxy Error", e);
        return apiError(ErrorCode.INTERNAL_ERROR, "应用系统异常，请稍后重试", 500);
    }
}
