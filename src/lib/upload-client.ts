/**
 * 统一图片上传客户端：优先阿里云 OSS，未配置时降级本地存储。
 * 移动端常见 HEIC/HEIF/AVIF 及大图会先转 JPEG 压缩，保证扩展名与 MIME 一致。
 */
import { uploadImageToOSS, isOSSConfigured, type UploadMetadata } from "./oss-upload-client";
import { fetchWithCsrf, fetchWithRetry } from "./fetch-client";
import {
    ALLOWED_UPLOAD_TYPES,
    validateImageFile,
    validatePreparedImageFile,
    resolveImageMime,
    normalizeImageFilename,
} from "./upload-constants";

const COMPRESS_THRESHOLD_BYTES = 200 * 1024;

interface DecodedImage {
    source: CanvasImageSource;
    width: number;
    height: number;
    cleanup: () => void;
}

interface PreparedImage {
    blob: Blob;
    filename: string;
    mime: string;
}

function isHeicMime(mime: string | null): boolean {
    return mime === "image/heic" || mime === "image/heif";
}

async function decodeImage(file: Blob): Promise<DecodedImage> {
    if (typeof createImageBitmap === "function") {
        try {
            const bitmap = await createImageBitmap(file);
            return {
                source: bitmap,
                width: bitmap.width,
                height: bitmap.height,
                cleanup: () => bitmap.close(),
            };
        } catch {
            // Fall through to HTMLImageElement decoding (older iOS / HEIC native decode).
        }
    }

    const url = URL.createObjectURL(file);
    const cleanup = () => URL.revokeObjectURL(url);
    try {
        const img = new Image();
        img.decoding = "async";
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error("IMAGE_DECODE_FAILED"));
            img.src = url;
        });
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        if (!width || !height) throw new Error("IMAGE_DECODE_FAILED");
        return { source: img, width, height, cleanup };
    } catch (error) {
        cleanup();
        throw error;
    }
}

async function renderToJpeg(file: Blob, maxEdge: number): Promise<Blob> {
    const decoded = await decodeImage(file);
    try {
        const scale = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height));
        const width = Math.max(1, Math.round(decoded.width * scale));
        const height = Math.max(1, Math.round(decoded.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("CANVAS_UNAVAILABLE");

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(decoded.source, 0, 0, width, height);

        try {
            const blob = await new Promise<Blob | null>((resolve) => {
                canvas.toBlob((result) => resolve(result), "image/jpeg", 0.85);
            });
            if (!blob) throw new Error("IMAGE_ENCODE_FAILED");
            return blob;
        } finally {
            canvas.width = 0;
            canvas.height = 0;
        }
    } finally {
        decoded.cleanup();
    }
}

function withMimeType(file: Blob, mime: string): Blob {
    if (file.type === mime) return file;
    return new Blob([file], { type: mime });
}

async function prepareImage(
    file: Blob,
    filename: string,
    metadata?: UploadMetadata
): Promise<PreparedImage> {
    const sourceMime = resolveImageMime(file.type, filename);
    if (!sourceMime) {
        throw new Error("不支持的图片格式，请上传 JPG、PNG、WebP、GIF、HEIC 或 AVIF 图片");
    }

    const isNativeOutput = ALLOWED_UPLOAD_TYPES.includes(sourceMime);
    const needsConversion = !isNativeOutput;
    const needsCompression = file.size >= COMPRESS_THRESHOLD_BYTES;

    if (!needsConversion && !needsCompression) {
        return {
            blob: withMimeType(file, sourceMime),
            filename: normalizeImageFilename(filename, sourceMime),
            mime: sourceMime,
        };
    }

    const maxEdge = metadata?.kind === "avatar" ? 512 : 1200;
    try {
        const blob = await renderToJpeg(file, maxEdge);
        return {
            blob,
            filename: normalizeImageFilename(filename, "image/jpeg"),
            mime: "image/jpeg",
        };
    } catch {
        if (needsConversion) {
            if (isHeicMime(sourceMime)) {
                throw new Error("当前浏览器无法解析 HEIC/HEIF 照片，请将照片转为 JPG/PNG 后再上传");
            }
            throw new Error("图片解析失败，请更换图片后重试");
        }
        const fallbackFilename = normalizeImageFilename(filename, sourceMime);
        const fallbackBlob = withMimeType(file, sourceMime);
        try {
            validatePreparedImageFile(fallbackBlob, fallbackFilename, metadata?.kind);
        } catch {
            throw new Error("图片处理失败，请更换较小的 JPG/PNG 图片后重试");
        }
        return { blob: fallbackBlob, filename: fallbackFilename, mime: sourceMime };
    }
}

/**
 * 上传图片到云存储。
 * @param file 文件对象或 Blob
 * @param filename 文件名
 * @param metadata 可选的游客/会话/用途标识（kind=avatar 时进入 avatars/ 永久目录）
 */
export async function uploadImage(
    file: Blob,
    filename: string = "image.jpg",
    metadata?: UploadMetadata
): Promise<string> {
    validateImageFile(file, filename);
    const prepared = await prepareImage(file, filename, metadata);
    validatePreparedImageFile(prepared.blob, prepared.filename, metadata?.kind);
    const { blob: compressed, filename: uploadFilename, mime } = prepared;

    // 优先阿里云 OSS
    if (isOSSConfigured()) {
        try {
            return await uploadImageToOSS(compressed, uploadFilename, metadata);
        } catch (error) {
            console.warn("[Storage] OSS 上传失败，尝试备选方案", error);
        }
    }

    // 降级本地存储
    const signBody: Record<string, unknown> = {
        filename: uploadFilename,
        type: compressed.type || mime,
        size: compressed.size,
    };
    if (metadata?.sessionId) signBody.sessionId = metadata.sessionId;
    if (metadata?.guestId) signBody.guestId = metadata.guestId;
    if (metadata?.cookieId) signBody.cookieId = metadata.cookieId;
    if (metadata?.fingerprint) signBody.fingerprint = metadata.fingerprint;
    if (metadata?.kind) signBody.kind = metadata.kind;

    const signRes = await fetchWithCsrf("/api/oss/sign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(signBody),
    }, { retries: 2, timeoutMs: 15_000 });

    const signData = await signRes.json();
    if (!signRes.ok || !signData.success) {
        throw new Error(signData.error || "获取上传签名未成功");
    }

    const {
        storage,
        uploadUrl,
        publicUrl,
        ossAccessKeyId,
        policy,
        signature,
        key,
        successActionStatus,
    } = signData.data;

    const contentType = compressed.type || mime;

    if (storage === "oss") {
        const form = new FormData();
        form.append("key", key);
        form.append("policy", policy);
        form.append("OSSAccessKeyId", ossAccessKeyId);
        form.append("signature", signature);
        form.append("success_action_status", successActionStatus || "201");
        form.append("Content-Type", contentType);
        form.append("file", compressed, uploadFilename);

        const uploadRes = await fetchWithRetry(uploadUrl, {
            method: "POST",
            body: form,
        }, { timeoutMs: 60_000, retries: 2 });

        if (!uploadRes.ok) {
            throw new Error("上传图片到 OSS 未成功");
        }
        return publicUrl;
    }

    const uploadRes = await fetchWithCsrf(uploadUrl, {
        method: "PUT",
        headers: {
            "Content-Type": contentType,
        },
        body: compressed,
    }, { retries: 2, timeoutMs: 60_000 });

    if (!uploadRes.ok) {
        throw new Error("上传图片到本地存储失败");
    }

    return publicUrl.startsWith("/uploads/")
        ? new URL(publicUrl, window.location.origin).toString()
        : publicUrl;
}
