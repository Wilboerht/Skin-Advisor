import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "../send-code/route";
import { callOfficialApi } from "@/lib/official-api";

const mocks = vi.hoisted(() => ({
    isSameOriginRequest: vi.fn(),
    rateLimit: vi.fn(),
    callOfficialApi: vi.fn(),
    cookies: vi.fn(),
}));

vi.mock("@/lib/same-origin", () => ({ isSameOriginRequest: mocks.isSameOriginRequest }));
vi.mock("@/lib/ratelimit", () => ({
    rateLimit: mocks.rateLimit,
    getClientIP: () => "127.0.0.1",
}));
vi.mock("@/lib/official-api", async (importOriginal) => ({
    ...await importOriginal<typeof import("@/lib/official-api")>(),
    callOfficialApi: mocks.callOfficialApi,
}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

const officialCall = vi.mocked(callOfficialApi);

function request() {
    return new NextRequest("https://smart.example.com/api/auth/send-code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: "13800138000", type: "reset" }),
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSameOriginRequest.mockReturnValue(true);
    mocks.rateLimit.mockResolvedValue({ success: true });
    mocks.cookies.mockResolvedValue({ getAll: () => [] });
});

describe("POST /api/auth/send-code", () => {
    it("上游 HTTP 200 但 success=false 时返回 502", async () => {
        officialCall.mockResolvedValue({
            ok: true,
            status: 200,
            data: { success: false, error: { message: "发送失败" } },
            rawBody: "{}",
            officialResponse: new Response("{}"),
        });
        const res = await POST(request());
        expect(res.status).toBe(502);
        const body = await res.json();
        expect(body.success).toBe(false);
    });

    it("上游确认 success=true 才返回成功", async () => {
        officialCall.mockResolvedValue({
            ok: true,
            status: 200,
            data: { success: true, data: { expiresIn: 600 } },
            rawBody: "{}",
            officialResponse: new Response("{}"),
        });
        const res = await POST(request());
        expect(res.status).toBe(200);
        expect((await res.json()).success).toBe(true);
    });
});
