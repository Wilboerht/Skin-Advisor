/**
 * 管理端统一错误文案提取。
 * 后端错误响应存在两种结构：{ error: "字符串" } 与 { error: { code, message } }。
 * 组件中直接拼进 Error 会出现 "[object Object]"，统一走此工具解析。
 */
export function extractAdminErrorMessage(payload: unknown, fallback: string): string {
    if (typeof payload === "string" && payload.trim()) return payload.trim();
    if (payload && typeof payload === "object") {
        const record = payload as Record<string, unknown>;
        const err = record.error;
        if (typeof err === "string" && err.trim()) return err.trim();
        if (err && typeof err === "object") {
            const message = (err as Record<string, unknown>).message;
            if (typeof message === "string" && message.trim()) return message.trim();
        }
        const message = record.message;
        if (typeof message === "string" && message.trim()) return message.trim();
    }
    return fallback;
}

export async function parseAdminErrorResponse(response: Response, fallback: string): Promise<string> {
    const payload = await response.json().catch(() => null);
    return extractAdminErrorMessage(payload, fallback);
}
