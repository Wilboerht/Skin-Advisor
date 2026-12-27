import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";
import { createSsoMiddleware } from "@nihplod/sso-sdk/next";
import { verifySessionSignature, ADMIN_SESSION_COOKIE_NAME } from "@/lib/session-verify";
import { verifyCsrfToken } from "@/lib/csrf";
import { AUTH_COOKIE_NAME, AUTH_REFRESH_COOKIE_NAME, verifyToken, verifyRefreshToken } from "@/lib/auth-config";
import { ACCESS_TOKEN_COOKIE } from "@/lib/sso-auth";
import { SSO_INSECURE_LOCAL_DEV, getPublicOrigin } from "@/lib/sso-config";
import { PUBLIC_PATHS } from "@/lib/public-paths";
import { buildContentSecurityPolicy } from "@/lib/security-headers";

/**
 * Next.js 全局 Proxy (formerly Middleware)
 * 部署环境：云服务器（PM2 单实例常驻进程）
 * 注意：Next 16 中 proxy 默认运行于 Node.js runtime（不再是 Edge Runtime），
 * 但仍应保持轻量——重活（DB 查询等）留给 Route Handler。
 *
 * 公开路径清单位于 @/lib/public-paths（与 auth 回调的死循环防护共用）。
 */

const ssoMiddleware = createSsoMiddleware({
  clientId: process.env.NEXT_PUBLIC_SSO_CLIENT_ID!,
  // Confidential Client：introspect 校验必须携带客户端密钥（服务端变量，不进浏览器包）
  clientSecret: process.env.SSO_CLIENT_SECRET,
  ssoBaseUrl: process.env.NEXT_PUBLIC_SSO_BASE_URL!,
  redirectUri: process.env.NEXT_PUBLIC_SSO_REDIRECT_URI!,
  scopes: process.env.NEXT_PUBLIC_SSO_SCOPES || "openid profile phone membership birthday profile:write phone:write password:write",
    publicPaths: PUBLIC_PATHS,
    // 本地 HTTP 开发模式：与 callback/logout/login 保持一致（生产被 SDK 强制忽略）
    insecureLocalDev: SSO_INSECURE_LOCAL_DEV,
    // 服务器间调用（introspect）的内网地址；未配置时走公网（SDK 默认行为）
    serverBaseUrl: process.env.SSO_SERVER_BASE_URL || undefined,
});

function normalizePathname(pathname: string): string {
    return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

/**
 * 是否为真正的静态资源请求。
 *
 * 旧实现对所有 `.json/.js/...` 结尾路径直接 NextResponse.next()，
 * 连 `/api/*` 也会被提前放行，导致 proxy 层的 Admin 鉴权/CSRF/安全头被绕过。
 * 这里只对明确的静态前缀与“非 API/Admin”的扩展名生效，避免未来新增
 * 动态 API 路由时出现安全缺口。
 */
function isStaticAssetRequest(pathname: string): boolean {
    if (
        pathname === "/api" ||
        pathname.startsWith("/api/") ||
        pathname === "/admin" ||
        pathname.startsWith("/admin/")
    ) {
        return false;
    }
    if (
        pathname.startsWith("/_next/") ||
        pathname.startsWith("/images/") ||
        pathname.startsWith("/mp-assets/") ||
        pathname.startsWith("/fonts/") ||
        pathname.startsWith("/models/")
    ) {
        return true;
    }
    return /\.(ico|png|jpg|jpeg|webp|avif|gif|svg|css|js|json|woff2?)$/.test(pathname);
}

/**
 * 检查 pathname 是否匹配公开路径（支持 :path* 通配符）。
 */
function isPublicPath(pathname: string): boolean {
    return PUBLIC_PATHS.some((p) => {
        if (!p.includes(":path*")) return pathname === p || pathname === p + "/";
        const prefix = p.replace(":path*", "");
        return pathname.startsWith(prefix);
    });
}
const SENSITIVE_PATHS = ["/api/admin", "/api/cron"];

// 页面缓存策略：只有公开静态内容页允许 CDN 短期缓存。
// 报告/结果/个人中心/日记包含个人数据，必须禁止共享缓存与浏览器缓存。
const PRIVATE_PAGE_PREFIXES = ["/reports", "/result", "/profile", "/diary"];
const PUBLIC_CACHE_PAGE_PREFIXES = [
    "/privacy",
    "/terms",
    "/preview",
    "/questions",
    "/face-scan",
];

function matchesPathPrefix(pathname: string, prefix: string): boolean {
    return pathname === prefix || pathname.startsWith(prefix + "/");
}

// AI 端点列表（高价值目标，需严格防护）
const AI_ENDPOINTS = ["/api/advisor/analyze", "/api/advisor/face-analyze"];

// 管理员区域公开路径（无需 session 检查）
const ADMIN_PUBLIC_PATHS = [
    "/admin/login",
    "/api/admin/auth/login",
    // 主站 Admin SSO 入口/回调（登录前无本地会话）
    "/api/admin/auth/sso/start",
    "/api/admin/auth/sso/callback",
    // break-glass 应急登录（默认禁用，由路由内 ADMIN_BREAK_GLASS_ENABLED 控制）
    "/admin/emergency-login",
    "/api/admin/auth/emergency-login",
    "/api/admin/cleanup-guests", // 支持 ADMIN_SECRET Bearer token（定时任务）
];

// 允许的源（生产环境限制为实际域名，开发环境放行 localhost）
const ALLOWED_ORIGINS = [
    process.env.NEXT_PUBLIC_SITE_URL || "",
    process.env.NEXT_PUBLIC_BASE_URL || "",
    // 本地开发自动放行
    ...(process.env.NODE_ENV !== "production" ? ["http://localhost:3000", "http://127.0.0.1:3000"] : []),
].filter(Boolean);

/**
 * 严格判断 Origin/Referer 是否属于允许列表。
 * 必须完整相等（Referer 取其 origin 部分），禁止前缀匹配，
 * 防止 https://smart.nihplod.cn.evil.com 之类的域名前缀绕过。
 */
function safeEqualSecret(provided: string | null, expected: string): boolean {
    if (!provided) return false;
    const providedBuf = Buffer.from(provided);
    const expectedBuf = Buffer.from(expected);
    return (
        providedBuf.length === expectedBuf.length &&
        providedBuf.length > 0 &&
        timingSafeEqual(providedBuf, expectedBuf)
    );
}

function isAllowedOrigin(value: string | null): boolean {
    if (!value) return false;
    return ALLOWED_ORIGINS.some((allowed) => {
        if (value === allowed) return true;
        // Referer 是完整 URL，提取其 origin 后再比较
        try {
            return new URL(value).origin === allowed;
        } catch {
            return false;
        }
    });
}

// 是否启用同源保护（任一允许源已配置即生效）
const ORIGIN_PROTECTION_ENABLED = ALLOWED_ORIGINS.length > 0;

// 演示模式：DISABLE_CSRF=true 时跳过所有 CSRF 检查（Origin + Token）。
// 生产环境强制忽略该开关，避免误配导致全站 CSRF 防护失效（启动校验也会报错）。
const DISABLE_CSRF =
    process.env.DISABLE_CSRF === "true" && process.env.NODE_ENV !== "production";

export async function proxy(request: NextRequest) {
    const { pathname: rawPathname } = request.nextUrl;
    // 统一尾斜杠，避免 `/api/advisor/analyze/` 绕过精确匹配的 AI 端点防护。
    const pathname = normalizePathname(rawPathname);

    // Skip Next.js internal routes and static assets before SSO check.
    // 注意：/api/* 与 /admin/* 永远不在此跳过，保证鉴权/CSRF/安全头不被扩展名绕过。
    if (isStaticAssetRequest(pathname)) {
        return NextResponse.next();
    }

    // ==================== break-glass 默认关闭 ====================
    // 在 proxy 层直接返回 404，避免页面因动态流式渲染在 notFound() 之前
    // 已发出 200 头，形成“状态 200 + 404 内容”的软 404。
    if (
        (pathname === "/admin/emergency-login" || pathname === "/admin/emergency-login/") &&
        process.env.ADMIN_BREAK_GLASS_ENABLED !== "true"
    ) {
        return new NextResponse(null, { status: 404 });
    }

    // ==================== SSO 一网通登录保护 ====================
    // API 路径不走 SSO middleware：无 token 时 SDK 会 302 到主站 authorize，
    // fetch 跨域跟随重定向必失败（应得 401）。API 的鉴权由各 route handler
    // 内的 getSessionUser 完成，返回标准 401 JSON；下方 CSRF/Admin 检查照常执行。
    const isApiPath = pathname.startsWith("/api/");

    // 管理端/内部接口统一请求体上限：这些接口通常只传结构化 JSON，
    // 2MB 足够覆盖商品同步等批量数据，防止超大 body 拖垮进程。
    // 例外：/api/admin/upload 是 10MB 商品图 multipart 上传，不能按 2MB 拦截。
    if (
        (pathname.startsWith("/api/admin") || pathname.startsWith("/api/internal")) &&
        pathname !== "/api/admin/upload"
    ) {
        const contentLength = Number(request.headers.get("content-length") || 0);
        if (Number.isFinite(contentLength) && contentLength > 2 * 1024 * 1024) {
            return NextResponse.json({ error: "Payload too large" }, { status: 413 });
        }
    }
    // 微信登录用户：持有有效本地 JWT（__Host-auth_token）但无 SSO Cookie
    //（主站微信 exchange 流程不在主站域种会话 Cookie），被 SDK middleware
    // 302 到主站会落到登录页、流程断裂，因此携带有效本地会话时跳过 SSO 检查。
    // 注意：此处只做纯验签（proxy 层不查 DB），tokenVersion 撤销有最长 30min 窗口
    //（本地 JWT TTL）；写操作仍由 route handler / CSRF 层二次校验。
    const localAuthCookieVal = request.cookies.get(AUTH_COOKIE_NAME)?.value;
    const localAccessValid = localAuthCookieVal ? Boolean(await verifyToken(localAuthCookieVal)) : false;
    // access JWT（30min）过期但本地 refresh token 仍有效时，也不能让 SDK 把微信用户
    // 302 到主站登录页：页面内的 getSessionUser 会用 refresh 做只读兜底，
    // 写操作由 fetchWithCsrf → session-init 完成轮换。
    const localRefreshCookieVal = request.cookies.get(AUTH_REFRESH_COOKIE_NAME)?.value;
    const localRefreshValid = localRefreshCookieVal ? Boolean(await verifyRefreshToken(localRefreshCookieVal)) : false;
    const hasValidLocalSession = localAccessValid || localRefreshValid;

    const ssoResponse = isApiPath || hasValidLocalSession ? null : await ssoMiddleware(request);
    if (ssoResponse && (ssoResponse.headers.get("location") || (ssoResponse.status >= 300 && ssoResponse.status < 400))) {
        // SDK middleware 的授权跳转不带 prompt 参数（SsoMiddlewareConfig 无此项），
        // 此处统一为 authorize 跳转追加 prompt=consent：建立子站会话前由主站
        // 展示确认页（当前账号 + 切换账号入口），避免主站已登录时子站静默自动登录
        const location = ssoResponse.headers.get("location");
        if (location) {
            try {
                const authorizeUrl = new URL(location);
                if (!authorizeUrl.searchParams.has("prompt")) {
                    authorizeUrl.searchParams.set("prompt", "consent");
                    ssoResponse.headers.set("location", authorizeUrl.toString());
                }
            } catch {
                // Location 非合法 URL 时保留原始跳转
            }
        }
        return ssoResponse;
    }

    // ==================== SSO 回调中断恢复 ====================
    // 若浏览器持有 SSO Cookie 但本地 JWT Cookie 缺失或无效（回调中断、
    // 浏览器关闭、JWT_SECRET 轮换等场景），自动引导至 session-init 重新签发。
    // API 路径排除在外：307 会保留 POST 方法导致 session-init 返回 405，
    // API 应直接返回 401 交由前端 fetchWithCsrf 触发会话重建。
    if (
        pathname !== "/api/auth/session-init" &&
        !pathname.startsWith("/api/") &&
        !pathname.startsWith("/_next/") &&
        !pathname.match(/\.\w+$/) &&
        !isPublicPath(pathname)
    ) {
        const ssoTokenCookie = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
        if (ssoTokenCookie && !hasValidLocalSession) {
            // 重定向基准取站点公网 origin：standalone 部署下 request.url 是进程
            // 监听地址（如 http://0.0.0.0:3002），会把浏览器重定向到不可达地址
            const recoveryUrl = new URL("/api/auth/session-init", getPublicOrigin() || request.url);
            recoveryUrl.searchParams.set("return_to", rawPathname + request.nextUrl.search);
            return NextResponse.redirect(recoveryUrl);
        }
    }

    const response = NextResponse.next();

    // ==================== CORS 全局配置 ====================
    const origin = request.headers.get("origin");
    if (origin && ALLOWED_ORIGINS.includes(origin)) {
        response.headers.set("Access-Control-Allow-Origin", origin);
        response.headers.set("Access-Control-Allow-Credentials", "true");
        response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CSRF-Token");
    }

    // 预检请求直接返回
    if (request.method === "OPTIONS") {
        return new NextResponse(null, { status: 204, headers: response.headers });
    }

    // ==================== Admin 区域鉴权 ====================
    const isAdminPage = pathname.startsWith("/admin");
    const isAdminApi = pathname.startsWith("/api/admin");
    if ((isAdminPage || isAdminApi) && !ADMIN_PUBLIC_PATHS.some((p) => pathname === p || pathname === p + "/")) {
        const adminSession = request.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value;
        const sessionData = adminSession
            ? await verifySessionSignature(adminSession)
            : null;
        const isValid = sessionData?.adminId != null;

        if (!isValid) {
            if (isAdminApi) {
                return NextResponse.json(
                    { success: false, error: "未登录", code: "UNAUTHORIZED" },
                    { status: 401 }
                );
            }
            // Admin page — redirect to login（基准取公网 origin，standalone 下 request.url 是监听地址）
            const loginUrl = new URL("/admin/login", getPublicOrigin() || request.url);
            const target = `${rawPathname}${request.nextUrl.search}`;
            if (target.startsWith("/admin") && target !== "/admin") {
                loginUrl.searchParams.set("redirect", target);
            }
            return NextResponse.redirect(loginUrl);
        }
    }

    // ==================== Admin API CSRF 防护 ====================
    if (!DISABLE_CSRF && isAdminApi && !ADMIN_PUBLIC_PATHS.some((p) => pathname === p || pathname === p + "/")) {
        const unsafeMethods = ["POST", "PUT", "PATCH", "DELETE"];
        if (unsafeMethods.includes(request.method)) {
            const reqOrigin = request.headers.get("origin");
            const referer = request.headers.get("referer");
            const isSameOrigin = isAllowedOrigin(reqOrigin) || isAllowedOrigin(referer);

            if (ORIGIN_PROTECTION_ENABLED && !isSameOrigin) {
                return NextResponse.json(
                    { error: "Forbidden: cross-origin mutations not allowed" },
                    { status: 403 }
                );
            }
        }
    }

    // ==================== C 端 API CSRF 防护 ====================
    if (!DISABLE_CSRF) {
    const csrfExemptPaths = [
        // 公开认证接口（SSO 迁移后仅保留仍被 AuthModal 使用的接口）
        "/api/auth/send-code",
        "/api/auth/reset-password",
        // 小程序找回密码（无浏览器 Cookie；路由内 IP 限流 + 主站短信验证码校验）
        "/api/account/password-reset/send-code",
        "/api/account/password-reset",
        "/api/auth/wechat",
        "/api/auth/wechat/bind",
        "/api/auth/session-init",   // SSO 本地 session 引导（尚无本地 JWT）
        // 登出：豁免 CSRF。路由内自带 POST-only + Origin/Referer 白名单同源校验，
        // 且登出是幂等降权操作；不豁免会让本地 JWT 过期/CSRF 不同步的用户
        // 陷入"会话已坏但退不出去"的死锁
        "/api/auth/logout",
        // 主站资料/会员变更 webhook：服务端到服务端调用，无浏览器 Cookie，
        // 无法通过 CSRF 校验；安全性由路由内 event_token 的 RS256 验签保证
        "/api/auth/profile-webhook",
        // 主站账号状态变更 webhook：同为服务端到服务端调用，无浏览器 Cookie；
        // 安全性由路由内 X-Webhook-Signature 的 HMAC-SHA256 验签保证
        "/api/auth/status-webhook",
        // 主站 backchannel logout 推送：同为服务端到服务端调用，无浏览器 Cookie；
        // 安全性由路由内 logout_token 的 RS256 验签（SDK）保证
        "/api/auth/backchannel-logout",
        // 匿名/埋点接口：sendBeacon 无法携带自定义 header
        "/api/advisor/analytics/track",
        // 微信服务器推送：无浏览器 Cookie，安全性由路由内 SHA1 签名校验保证
        "/api/wechat/webhook",
        // 测肤 AI 分析接口（游客测肤已下线，路由内强制登录；仍受 AI_ENDPOINTS 的 Origin/Referer/Content-Type 保护）
        "/api/advisor/face-analyze",
        "/api/advisor/analyze",
        // 测肤图片上传接口（无 JWT，无法通过 CSRF 校验）
        "/api/oss/sign",
        "/api/local-upload",
    ];
    // 前缀豁免：/api/internal/* 是主站服务端到服务端调用（无浏览器 Cookie，
    // 无法通过 CSRF 双重提交校验），与上方 webhook 豁免同模式；
    // 安全性由路由内 authorizeInternalRequest 的 HMAC-SHA256 签名保证
    // （签名覆盖方法+路径+时间戳+nonce+请求体哈希）。
    const csrfExemptPrefixes = ["/api/internal"];
    const isDevMockPoster = process.env.NODE_ENV !== "production"
        && pathname === "/api/advisor/reports/mock-session/poster";
    const isCApi = pathname.startsWith("/api/") && !isAdminApi && !isDevMockPoster
        && !csrfExemptPaths.some((p) => pathname === p || pathname === p + "/")
        && !csrfExemptPrefixes.some((p) => pathname === p || pathname.startsWith(p + "/"));
    if (isCApi) {
        const csrfResult = await verifyCsrfToken(request);
        if (!csrfResult.valid) {
            // 区分“未登录”与“CSRF 不匹配”，帮助前端与用户定位问题；
            // 统一携带 code 字段，前端可据此分支处理（会话重建/提示）
            const errorMessages: Record<typeof csrfResult.reason, { status: number; message: string; code: string }> = {
                ok: { status: 200, message: "", code: "" },
                missing_auth: { status: 401, message: "Unauthorized: session expired or not logged in", code: "UNAUTHORIZED" },
                missing_csrf_cookie: { status: 403, message: "Forbidden: CSRF cookie missing", code: "FORBIDDEN" },
                missing_csrf_header: { status: 403, message: "Forbidden: CSRF header missing", code: "FORBIDDEN" },
                jwt_invalid: { status: 401, message: "Unauthorized: session invalid", code: "TOKEN_EXPIRED" },
                jwt_missing_csrf: { status: 403, message: "Forbidden: CSRF token missing in session", code: "FORBIDDEN" },
                cookie_mismatch: { status: 403, message: "Forbidden: CSRF cookie mismatch", code: "FORBIDDEN" },
                jwt_mismatch: { status: 403, message: "Forbidden: CSRF token invalid", code: "FORBIDDEN" },
            };
            const { status, message, code } = errorMessages[csrfResult.reason];
            return NextResponse.json({ error: message, code }, { status });
        }
    }
    }

    // ==================== AI 端点额外防护 ====================
    const isAiEndpoint = AI_ENDPOINTS.some((p) => pathname === p);
    if (isAiEndpoint) {
        // 1. 仅允许 POST 方法
        if (request.method !== "POST") {
            return NextResponse.json(
                { error: "请求方式不支持" },
                { status: 405 }
            );
        }

        // 2. 检查 Origin / Referer（防止跨站请求）
        // Bearer 豁免：小程序/服务端调用方持 Authorization Bearer 凭据，无浏览器
        // ambient authority，不存在跨站伪造面（与 CSRF 豁免同理）；且小程序请求
        // 本就不带 Origin/Referer
        const authHeader = request.headers.get("authorization") || "";
        const hasBearer = /^Bearer\s+\S+$/.test(authHeader);
        const reqOrigin = request.headers.get("origin");
        const referer = request.headers.get("referer");
        const isSameOrigin = isAllowedOrigin(reqOrigin) || isAllowedOrigin(referer);

        // 如果配置了 ALLOWED_ORIGINS 但请求不带 Origin/Referer 或不匹配，拒绝
        if (ORIGIN_PROTECTION_ENABLED && !isSameOrigin && !hasBearer) {
            return NextResponse.json(
                { error: "Forbidden: cross-origin requests not allowed" },
                { status: 403 }
            );
        }

        // 3. 要求 Content-Type 为 application/json
        const contentType = request.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
            return NextResponse.json(
                { error: "Unsupported Media Type" },
                { status: 415 }
            );
        }
    }

    // ==================== 敏感路径额外防护 ====================
    const isSensitive = SENSITIVE_PATHS.some((p) => pathname.startsWith(p));
    if (isSensitive) {
        // 1. 禁止直接从公网 IP 访问（如果配置了内部代理，可通过 X-Real-IP 判断）
        const forwardedFor = request.headers.get("x-forwarded-for");
        // 如果未经过反向代理（没有 X-Forwarded-For），且不是本地开发环境，则额外记录
        if (!forwardedFor && process.env.NODE_ENV === "production") {
            // 不阻止，但可在此处增加 IP 白名单逻辑
        }

        // 2. Cron 路径强制要求 Authorization Header
        if (pathname.startsWith("/api/cron")) {
            const authHeader = request.headers.get("authorization");
            const cronSecret = process.env.CRON_SECRET;
            // 未配置 CRON_SECRET 时直接拒绝，避免路径被公开访问
            if (!cronSecret) {
                return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
            }
            if (!safeEqualSecret(authHeader, `Bearer ${cronSecret}`)) {
                return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
            }
        }
    }

    // ==================== 安全响应头（兜底）====================
    // 如果 next.config.ts 中的 headers 未生效，此处作为兜底
    if (process.env.NODE_ENV === "production" && !response.headers.has("Strict-Transport-Security")) {
        response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    }
    if (!response.headers.has("X-Content-Type-Options")) {
        response.headers.set("X-Content-Type-Options", "nosniff");
    }
    if (!response.headers.has("X-Frame-Options")) {
        response.headers.set("X-Frame-Options", "DENY");
    }
    if (!response.headers.has("Referrer-Policy")) {
        response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    }
    if (!response.headers.has("Content-Security-Policy")) {
        response.headers.set(
            "Content-Security-Policy",
            buildContentSecurityPolicy({
                allowUnsafeEval: process.env.NODE_ENV !== "production",
            })
        );
    }

    // ==================== 缓存控制 ====================
    // 静态资源长期缓存
    if (
        pathname.match(/\.(jpg|jpeg|png|webp|avif|gif|svg|ico|woff2?|ttf|eot|css)$/) ||
        pathname.startsWith("/_next/static/") ||
        pathname.startsWith("/fonts/") ||
        pathname.startsWith("/images/") ||
        pathname.startsWith("/mp-assets/") ||
        pathname.startsWith("/models/")
    ) {
        response.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    }

    // API 路由不缓存
    if (pathname.startsWith("/api/") && !response.headers.has("Cache-Control")) {
        response.headers.set("Cache-Control", "no-store, private");
    }

    // 页面缓存：个人页强制 private/no-store；公开页才允许 CDN 短期缓存。
    if (
        !pathname.startsWith("/api/") &&
        !pathname.startsWith("/admin/") &&
        !pathname.startsWith("/_next/") &&
        !pathname.match(/\.\w+$/)
    ) {
        const isPrivatePage = PRIVATE_PAGE_PREFIXES.some((p) => matchesPathPrefix(pathname, p));
        const isPublicCachePage =
            pathname === "/" || PUBLIC_CACHE_PAGE_PREFIXES.some((p) => matchesPathPrefix(pathname, p));

        if (isPrivatePage) {
            response.headers.set("Cache-Control", "private, no-store");
            const vary = response.headers.get("Vary");
            if (!vary) {
                response.headers.set("Vary", "Cookie");
            } else if (!/\bCookie\b/i.test(vary)) {
                response.headers.set("Vary", `${vary}, Cookie`);
            }
        } else if (isPublicCachePage && !response.headers.has("Cache-Control")) {
            response.headers.set(
                "Cache-Control",
                "public, max-age=300, s-maxage=600, stale-while-revalidate=86400"
            );
        }
    }

    return response;
}
