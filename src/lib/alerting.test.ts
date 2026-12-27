import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendAlert } from "./alerting";

vi.mock("@/lib/logger", () => ({ aiLogger: { warn: vi.fn() } }));
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const input = (key: string) => ({ key, level: "error" as const, title: "title", message: "message" });

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ALERT_WEBHOOK_URL", "https://alerts.example.com/webhook");
    vi.stubEnv("ALERT_WEBHOOK_FORMAT", "generic");
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("sendAlert", () => {
    it("未配置 webhook 时显式返回 unconfigured", async () => {
        vi.stubEnv("ALERT_WEBHOOK_URL", "");
        expect((await sendAlert(input("unconfigured"))).status).toBe("unconfigured");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("发送失败采用短退避，避免告警风暴", async () => {
        fetchMock.mockRejectedValue(new Error("network failure"));
        expect((await sendAlert(input("retry-after-failure"))).status).toBe("failed");
        expect((await sendAlert(input("retry-after-failure"))).status).toBe("deduped");
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("成功发送后才启用冷却去重", async () => {
        fetchMock.mockResolvedValue(new Response("ok", { status: 200 }));
        expect((await sendAlert(input("successful-dedupe"))).status).toBe("sent");
        expect((await sendAlert(input("successful-dedupe"))).status).toBe("deduped");
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("生成企业微信文本消息体", async () => {
        vi.stubEnv("ALERT_WEBHOOK_FORMAT", "wecom");
        fetchMock.mockResolvedValue(new Response("ok", { status: 200 }));
        await sendAlert(input("wecom-format"));
        const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
        expect(body.msgtype).toBe("text");
        expect(body.text.content).toContain("[ERROR] title");
    });
});
