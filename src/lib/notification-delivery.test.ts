import { beforeEach, describe, expect, it, vi } from "vitest";
import { deliverWechatTemplate } from "./notification-delivery";
import { createSignedInternalApiHeaders } from "@/lib/internal-api";
import { circuitBreaker } from "@/lib/circuit-breaker";
import { rateLimit } from "@/lib/ratelimit";

vi.mock("@/lib/internal-api", () => ({ createSignedInternalApiHeaders: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: vi.fn() }));
vi.mock("@/lib/circuit-breaker", () => ({
    circuitBreaker: {
        allowRequest: vi.fn(),
        recordSuccess: vi.fn(),
        recordFailure: vi.fn(),
    },
}));
vi.mock("@/lib/logger", () => ({ aiLogger: { warn: vi.fn(), error: vi.fn() } }));

const signed = vi.mocked(createSignedInternalApiHeaders);
const breaker = vi.mocked(circuitBreaker);
const rateLimitMock = vi.mocked(rateLimit);
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
    vi.clearAllMocks();
    breaker.allowRequest.mockReturnValue(true);
    rateLimitMock.mockResolvedValue({ success: true, limit: 45, remaining: 44, reset: Date.now() + 1000 });
    signed.mockResolvedValue({
        config: { project: "advisor", key: "key", secret: "secret" },
        headers: { "X-Internal-API-Key": "key" },
    });
});

describe("deliverWechatTemplate", () => {
    it("4xx 不重试也不触发熔断失败", async () => {
        fetchMock.mockResolvedValue(new Response("bad request", { status: 400 }));
        const result = await deliverWechatTemplate({ userId: "user-1" });
        expect(result).toMatchObject({ success: false, retryable: false, status: 400 });
        expect(breaker.recordFailure).not.toHaveBeenCalled();
    });

    it("5xx 可补偿重试并记录熔断失败", async () => {
        fetchMock.mockResolvedValue(new Response("unavailable", { status: 503 }));
        const result = await deliverWechatTemplate({ userId: "user-1" });
        expect(result).toMatchObject({ success: false, retryable: true, status: 503 });
        expect(breaker.recordFailure).toHaveBeenCalledOnce();
    });

    it("每次投递都生成新的签名头", async () => {
        fetchMock.mockResolvedValue(new Response("ok", { status: 200 }));
        await deliverWechatTemplate({ userId: "user-1" });
        await deliverWechatTemplate({ userId: "user-1" });
        expect(signed).toHaveBeenCalledTimes(2);
        expect(breaker.recordSuccess).toHaveBeenCalledTimes(2);
    });

    it("透传去重键并读取主站 messageId", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({
            success: true,
            data: { accepted: true, queued: 1, messageId: "message-1" },
        }), { status: 200 }));
        const result = await deliverWechatTemplate({ userId: "user-1" }, "dedupe-1");
        expect(result).toMatchObject({ success: true, providerMessageId: "message-1" });
        const request = fetchMock.mock.calls[0][1];
        expect(request.headers["X-Notification-Dedupe-Key"]).toBe("dedupe-1");
        expect(JSON.parse(request.body).dedupeKey).toBe("dedupe-1");
    });

    it("主站已接受（accepted=true）但未走公众号模板时不误判 CANCELLED", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({
            success: true,
            data: { accepted: true, sent: false, queued: 1, reason: "用户未绑定微信" },
        }), { status: 200 }));
        const result = await deliverWechatTemplate({ userId: "user-1" });
        expect(result).toMatchObject({ success: true, cancelled: false });
    });

    it("主站未接收任何渠道时标记 CANCELLED", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({
            success: true,
            data: { accepted: false, reason: "用户未绑定微信" },
        }), { status: 200 }));
        const result = await deliverWechatTemplate({ userId: "user-1" });
        expect(result).toMatchObject({ success: false, cancelled: true });
    });

    it("HTTP 200 但业务失败时不标记成功", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({
            success: false,
            error: { code: "WECHAT_REQUEST_ERROR", message: "upstream failed" },
        }), { status: 200 }));
        const result = await deliverWechatTemplate({ userId: "user-1" });
        expect(result).toMatchObject({ success: false, retryable: true });
    });

    it("429 延迟重试且不触发熔断失败", async () => {
        fetchMock.mockResolvedValue(new Response("rate limited", {
            status: 429,
            headers: { "Retry-After": "30" },
        }));
        const result = await deliverWechatTemplate({ userId: "user-1" });
        expect(result).toMatchObject({ success: false, retryable: true, retryAfterMs: 30_000 });
        expect(breaker.recordFailure).not.toHaveBeenCalled();
    });

    it("本地速率限制生效时不再请求上游", async () => {
        rateLimitMock.mockResolvedValue({ success: false, limit: 45, remaining: 0, reset: Date.now() + 1000 });
        const result = await deliverWechatTemplate({ userId: "user-1" });
        expect(result).toMatchObject({ success: false, retryable: true });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("缺少密钥返回配置错误", async () => {
        signed.mockResolvedValue(null);
        const result = await deliverWechatTemplate({ userId: "user-1" });
        expect(result).toMatchObject({ success: false, retryable: true, retryAfterMs: 15 * 60 * 1000 });
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
