import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { pushUrlsToBaidu, getAllSiteUrls } from "@/lib/baidu-push";
import { SITE_URL } from "@/lib/site-url";

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length > 0 && bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/**
 * GET /api/baidu-push（Authorization: Bearer <CRON_SECRET>）
 * 用于百度站长平台设置定时推送任务
 * 每天凌晨自动调用此接口推送全部 URL
 */
export async function GET(request: NextRequest) {
  const authorization = request.headers.get("authorization") || "";
  const bearer = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";
  const token = bearer || request.headers.get("x-cron-secret") || "";
  const expectedToken = process.env.CRON_SECRET;

  if (!expectedToken || !token || !safeEqual(token, expectedToken)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const site = SITE_URL;
  const baiduToken = process.env.BAIDU_PUSH_TOKEN;

  if (!baiduToken) {
    return NextResponse.json(
      { error: "BAIDU_PUSH_TOKEN not configured" },
      { status: 500 }
    );
  }

  try {
    const urls = getAllSiteUrls(site);
    const result = await pushUrlsToBaidu(site, baiduToken, urls);

    return NextResponse.json({
      success: true,
      pushed: result.success,
      remain: result.remain,
      total: urls.length,
      urls,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
