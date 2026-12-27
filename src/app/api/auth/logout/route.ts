import { NextRequest, NextResponse, after } from "next/server";
import {
  createLogoutRouteHandler,
  toInsecureCookieName,
} from "@nihplod/sso-sdk/next";
import { queueSsoTokenRevocation, retrySsoRevocationTasks } from "@/lib/sso-revocation";
import { clearLocalSession, revokeLocalRefreshToken, poisonLocalRefreshCache } from "@/lib/auth";
import { AUTH_REFRESH_COOKIE_NAME } from "@/lib/auth-config";
import { verifyCsrfToken } from "@/lib/csrf";
import { SSO_INSECURE_LOCAL_DEV, getPublicOrigin } from "@/lib/sso-config";
import {
    USER_COOKIE_NAME,
    USER_REFRESH_COOKIE_NAME,
    USER_ACCESS_COOKIE_OPTIONS,
    USER_REFRESH_COOKIE_OPTIONS,
} from "@/lib/wechat-constants";
import {
    awaitInflightRotation,
    poisonRefreshCache,
    revokeSsoToken,
    markAccessTokenRevoked,
    REFRESH_TOKEN_COOKIE,
    ACCESS_TOKEN_COOKIE,
} from "@/lib/sso-auth";

const PENDING_REVOCATION_COOKIE_NAME = "__Host-nihplod_sso_pending_revoke";

const handler = createLogoutRouteHandler({
  clientId: process.env.NEXT_PUBLIC_SSO_CLIENT_ID!,
  // Confidential Client：撤销 refresh_token 必须携带客户端密钥（服务端变量，不进浏览器包）
  clientSecret: process.env.SSO_CLIENT_SECRET,
  ssoBaseUrl: process.env.NEXT_PUBLIC_SSO_BASE_URL!,
  redirectUri: process.env.NEXT_PUBLIC_SSO_REDIRECT_URI!,
  postLogoutRedirectUri: process.env.NEXT_PUBLIC_BASE_URL || "https://smart.nihplod.cn",
  // 分层退出：默认仅退出本站（local）；global 由请求体 scope 字段经下方翻译为
  // SDK 的 global=1 表单字段触发（redirectToSso 已弃用，勿再使用）
  defaultScope: "local",
  // 服务器间调用（discovery/revoke）的内网地址；未配置时走公网（SDK 默认行为）
  serverBaseUrl: process.env.SSO_SERVER_BASE_URL || undefined,
  // 本地 HTTP 开发模式：必须与 middleware/callback/login 保持一致
  insecureLocalDev: SSO_INSECURE_LOCAL_DEV,
});

// 允许的登出请求源（防 CSRF 登出：恶意页面不得通过 GET 链接/图片强制用户登出）
// getPublicOrigin() 兜底：env 未配置 NEXT_PUBLIC_SITE_URL 时也能匹配配置化公网域名
const ALLOWED_LOGOUT_ORIGINS = [
  getPublicOrigin(),
  process.env.NEXT_PUBLIC_SITE_URL || "",
  process.env.NEXT_PUBLIC_BASE_URL || "",
  ...(process.env.NODE_ENV !== "production"
    ? ["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:3002", "http://127.0.0.1:3002"]
    : []),
].filter(Boolean);

function isSameOriginRequest(req: NextRequest): boolean {
  const candidates = [req.headers.get("origin"), req.headers.get("referer")];
  return candidates.some((value) => {
    if (!value) return false;
    return ALLOWED_LOGOUT_ORIGINS.some((allowed) => {
      if (value === allowed) return true;
      try {
        return new URL(value).origin === allowed;
      } catch {
        return false;
      }
    });
  });
}

/**
 * SSO 登出处理器（同步清除本地 Session Cookie）。
 *
 * SSO SDK 的 createLogoutRouteHandler 仅清除 SSO Cookie
 *（__Host-nihplod_sso_at / __Host-nihplod_sso_rt），
 * 不会触及本地 JWT + CSRF Cookie（__Host-auth_token / __Host-csrf_token）。
 *
 * 若登出后不清除本地 Cookie，CSRF 校验在 Cookie 过期前（最多 30 天）仍会通过，
 * 导致已登出用户的浏览器在共享设备上仍可发起受保护写操作。
 *
 * 因此无论 SSO 登出成功与否，始终同步清除本地 session Cookie。
 *
 * 仅保留 POST：登出是状态变更操作，GET 登出可被恶意站点通过
 * <img>/<link> 等无需用户交互的方式触发（登出型 CSRF）。
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!isSameOriginRequest(req)) {
    // 部分浏览器/隐私模式下 Origin 与 Referer 都被剥离：此时回退校验
    // CSRF token（前端 logout 走 fetchWithCsrf，带 X-CSRF-Token 头）。
    // Origin/Referer 存在但不匹配是明确的跨站信号，直接 403 不降级；
    // 两者皆缺失且 CSRF 校验也失败才 403。
    const hasOriginHeaders = Boolean(req.headers.get("origin") || req.headers.get("referer"));
    if (hasOriginHeaders) {
      return NextResponse.json(
        { error: "Forbidden: cross-origin logout not allowed", code: "FORBIDDEN_ORIGIN" },
        { status: 403 }
      );
    }
    const csrfResult = await verifyCsrfToken(req);
    if (!csrfResult.valid) {
      return NextResponse.json(
        { error: "Forbidden: cross-origin logout not allowed", code: "FORBIDDEN_ORIGIN" },
        { status: 403 }
      );
    }
  }

  // 退出范围：自家前端以 JSON 提交 { scope: "local" | "global" }（默认 local）。
  // SDK handler 读的是 form-urlencoded 的 global 字段，这里把 scope 翻译成
  // 对应的表单体后构造新请求交给 SDK（无 JSON body / 解析失败一律按 local）
  let scope: "local" | "global" = "local";
  try {
    const body = (await req.clone().json()) as { scope?: unknown };
    if (body?.scope === "global") scope = "global";
  } catch { /* 无 JSON body：按默认 local */ }
  const sdkRequest = new NextRequest(req.url, {
    method: "POST",
    headers: req.headers,
    body: scope === "global" ? "global=1" : "",
  });

  // 登出与静默轮换的竞态防护：
  // UserProvider 的定时/visibilitychange 刷新会在后台触发 /api/auth/me 的
  // refresh_token 轮换。若轮换与登出并发，轮换响应携带的新 token Set-Cookie
  // 会在登出清理之后落地，把有效会话重新种回浏览器（"退出后过一会儿又自动登录"）。
  // 因此登出前先等待在途轮换拿到新 token，随后一并撤销新 token 并毒化缓存，
  // 让 30 秒内携带旧 refresh token 到达的轮换请求直接失败。
  const refreshToken = req.cookies.get(REFRESH_TOKEN_COOKIE)?.value ?? null;
  const rotated = refreshToken ? await awaitInflightRotation(refreshToken) : null;

  const response = await handler(sdkRequest);
  clearLocalSession(response);

  const sdkRevocationFailed =
    response.status === 503 || response.headers.get("X-SSO-Revocation") === "failed";
  if (sdkRevocationFailed) {
    const pendingCookieName = SSO_INSECURE_LOCAL_DEV
      ? toInsecureCookieName(PENDING_REVOCATION_COOKIE_NAME)
      : PENDING_REVOCATION_COOKIE_NAME;
    const failedTokens = new Set<string>();
    try {
      const pending = JSON.parse(response.cookies.get(pendingCookieName)?.value ?? "[]");
      if (Array.isArray(pending)) {
        for (const token of pending) {
          if (typeof token === "string" && token) failedTokens.add(token);
        }
      }
    } catch {
      // The current refresh token below is always retained as a fallback.
    }
    if (refreshToken) failedTokens.add(refreshToken);
    await Promise.allSettled(
      [...failedTokens].map((token) => queueSsoTokenRevocation(token, "refresh_token"))
    );
  }

  const revocations: Promise<boolean>[] = [];
  if (refreshToken) {
    revocations.push(poisonRefreshCache(refreshToken));
    if (rotated) {
      revocations.push(revokeSsoToken(rotated.refresh_token, "refresh_token"));
      revocations.push(revokeSsoToken(rotated.access_token, "access_token"));
      revocations.push(markAccessTokenRevoked(rotated.access_token));
    }
  }
  const accessToken = req.cookies.get(ACCESS_TOKEN_COOKIE)?.value ?? null;
  if (accessToken) {
    revocations.push(revokeSsoToken(accessToken, "access_token"));
    revocations.push(markAccessTokenRevoked(accessToken));
  }
  const localRefreshToken = req.cookies.get(AUTH_REFRESH_COOKIE_NAME)?.value ?? null;
  if (localRefreshToken) {
    revocations.push(poisonLocalRefreshCache(localRefreshToken));
    revocations.push(revokeLocalRefreshToken(localRefreshToken));
  }
  const revocationResults = await Promise.all(revocations);
  const revocationFailed = sdkRevocationFailed || revocationResults.some((result) => !result);
  if (revocationFailed) {
    after(async () => {
      await retrySsoRevocationTasks({ limit: 20, concurrency: 5, timeBudgetMs: 15_000 })
        .catch(() => undefined);
    });
  }

  response.cookies.set(USER_COOKIE_NAME, "", { ...USER_ACCESS_COOKIE_OPTIONS, maxAge: 0 });
  response.cookies.set(USER_REFRESH_COOKIE_NAME, "", { ...USER_REFRESH_COOKIE_OPTIONS, maxAge: 0 });

  let ssoLogoutUrl = scope === "global" ? response.headers.get("location") : null;
  if (ssoLogoutUrl) {
    // 子站“退出所有平台”需携带 all_devices=1，主站 /logout 确认页据此默认勾选全设备登出
    try {
      const url = new URL(ssoLogoutUrl);
      if (!url.searchParams.has("all_devices")) url.searchParams.set("all_devices", "1");
      ssoLogoutUrl = url.toString();
    } catch {
      // 非法 location 保持原值
    }
  }
  const body = revocationFailed
    ? {
        success: false,
        error: {
          code: "REVOCATION_FAILED",
          message: "本地已退出，但服务端凭证撤销未确认，系统将自动重试",
        },
        ...(ssoLogoutUrl ? { ssoLogoutUrl } : {}),
      }
    : ssoLogoutUrl
      ? { success: true, ssoLogoutUrl }
      : { ok: true };
  const json = NextResponse.json(body, {
    status: revocationFailed ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
  for (const h of response.headers.getSetCookie?.() ?? []) {
    json.headers.append("Set-Cookie", h);
  }
  return json;
}
