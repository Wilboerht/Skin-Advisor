import { NextRequest, NextResponse } from "next/server";
import { withAdminAuth } from "@/lib/admin-auth";
import { getAdvisorAIHealth } from "@/lib/admin-ai-health";
import { getClientIP, rateLimit } from "@/lib/ratelimit";

/**
 * Admin AI 服务健康检查 API
 * GET /api/admin/ai-health
 * 返回 AI 预算使用率、熔断器状态等实时健康指标
 */
export const GET = withAdminAuth(async (request: NextRequest) => {
    const limit = await rateLimit(`admin-ai-health-${getClientIP(request)}`, "default", {
        maxRequests: 60,
        windowMs: 60 * 1000,
    });
    if (!limit.success) {
        return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
    }
    try {
        const health = await getAdvisorAIHealth();
        return NextResponse.json(health, {
            headers: {
                "Cache-Control": "no-cache, no-store, max-age=0",
            },
        });
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return NextResponse.json({ error: message }, { status: 500 });
    }
});
