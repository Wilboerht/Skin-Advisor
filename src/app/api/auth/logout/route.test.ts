import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
    queue: vi.fn(),
    retry: vi.fn(),
    clear: vi.fn(),
    poisonSso: vi.fn(),
    poisonLocal: vi.fn(),
    revokeLocal: vi.fn(),
    revokeSso: vi.fn(),
    markRevoked: vi.fn(),
    after: vi.fn(),
}));

vi.hoisted(() => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://smart.nihplod.cn";
    process.env.NEXT_PUBLIC_SSO_CLIENT_ID = "client-1";
    process.env.NEXT_PUBLIC_SSO_BASE_URL = "https://nihplod.cn";
    process.env.NEXT_PUBLIC_SSO_REDIRECT_URI = "https://smart.nihplod.cn/api/auth/callback";
});

vi.mock("@nihplod/sso-sdk/next", () => ({
    createLogoutRouteHandler: () => async () => {
        const response = NextResponse.json(
            { success: false },
            { status: 503, headers: { "X-SSO-Revocation": "failed" } }
        );
        response.cookies.set("__Host-nihplod_sso_pending_revoke", JSON.stringify(["sso-refresh"]));
        return response;
    },
    toInsecureCookieName: (name: string) => name.replace(/^__(Host|Secure)-/, ""),
}));
vi.mock("next/server", async (original) => {
    const actual = await original<typeof import("next/server")>();
    return { ...actual, after: mocks.after };
});
vi.mock("@/lib/auth", () => ({
    clearLocalSession: mocks.clear,
    revokeLocalRefreshToken: mocks.revokeLocal,
    poisonLocalRefreshCache: mocks.poisonLocal,
}));
vi.mock("@/lib/auth-config", () => ({ AUTH_REFRESH_COOKIE_NAME: "__Host-auth_refresh_token" }));
vi.mock("@/lib/csrf", () => ({ verifyCsrfToken: vi.fn() }));
vi.mock("@/lib/sso-config", () => ({
    SSO_INSECURE_LOCAL_DEV: false,
    getPublicOrigin: () => "https://smart.nihplod.cn",
}));
vi.mock("@/lib/wechat-constants", () => ({
    USER_COOKIE_NAME: "user",
    USER_REFRESH_COOKIE_NAME: "user_refresh",
    USER_ACCESS_COOKIE_OPTIONS: { path: "/" },
    USER_REFRESH_COOKIE_OPTIONS: { path: "/" },
}));
vi.mock("@/lib/sso-auth", () => ({
    awaitInflightRotation: vi.fn().mockResolvedValue(null),
    poisonRefreshCache: mocks.poisonSso,
    revokeSsoToken: mocks.revokeSso,
    markAccessTokenRevoked: mocks.markRevoked,
    REFRESH_TOKEN_COOKIE: "__Host-nihplod_sso_rt",
    ACCESS_TOKEN_COOKIE: "__Host-nihplod_sso_at",
}));
vi.mock("@/lib/sso-revocation", () => ({
    queueSsoTokenRevocation: mocks.queue,
    retrySsoRevocationTasks: mocks.retry,
}));

import { POST } from "./route";

beforeEach(() => {
    vi.clearAllMocks();
    mocks.queue.mockResolvedValue(undefined);
    mocks.poisonSso.mockResolvedValue(true);
    mocks.poisonLocal.mockResolvedValue(true);
    mocks.revokeLocal.mockResolvedValue(true);
    mocks.revokeSso.mockResolvedValue(true);
    mocks.markRevoked.mockResolvedValue(true);
});

describe("logout revocation failure", () => {
    it("保留 503 并入队，不改写为成功", async () => {
        const request = new NextRequest("https://smart.nihplod.cn/api/auth/logout", {
            method: "POST",
            headers: {
                origin: "https://smart.nihplod.cn",
                "content-type": "application/json",
                cookie: "__Host-nihplod_sso_rt=sso-refresh",
            },
            body: JSON.stringify({ scope: "local" }),
        });
        const response = await POST(request);
        expect(response.status).toBe(503);
        await expect(response.json()).resolves.toMatchObject({
            success: false,
            error: { code: "REVOCATION_FAILED" },
        });
        expect(mocks.queue).toHaveBeenCalledWith("sso-refresh", "refresh_token");
        expect(mocks.after).toHaveBeenCalled();
    });
});
