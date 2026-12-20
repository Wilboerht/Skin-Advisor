/**
 * 积分礼品列表 BFF
 * GET /api/account/points/gifts - 可兑换礼品（代理官网 /api/oauth/points/gifts）。
 */
import { NextRequest, NextResponse } from "next/server";
import { authorizeAccountBff, proxyOfficialJson } from "@/lib/account-bff-proxy";
import { buildDevGifts } from "@/lib/dev-preview";

export async function GET(req: NextRequest) {
    const auth = await authorizeAccountBff(req, { scope: "points" });
    if (auth.error) return auth.error;
    if (auth.devPreview) return NextResponse.json(buildDevGifts());
    return proxyOfficialJson({ token: auth.token, path: "/api/oauth/points/gifts" });
}
