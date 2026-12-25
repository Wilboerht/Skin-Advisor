import { describe, expect, it } from "vitest";
import {
    normalizeImageFilename,
    resolveImageMime,
    validateImageFile,
    validatePreparedImageFile,
} from "./upload-constants";

function blobOf(type: string, size: number): Blob {
    return new Blob([new Uint8Array(size)], { type });
}

describe("upload image constants", () => {
    it("accepts mobile photo formats including HEIC/HEIF/AVIF", () => {
        expect(resolveImageMime("image/heic", "IMG_0001.HEIC")).toBe("image/heic");
        expect(resolveImageMime("", "photo.HEIF")).toBe("image/heif");
        expect(resolveImageMime("application/octet-stream", "photo.avif")).toBe("image/avif");
        expect(resolveImageMime("", "photo.PNG")).toBe("image/png");
        expect(resolveImageMime("image/jpg", "photo.jpg")).toBe("image/jpeg");
        expect(() => validateImageFile(blobOf("image/heic", 1024), "IMG_0001.HEIC")).not.toThrow();
    });

    it("rejects unsupported formats and oversized raw sources", () => {
        expect(() => validateImageFile(blobOf("image/bmp", 1024), "a.bmp")).toThrow(/不支持的图片格式/);
        expect(() => validateImageFile(blobOf("", 128), "a.txt")).toThrow(/不支持的图片格式/);
        expect(() => validateImageFile(blobOf("image/jpeg", 31 * 1024 * 1024), "big.jpg")).toThrow(/30MB/);
    });

    it("only allows final upload output types and enforces avatar size", () => {
        expect(() => validatePreparedImageFile(blobOf("image/jpeg", 1024), "avatar.jpg", "avatar")).not.toThrow();
        expect(() => validatePreparedImageFile(blobOf("image/heic", 1024), "avatar.heic", "avatar")).toThrow(/格式不支持/);
        expect(() => validatePreparedImageFile(blobOf("image/jpeg", 6 * 1024 * 1024), "avatar.jpg", "avatar")).toThrow(/5MB/);
        expect(() => validatePreparedImageFile(blobOf("image/jpeg", 6 * 1024 * 1024), "photo.jpg", "face")).not.toThrow();
    });

    it("normalizes filename extension to match converted MIME", () => {
        expect(normalizeImageFilename("IMG_0001.HEIC", "image/jpeg")).toBe("IMG_0001.jpg");
        expect(normalizeImageFilename("image", "image/png")).toBe("image.png");
        expect(normalizeImageFilename("weird.name.JPG", "image/jpeg")).toBe("weird.name.jpg");
        expect(normalizeImageFilename("", "image/jpeg")).toBe("image.jpg");
    });
});
