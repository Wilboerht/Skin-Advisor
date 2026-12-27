import { aiLogger } from "@/lib/logger";

export type AlertLevel = "info" | "warn" | "error";
export type AlertDeliveryStatus = "sent" | "deduped" | "unconfigured" | "failed";

export interface AlertInput {
    key: string;
    level: AlertLevel;
    title: string;
    message: string;
    metadata?: Record<string, unknown>;
}

export interface AlertSendResult {
    status: AlertDeliveryStatus;
    httpStatus?: number;
}

const DEDUPE_MS = 30 * 60 * 1000;
const MAX_SENT_KEYS = 1000;
const sent = new Map<string, number>();
const failed = new Map<string, number>();
const unconfigured = new Map<string, number>();
const pending = new Set<string>();

function rememberSent(key: string, now: number) {
    sent.set(key, now);
    if (sent.size > MAX_SENT_KEYS) {
        const oldest = sent.keys().next().value;
        if (oldest) sent.delete(oldest);
    }
}

export async function sendAlert(input: AlertInput): Promise<AlertSendResult> {
    const url = process.env.ALERT_WEBHOOK_URL?.trim();
    if (!url) {
        const now = Date.now();
        const lastWarning = unconfigured.get(input.key) ?? 0;
        if (now - lastWarning >= 60 * 60 * 1000) {
            unconfigured.set(input.key, now);
            aiLogger.warn("[Alerting] ALERT_WEBHOOK_URL 未配置", { key: input.key });
            return { status: "unconfigured" };
        }
        return { status: "deduped" };
    }

    const now = Date.now();
    const last = sent.get(input.key);
    const lastFailure = failed.get(input.key) ?? 0;
    if (
        (last && now - last < DEDUPE_MS) ||
        now - lastFailure < 60_000 ||
        pending.has(input.key)
    ) {
        return { status: "deduped" };
    }
    pending.add(input.key);

    let metadata = "";
    if (input.metadata) {
        try {
            const serialized = JSON.stringify(input.metadata);
            metadata = serialized ? `\n${serialized.slice(0, 1000)}` : "";
        } catch {
            metadata = "\n[metadata 无法序列化]";
        }
    }
    const text = `[${input.level.toUpperCase()}] ${input.title}\n${input.message}${metadata}`;
    const format = (process.env.ALERT_WEBHOOK_FORMAT || "generic").toLowerCase();
    const body = format === "feishu"
        ? { msg_type: "text", content: { text } }
        : format === "wecom"
            ? { msgtype: "text", text: { content: text } }
            : { text };

    try {
        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) {
            failed.set(input.key, Date.now());
            aiLogger.warn("[Alerting] webhook returned non-ok", { status: res.status, key: input.key });
            return { status: "failed", httpStatus: res.status };
        }
        rememberSent(input.key, now);
        failed.delete(input.key);
        return { status: "sent", httpStatus: res.status };
    } catch (error) {
        failed.set(input.key, Date.now());
        aiLogger.warn("[Alerting] webhook failed", { error: String(error), key: input.key });
        return { status: "failed" };
    } finally {
        pending.delete(input.key);
    }
}
