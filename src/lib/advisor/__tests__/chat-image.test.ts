import { describe, expect, it } from "vitest";
import {
  CHAT_IMAGE_MAX_BYTES,
  validateChatImageDataUrl,
} from "../chat-image";

function dataUrl(mime: string, bytes: number): string {
  return `data:${mime};base64,${Buffer.alloc(bytes, 1).toString("base64")}`;
}

describe("validateChatImageDataUrl", () => {
  it("接受 WebP / JPEG / PNG 的合法 data URL", () => {
    for (const mime of ["image/webp", "image/jpeg", "image/png"]) {
      const result = validateChatImageDataUrl(dataUrl(mime, 64));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.mimeType).toBe(mime);
        expect(result.bytes).toBe(64);
      }
    }
  });

  it("拒绝空值、非图片与伪造前缀", () => {
    expect(validateChatImageDataUrl("").ok).toBe(false);
    expect(validateChatImageDataUrl("https://example.com/a.png").ok).toBe(false);
    expect(validateChatImageDataUrl("data:image/gif;base64,AAAA").ok).toBe(false);
    expect(validateChatImageDataUrl("data:text/plain;base64,AAAA").ok).toBe(false);
    expect(validateChatImageDataUrl("data:image/webp;base64,!!!").ok).toBe(false);
  });

  it("拒绝超过 2MB 的图片", () => {
    const result = validateChatImageDataUrl(dataUrl("image/webp", CHAT_IMAGE_MAX_BYTES + 1));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("2MB");
  });
});
