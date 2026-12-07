/**
 * 带硬上限的请求体读取。
 *
 * `request.json()` 在 App Router 中没有默认体积限制；仅检查 Content-Length
 * 无法防御 chunked 编码/伪造头部。这里在流式读取时累计字节数，超过上限立即
 * cancel 读取器，避免恶意大 body 占满内存。
 */

export type ReadJsonResult<T> =
    | { ok: true; data: T }
    | { ok: false; reason: "too_large" | "invalid_json" };

export async function readJsonWithLimit<T = unknown>(
    request: Request,
    maxBytes: number
): Promise<ReadJsonResult<T>> {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        return { ok: false, reason: "too_large" };
    }

    // 测试/部分运行环境可能没有可读流，回退到标准 json()
    if (!request.body) {
        try {
            return { ok: true, data: (await request.json()) as T };
        } catch {
            return { ok: false, reason: "invalid_json" };
        }
    }

    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            total += value.byteLength;
            if (total > maxBytes) {
                await reader.cancel().catch(() => undefined);
                return { ok: false, reason: "too_large" };
            }
            chunks.push(value);
        }
    } catch {
        return { ok: false, reason: "invalid_json" };
    }

    try {
        const text = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
        return { ok: true, data: JSON.parse(text) as T };
    } catch {
        return { ok: false, reason: "invalid_json" };
    }
}
