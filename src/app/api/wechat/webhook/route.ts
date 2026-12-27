import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { logger } from "@/lib/logger";
import { consumeOnce } from "@/lib/distributed-state";

const WEBHOOK_TIME_WINDOW_MS = 5 * 60 * 1000;
const NONCE_NAMESPACE = "wechat-webhook-nonce";

function isTimeInvalid(timestamp: string): boolean {
    const ts = Number(timestamp) * 1000;
    return !Number.isFinite(ts) || Math.abs(Date.now() - ts) > WEBHOOK_TIME_WINDOW_MS;
}

function safeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function expectedSignature(token: string, timestamp: string, nonce: string): string {
    return crypto.createHash("sha1").update([token, timestamp, nonce].sort().join("")).digest("hex");
}

function readParams(request: NextRequest) {
    const searchParams = request.nextUrl.searchParams;
    return {
        signature: searchParams.get("signature"),
        timestamp: searchParams.get("timestamp"),
        nonce: searchParams.get("nonce"),
        echostr: searchParams.get("echostr"),
    };
}

async function validateWebhook(request: NextRequest): Promise<
    { ok: true; nonce: string } | { ok: false; response: NextResponse }
> {
    const { signature, timestamp, nonce } = readParams(request);
    const token = process.env.WECHAT_TOKEN;
    if (!token) {
        logger.warn("WECHAT_TOKEN is not configured; webhook disabled");
        return { ok: false, response: new NextResponse("Not found", { status: 404 }) };
    }
    if (!signature || !timestamp || !nonce || nonce.length > 128) {
        return { ok: false, response: new NextResponse("Invalid Request", { status: 400 }) };
    }
    if (isTimeInvalid(timestamp)) {
        return { ok: false, response: new NextResponse("Invalid timestamp", { status: 403 }) };
    }
    if (!safeEqual(expectedSignature(token, timestamp, nonce), signature)) {
        logger.warn("微信 Webhook 验签失败");
        return { ok: false, response: new NextResponse("Invalid signature", { status: 403 }) };
    }

    const recorded = await consumeOnce(NONCE_NAMESPACE, nonce, WEBHOOK_TIME_WINDOW_MS);
    if (!recorded) {
        return { ok: false, response: new NextResponse("Replayed nonce", { status: 403 }) };
    }
    return { ok: true, nonce };
}

export async function GET(request: NextRequest) {
    const result = await validateWebhook(request);
    if (!result.ok) return result.response;
    const echostr = request.nextUrl.searchParams.get("echostr");
    return new NextResponse(echostr || "success");
}

// 当前仅验证公众号渠道存活；关注、取关和模板消息订阅状态由官网主站维护。
export async function POST(request: NextRequest) {
    const result = await validateWebhook(request);
    if (!result.ok) return result.response;
    return new NextResponse("success");
}
