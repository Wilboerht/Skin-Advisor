/**
 * 收货地址（BFF 代理官网 OAuth 资源端点 /api/oauth/addresses，Bearer 转发）。
 * GET  /api/account/addresses - 地址列表（{ success, data: { addresses } }）
 * POST /api/account/addresses - 新增地址（第一条自动默认；上限由官网侧校验）
 */
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authorizeAccountBff, proxyOfficialJson, readJsonText, bffError } from "@/lib/account-bff-proxy";
import { buildDevAddresses } from "@/lib/dev-preview";

export async function GET(req: NextRequest) {
    const auth = await authorizeAccountBff(req, { scope: "addresses" });
    if (auth.error) return auth.error;
    if (auth.devPreview) return NextResponse.json(buildDevAddresses());
    return proxyOfficialJson({ token: auth.token, path: "/api/oauth/addresses" });
}

export async function POST(req: NextRequest) {
    const auth = await authorizeAccountBff(req, { scope: "addresses-write", maxRequests: 20 });
    if (auth.error) return auth.error;
    if (auth.devPreview) {
        return NextResponse.json({
            success: true,
            data: {
                address: {
                    id: "dev-address-2",
                    recipient: "开发测试",
                    phone: "187****0000",
                    region: "上海市 浦东新区",
                    detail: "世纪大道 100 号",
                    isDefault: false,
                },
            },
        });
    }
    const body = await readJsonText(req);
    if (body === null) {
        return bffError("VALIDATION_ERROR", "请求体不是合法的 JSON", 400);
    }
    return proxyOfficialJson({
        token: auth.token,
        path: "/api/oauth/addresses",
        method: "POST",
        body,
    });
}
