/**
 * 顾问聊天图片 data URL 校验（内部接口防滥用）。
 *
 * 主站会先把图片压缩为 WebP 再传入；这里再做一次白名单与大小校验，
 * 避免内部接口被超大/伪造数据 URL 打穿，也避免非法格式进入视觉模型。
 */
export const CHAT_IMAGE_MAX_DATA_URL_CHARS = 4_000_000;
export const CHAT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

const DATA_URL_RE = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=\s]+)$/;

export type ChatImageValidation =
  | { ok: true; dataUrl: string; mimeType: string; bytes: number }
  | { ok: false; error: string };

export function validateChatImageDataUrl(input: unknown): ChatImageValidation {
  if (typeof input !== "string" || !input.trim()) {
    return { ok: false, error: "图片数据为空" };
  }
  if (input.length > CHAT_IMAGE_MAX_DATA_URL_CHARS) {
    return { ok: false, error: "图片数据过大" };
  }

  const match = DATA_URL_RE.exec(input.trim());
  if (!match) {
    return { ok: false, error: "图片仅支持 WebP / JPEG / PNG data URL" };
  }

  const base64 = match[2].replace(/\s/g, "");
  if (!base64) {
    return { ok: false, error: "图片数据为空" };
  }
  if (base64.length % 4 !== 0) {
    return { ok: false, error: "图片数据格式无效" };
  }

  const bytes = Buffer.byteLength(base64, "base64");
  if (bytes <= 0) {
    return { ok: false, error: "图片数据格式无效" };
  }
  if (bytes > CHAT_IMAGE_MAX_BYTES) {
    return { ok: false, error: "图片不能超过 2MB" };
  }

  return {
    ok: true,
    dataUrl: `data:${match[1]};base64,${base64}`,
    mimeType: match[1],
    bytes,
  };
}
