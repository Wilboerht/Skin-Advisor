import { describe, expect, it } from "vitest";
import { readJsonWithLimit } from "./http-body";

function jsonRequest(body: string): Request {
    return new Request("http://localhost/api/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
    });
}

describe("readJsonWithLimit", () => {
    it("解析合法 JSON", async () => {
        await expect(readJsonWithLimit(jsonRequest('{"ok":true}'), 1024)).resolves.toEqual({
            ok: true,
            data: { ok: true },
        });
    });

    it("超过上限时拒绝（不依赖 Content-Length）", async () => {
        const body = JSON.stringify({ value: "x".repeat(2048) });
        await expect(readJsonWithLimit(jsonRequest(body), 512)).resolves.toEqual({
            ok: false,
            reason: "too_large",
        });
    });

    it("非法 JSON 返回 invalid_json", async () => {
        await expect(readJsonWithLimit(jsonRequest("{not json"), 1024)).resolves.toEqual({
            ok: false,
            reason: "invalid_json",
        });
    });
});
