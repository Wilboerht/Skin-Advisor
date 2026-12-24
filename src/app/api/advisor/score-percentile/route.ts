import { NextRequest, NextResponse } from "next/server";
import { getScoreDistribution } from "@/lib/score-percentile-db";
import {
    fallbackPercentileForScore,
    MIN_PERCENTILE_SAMPLE_SIZE,
    percentileFromDistribution,
    SEED_SCORE_DISTRIBUTION,
} from "@/lib/score-percentile";
import { getClientIP, rateLimit } from "@/lib/ratelimit";

/**
 * 综合评分真实百分位：按「每个用户最近一次含真实视觉评分的测肤」聚合。
 * 聚合与缓存实现见 lib/score-percentile-db.ts（内部客服报告接口共用同一口径）。
 */
export async function GET(request: NextRequest) {
    const ipLimit = await rateLimit(`score-percentile-ip-${getClientIP(request)}`, "default", {
        maxRequests: 60,
        windowMs: 60_000,
    });
    if (!ipLimit.success) {
        return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
    }
    const rawParam = request.nextUrl.searchParams.get("score");
    // Number(null) === 0：缺少参数时不能静默按 0 分计算百分位
    if (rawParam == null || rawParam.trim() === "") {
        return NextResponse.json({ error: "score is required" }, { status: 400 });
    }
    const raw = Number(rawParam);
    if (!Number.isFinite(raw) || raw < 0 || raw > 100) {
        return NextResponse.json({ error: "score must be a number between 0 and 100" }, { status: 400 });
    }
    const score = Math.round(raw);

    try {
        const dist = await getScoreDistribution();
        return NextResponse.json(
            {
                percentile: percentileFromDistribution(dist, score),
                sampleSize: dist.total,
                reliable: dist.total >= MIN_PERCENTILE_SAMPLE_SIZE,
            },
            { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=1800" } }
        );
    } catch (error) {
        // 数据库不可用等异常：用初始量种子分布兜底，保证排名始终可展示，且不写缓存
        console.error("[score-percentile] aggregate failed, using seed distribution:", error);
        return NextResponse.json({
            percentile: fallbackPercentileForScore(score),
            sampleSize: SEED_SCORE_DISTRIBUTION.total,
            reliable: false,
        });
    }
}
