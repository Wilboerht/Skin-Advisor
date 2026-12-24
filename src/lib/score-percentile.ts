/**
 * 综合评分百分位计算：与 DB/缓存解耦，便于单测。
 * 口径：按用户最近一次真实视觉评分统计，返回「超过百分之多少的用户」。
 *
 * 产品口径：
 * - 真实聚合结果夹在 1–97；
 * - 生产环境初始阶段样本不足时，用内置种子分布作为初始量兜底，保证排名始终可展示；
 * - 种子分布与真实分布合并统计，真实用户增长后会被自然稀释；
 * - 低分展示由前端配保护性文案，不在数据层做“面子分”修饰。
 */

/** 样本量达到该值才使用真实聚合 */
export const MIN_PERCENTILE_SAMPLE_SIZE = 50;

/** 真实百分位上限（留出“总有人更高”的观感，上限 97） */
const REAL_PERCENTILE_MAX = 97;

export interface ScoreBucket {
    score: number;
    count: number;
}

export interface ScoreDistribution {
    /** 分数直方图（顺序不敏感，计算时全量累加） */
    buckets: ScoreBucket[];
    /** 参与统计的用户数 */
    total: number;
}

export function buildDistribution(buckets: ScoreBucket[]): ScoreDistribution {
    const clean = buckets.filter(
        (b) => Number.isFinite(b.score) && Number.isFinite(b.count) && b.count > 0
    );
    return {
        buckets: clean,
        total: clean.reduce((sum, b) => sum + b.count, 0),
    };
}

/**
 * 「超过 X% 的用户」：严格高于该分数才算（同分不计入 below）。
 * 样本不足返回 null，由调用方决定是否使用初始量兜底。
 */
export function percentileFromDistribution(dist: ScoreDistribution, score: number): number | null {
    if (dist.total < MIN_PERCENTILE_SAMPLE_SIZE) return null;
    const boundedScore = Math.min(100, Math.max(0, score));
    let below = 0;
    for (const bucket of dist.buckets) {
        if (bucket.score < boundedScore) below += bucket.count;
    }
    return Math.min(REAL_PERCENTILE_MAX, Math.max(1, Math.round((below / dist.total) * 100)));
}

/**
 * 初始量种子分布：真实样本不足或聚合异常时兜底，保证「击败了全国 X% 的用户」始终可展示。
 * 形态按常见综合评分分布生成（集中在 60–75 分，高分端平滑衰减），共 451 个初始样本量。
 */
const INITIAL_SCORE_BUCKETS: ScoreBucket[] = Array.from({ length: 30 }, (_, index) => {
    const score = 40 + index * 2;
    const weight = Math.exp(-0.5 * ((score - 61) / 12.5) ** 2);
    return { score, count: Math.max(1, Math.round(weight * 30)) };
});

export const SEED_SCORE_DISTRIBUTION: ScoreDistribution = buildDistribution(INITIAL_SCORE_BUCKETS);

/** 始终返回 1–97 的初始量百分位，用于客户端首屏/接口异常兜底 */
export function fallbackPercentileForScore(score: number): number {
    const boundedScore = Number.isFinite(score) ? score : 80;
    return percentileFromDistribution(SEED_SCORE_DISTRIBUTION, boundedScore) ?? 1;
}
