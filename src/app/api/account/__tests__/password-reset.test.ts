import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
    rateLimit: vi.fn(),
    callOfficialApi: vi.fn(),
    incrementTokenVersion: vi.fn(),
    userFindUnique: vi.fn(),
    refreshUpdateMany: vi.fn(),
}));

vi.mock("@/lib/ratelimit", () => ({
    rateLimit: mocks.rateLimit,
    getClientIP: () => "127.0.0.1",
}));
vi.mock("@/lib/official-api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/official-api")>()),
    callOfficialApi: mocks.callOfficialApi,
}));
vi.mock("@/lib/auth", () => ({
    incrementTokenVersion: mocks.incrementTokenVersion,
}));
vi.mock("@/lib/prisma", () => ({
    default: {
        user: { findUnique: mocks.userFindUnique },
        refreshToken: { updateMany: mocks.refreshUpdateMany },
    },
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

import { POST as sendResetCode } from "../password-reset/send-code/route";
import { POST as resetPassword } from "../password-reset/route";

function jsonRequest(url: string, body: unknown) {
    return new NextRequest(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.rateLimit.mockResolvedValue({ success: true });
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.refreshUpdateMany.mockResolvedValue({ count: 0 });
});

describe("MP password reset send-code", () => {
    it("校验手机号并代理主站 reset 类型发码", async () => {
        mocks.callOfficialApi.mockResolvedValue({
            ok: true,
            status: 200,
            data: { success: true, data: { expiresIn: 300 } },
            rawBody: "{}",
            officialResponse: new Response("{}"),
        });
        const res = await sendResetCode(
            jsonRequest("https://smart.example.com/api/account/password-reset/send-code", {
                phone: "13800138000",
            })
        );
        expect(res.status).toBe(200);
        expect(mocks.callOfficialApi).toHaveBeenCalledWith(
            expect.objectContaining({
                method: "POST",
                path: "/api/auth/send-code",
                body: { phone: "13800138000", type: "reset" },
                requireSignature: false,
            })
        );
    });

    it("非法手机号返回 400", async () => {
        const res = await sendResetCode(
            jsonRequest("https://smart.example.com/api/account/password-reset/send-code", {
                phone: "123",
            })
        );
        expect(res.status).toBe(400);
        expect(mocks.callOfficialApi).not.toHaveBeenCalled();
    });
});

describe("MP password reset", () => {
    it("校验参数并代理主站重置密码", async () => {
        mocks.callOfficialApi.mockResolvedValue({
            ok: true,
            status: 200,
            data: { success: true, data: { message: "密码已重置" } },
            rawBody: "{}",
            officialResponse: new Response("{}"),
        });
        const res = await resetPassword(
            jsonRequest("https://smart.example.com/api/account/password-reset", {
                phone: "13800138000",
                code: "123456",
                password: "Ax9Kp2Lm",
                confirmPassword: "Ax9Kp2Lm",
            })
        );
        expect(res.status).toBe(200);
        expect(mocks.callOfficialApi).toHaveBeenCalledWith(
            expect.objectContaining({
                path: "/api/auth/reset-password",
                body: {
                    phone: "13800138000",
                    code: "123456",
                    password: "Ax9Kp2Lm",
                    confirmPassword: "Ax9Kp2Lm",
                },
            })
        );
    });

    it("两次密码不一致返回 400", async () => {
        const res = await resetPassword(
            jsonRequest("https://smart.example.com/api/account/password-reset", {
                phone: "13800138000",
                code: "123456",
                password: "Ax9Kp2Lm",
                confirmPassword: "Ax9Kp2Lx",
            })
        );
        expect(res.status).toBe(400);
        expect(mocks.callOfficialApi).not.toHaveBeenCalled();
    });

    it("重置成功后失效本地会话与 refresh token", async () => {
        mocks.callOfficialApi.mockResolvedValue({
            ok: true,
            status: 200,
            data: { success: true, data: { message: "密码已重置" } },
            rawBody: "{}",
            officialResponse: new Response("{}"),
        });
        mocks.userFindUnique.mockResolvedValue({ id: "user-1" });
        const res = await resetPassword(
            jsonRequest("https://smart.example.com/api/account/password-reset", {
                phone: "13800138000",
                code: "123456",
                password: "Ax9Kp2Lm",
                confirmPassword: "Ax9Kp2Lm",
            })
        );
        expect(res.status).toBe(200);
        expect(mocks.incrementTokenVersion).toHaveBeenCalledWith("user-1");
        expect(mocks.refreshUpdateMany).toHaveBeenCalled();
    });
});
