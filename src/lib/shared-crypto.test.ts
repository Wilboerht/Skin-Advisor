import { beforeEach, describe, expect, it } from "vitest";
import { decodeSharedSecret, encodeSharedSecret } from "./shared-crypto";

beforeEach(() => {
    process.env.JWT_SECRET = "test-jwt-secret-at-least-32-characters-long";
});

describe("shared-crypto", () => {
    it("加密后不含令牌明文并可正确解密", () => {
        const value = { access_token: "sensitive-access", refresh_token: "sensitive-refresh" };
        const encoded = encodeSharedSecret(value, "test-purpose");
        expect(encoded).not.toContain("sensitive-access");
        expect(encoded).not.toContain("sensitive-refresh");
        expect(decodeSharedSecret(encoded, "test-purpose")).toEqual(value);
    });

    it("用途隔离和密文篡改均会拒绝", () => {
        const encoded = encodeSharedSecret({ token: "secret" }, "purpose-a");
        expect(() => decodeSharedSecret(encoded, "purpose-b")).toThrow();
        expect(() => decodeSharedSecret(`${encoded.slice(0, -1)}x`, "purpose-a")).toThrow();
    });
});
