import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCron } from "../../scripts/run-cron.js";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
    vi.clearAllMocks();
});

describe("runCron", () => {
    it("使用本机地址、鉴权头和强制超时", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
        await runCron("/api/cron/notifications", {
            secret: "secret",
            baseUrl: "http://127.0.0.1:3002/",
            timeoutMs: 1000,
        });
        expect(fetchMock).toHaveBeenCalledWith(
            "http://127.0.0.1:3002/api/cron/notifications",
            expect.objectContaining({
                headers: { Authorization: "Bearer secret" },
                signal: expect.any(AbortSignal),
            })
        );
    });

    it("非 2xx 响应抛出错误，便于 cron 记录失败", async () => {
        fetchMock.mockResolvedValue(new Response("{}", { status: 503 }));
        await expect(runCron("/api/cron/notifications", {
            secret: "secret",
            baseUrl: "http://127.0.0.1:3002",
        })).rejects.toThrow("HTTP 503");
    });

    it("拒绝非 API 路径", async () => {
        await expect(runCron("https://example.com")).rejects.toThrow("Usage");
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
