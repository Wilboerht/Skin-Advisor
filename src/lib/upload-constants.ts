/** 上传相关公共常量与校验 — 保持单一数据源 */
export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024; // 10MB
export const MAX_AVATAR_UPLOAD_SIZE = 5 * 1024 * 1024; // 5MB
export const MAX_IMAGE_SOURCE_SIZE = 30 * 1024 * 1024; // 30MB raw source before compression
export const ALLOWED_UPLOAD_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const ALLOWED_SOURCE_IMAGE_TYPES: readonly string[] = [
    ...ALLOWED_UPLOAD_TYPES,
    "image/heic",
    "image/heif",
    "image/avif",
];

const MIME_BY_EXT: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".jpe": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".avif": "image/avif",
};

const EXT_BY_MIME: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
};

function getExtension(filename?: string | null): string {
    const name = (filename || "").trim().toLowerCase();
    const dot = name.lastIndexOf(".");
    if (dot < 0 || dot === name.length - 1) return "";
    return name.slice(dot);
}

export function resolveImageMime(type?: string | null, filename?: string | null): string | null {
    const normalized = (type || "").trim().toLowerCase();
    if (normalized === "image/jpg" || normalized === "image/pjpeg") return "image/jpeg";
    if (normalized && normalized !== "application/octet-stream") return normalized;
    return MIME_BY_EXT[getExtension(filename)] ?? null;
}

export function getUploadSizeLimit(kind?: "face" | "avatar"): number {
    return kind === "avatar" ? MAX_AVATAR_UPLOAD_SIZE : MAX_UPLOAD_SIZE;
}

export function normalizeImageFilename(filename: string | undefined | null, mime: string): string {
    const ext = EXT_BY_MIME[mime] ?? ".jpg";
    const rawBase = (filename || "image").split(/[\\/]/).pop() || "image";
    const base = rawBase.replace(/\.[^.]*$/, "").trim() || "avatar";
    return `${base}${ext}`;
}

export function validateImageFile(file: Blob, filename?: string | null): void {
    const mime = resolveImageMime(file.type, filename);
    if (!mime || !ALLOWED_SOURCE_IMAGE_TYPES.includes(mime)) {
        throw new Error("不支持的图片格式，请上传 JPG、PNG、WebP、GIF、HEIC 或 AVIF 图片");
    }
    if (file.size > MAX_IMAGE_SOURCE_SIZE) {
        throw new Error("图片过大（超过 30MB），请选择较小的图片");
    }
}

export function validatePreparedImageFile(
    file: Blob,
    filename?: string | null,
    kind?: "face" | "avatar"
): void {
    const mime = resolveImageMime(file.type, filename);
    if (!mime || !ALLOWED_UPLOAD_TYPES.includes(mime)) {
        throw new Error("上传图片格式不支持，请更换图片后重试");
    }
    const maxSize = getUploadSizeLimit(kind);
    if (file.size > maxSize) {
        throw new Error(
            kind === "avatar"
                ? "头像图片压缩后仍超过 5MB，请更换较小的图片"
                : "图片大小超过 10MB 限制"
        );
    }
}
