/**
 * 兑换记录 BFF
 * GET /api/account/points/redemptions?offset=10 - 我的兑换记录（代理官网同路径端点）。
 */
import { NextRequest, NextResponse } from "next/server";
import { authorizeAccountBff, proxyOfficialJson } from "@/lib/account-bff-proxy";
import { buildDevRedemptions } from "@/lib/dev-preview";

export async function GET(req: NextRequest) {
    const auth = await authorizeAccountBff(req, { scope: "points" });
    if (auth.error) return auth.error;
    if (auth.devPreview) return NextResponse.json(buildDevRedemptions());

    const offset = req.nextUrl.searchParams.get("offset");
    const query = offset != null ? `?offset=${encodeURIComponent(offset)}` : "";
    return proxyOfficialJson({ token: auth.token, path: `/api/oauth/points/redemptions${query}` });
}
