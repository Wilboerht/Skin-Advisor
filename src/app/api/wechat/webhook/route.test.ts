import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "crypto";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { consumeOnce } from "@/lib/distributed-state";

vi.mock("@/lib/distributed-state", () => ({ consumeOnce: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));

const TOKEN = "test-wechat-token";
const mockedConsumeOnce = vi.mocked(consumeOnce);

function request(path: "GET" | "POST", validSignature = true) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const nonce = `nonce-${path}`;
    const signature = validSignature
        ? createHash("sha1").update([TOKEN, timestamp, nonce].sort().join("")).digest("hex")
        : "invalid";
    return new NextRequest(
        `https://smart.example.com/api/wechat/webhook?signature=${signature}&timestamp=${timestamp}&nonce=${nonce}&echostr=hello`,
        { method: path }
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("WECHAT_TOKEN", TOKEN);
    mockedConsumeOnce.mockResolvedValue(true);
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("wechat webhook", () => {
    it("验签成功后才登记 nonce", async () => {
        const res = await GET(request("GET"));
        expect(res.status).toBe(200);
        expect(await res.text()).toBe("hello");
        expect(mockedConsumeOnce).toHaveBeenCalledOnce();
    });

    it("错误签名不会消耗 nonce", async () => {
        expect((await GET(request("GET", false))).status).toBe(403);
        expect(mockedConsumeOnce).not.toHaveBeenCalled();
    });

    it("分布式重放记录命中时拒绝请求", async () => {
        mockedConsumeOnce.mockResolvedValue(false);
        expect((await POST(request("POST"))).status).toBe(403);
    });
});
