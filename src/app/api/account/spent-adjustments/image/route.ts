/**
 * 消费补录 BFF（凭证图片）
 * GET /api/account/spent-adjustments/image?key=<objectName>
 *
 * 代理官网 OAuth 资源端点 /api/oauth/spent-adjustments/image（Bearer 转发）：
 * 官网完成归属校验后 302 到私有 bucket 短时效签名 URL，这里原样透传重定向，
 * img/链接请求由浏览器跟随到签名地址，签名密钥不进入客户端代码。
 */
import { NextRequest, NextResponse } from "next/server";
import { authorizeAccountBff, bffError, normalizeUpstreamError } from "@/lib/account-bff-proxy";
import { OFFICIAL_BASE_URL } from "@/lib/account-bff";
import { logger } from "@/lib/logger";

const UPSTREAM_TIMEOUT_MS = 8000;

export async function GET(req: NextRequest) {
    // 凭证缩略图可能并发加载多张，限流放宽
    const auth = await authorizeAccountBff(req, { scope: "image", maxRequests: 120 });
    if (auth.error) return auth.error;

    const key = req.nextUrl.searchParams.get("key") ?? "";
    if (!key) {
        return bffError("INVALID_PARAMS", "参数错误", 400);
    }

    if (auth.devPreview) {
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
            '<rect width="240" height="160" fill="#F5F0E7"/>' +
            '<rect x="12" y="12" width="216" height="136" rx="12" fill="#FBF8F1" stroke="#DCD8CE"/>' +
            '<text x="120" y="78" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#4F6B7A">消费凭证示例</text>' +
            '<text x="120" y="100" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#8F887C">开发环境占位图</text>' +
            "</svg>";
        return new NextResponse(svg, {
            headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store" },
        });
    }

    try {
        const res = await fetch(
            `${OFFICIAL_BASE_URL}/api/oauth/spent-adjustments/image?key=${encodeURIComponent(key)}`,
            {
                headers: { Authorization: `Bearer ${auth.token}` },
                redirect: "manual",
                signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
                cache: "no-store",
            }
        );

        // 官网返回 302 签名地址：透传为子站端点的 302（no-store：签名地址不缓存）
        if (res.status >= 300 && res.status < 400) {
            const location = res.headers.get("location");
            if (location) {
                const redirect = NextResponse.redirect(location, 302);
                redirect.headers.set("Cache-Control", "no-store");
                return redirect;
            }
            return bffError("UPSTREAM_ERROR", "图片服务暂时不可用", 502);
        }

        // 官网本地私有存储直接返回 200 image/* 流：流式透传，避免整张图缓存在 BFF 内存
        const contentType = res.headers.get("content-type") || "";
        if (res.ok && contentType.toLowerCase().startsWith("image/")) {
            const upstreamLength = res.headers.get("content-length");
            const headers: Record<string, string> = {
                "Content-Type": contentType,
                "Cache-Control": "no-store, private",
                "X-Content-Type-Options": "nosniff",
                ...(upstreamLength ? { "Content-Length": upstreamLength } : {}),
            };
            if (res.body) {
                return new NextResponse(res.body as unknown as BodyInit, { status: 200, headers });
            }
            const buffer = await res.arrayBuffer();
            return new NextResponse(buffer, {
                status: 200,
                headers: { ...headers, "Content-Length": String(buffer.byteLength) },
            });
        }

        const data = await res.json().catch(() => null);
        return NextResponse.json(
            normalizeUpstreamError(data, res.status, {
                wwwAuthenticate: res.headers.get("www-authenticate"),
            }),
            { status: res.status }
        );
    } catch (err) {
        logger.warn("[account/spent-adjustments/image] 官网不可达", { error: String(err) });
        return bffError("UPSTREAM_ERROR", "图片服务暂时不可用", 502);
    }
}
