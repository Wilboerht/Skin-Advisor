import prisma from "@/lib/prisma";
import { startOfTodayShanghai } from "@/lib/time";
import { logger } from "@/lib/logger";
import { bumpSharedCacheVersion, getSharedCacheVersion } from "@/lib/shared-cache";

export interface AdminDashboardOverview {
    totalUsers: number;
    totalProducts: number;
    totalSessions: number;
    completedSessions: number;
    todaySessions: number;
    todayCompletions: number;
    completionRate: number;
    testedUsers: number;
    aiProducts: number;
    productSyncedAt: string | null;
}

export interface AdminSkinTypeDistributionItem {
    key: string;
    name: string;
    value: number;
    fill: string;
}

export interface AdminWeeklyGrowthItem {
    day: string;
    started: number;
    completed: number;
}

export interface AdminDashboardStats {
    overview: AdminDashboardOverview;
    skinTypeDistribution: AdminSkinTypeDistributionItem[];
    weeklyGrowth: AdminWeeklyGrowthItem[];
}

const VALID_SKIN_TYPES = [
    "dry",
    "oily",
    "combination",
    "combination_dry",
    "combination_oily",
    "sensitive",
    "normal",
] as const;

const SKIN_TYPE_LABELS: Record<string, string> = {
    dry: "干性",
    oily: "油性",
    combination: "混合性",
    combination_dry: "混干",
    combination_oily: "混油",
    sensitive: "敏感",
    normal: "中性",
};

function getSkinTypeColor(type: string): string {
    const colors: Record<string, string> = {
        dry: "#5B8FB9",
        oily: "#C19F70",
        combination: "#8B7355",
        combination_dry: "#4E8C87",
        combination_oily: "#6B8E9E",
        sensitive: "#D97706",
        normal: "#3D4430",
    };
    return colors[type] || "#4F6B7A";
}

const STATS_CACHE_TTL_MS = 30_000;
const STATS_CACHE_NAMESPACE = "admin-stats";
let statsCache: { value: AdminDashboardStats; expiresAt: number; version: number } | null = null;
let statsInflight: Promise<AdminDashboardStats> | null = null;
let statsGeneration = 0;

/** 管理端用户/产品变更后立即失效（本地 + 共享版本号通知其他实例） */
export function invalidateAdvisorDashboardStatsCache(): void {
    statsGeneration += 1;
    statsCache = null;
    statsInflight = null;
    void bumpSharedCacheVersion(STATS_CACHE_NAMESPACE);
}

/**
 * 子站管理端仪表盘统计（admin stats 路由与主站控制中台内部接口共用）。
 * 30 秒缓存 + 并发防击穿 + 共享版本号失效，避免每次刷新都重复全表聚合。
 */
export async function getAdvisorDashboardStats(options: { fresh?: boolean } = {}): Promise<AdminDashboardStats> {
    if (options.fresh) {
        statsGeneration += 1;
        statsCache = null;
        statsInflight = null;
        void bumpSharedCacheVersion(STATS_CACHE_NAMESPACE);
    }
    const version = await getSharedCacheVersion(STATS_CACHE_NAMESPACE);
    if (statsCache && statsCache.expiresAt > Date.now() && statsCache.version === version) {
        return statsCache.value;
    }
    if (!statsInflight) {
        const currentGeneration = statsGeneration;
        statsInflight = loadAdvisorDashboardStats()
            .then((value) => {
                if (currentGeneration === statsGeneration) {
                    statsCache = { value, expiresAt: Date.now() + STATS_CACHE_TTL_MS, version };
                }
                return value;
            })
            .finally(() => {
                statsInflight = null;
            });
    }
    return statsInflight;
}

async function loadAdvisorDashboardStats(): Promise<AdminDashboardStats> {
    const [
        totalUsers,
        totalProducts,
        totalSessions,
        completedSessions,
        aiProducts,
        testedUsersRows,
        productSync,
    ] = await Promise.all([
        prisma.user.count(),
        prisma.product.count(),
        prisma.advisorSession.count(),
        prisma.advisorSession.count({ where: { completedAt: { not: null } } }),
        prisma.product.count({ where: { active: true, advisorAiEnabled: true } }),
        prisma.$queryRaw<Array<{ count: bigint }>>`
            SELECT COUNT(DISTINCT "userId")::bigint AS count
            FROM "AdvisorSession"
        `,
        prisma.product.aggregate({ _max: { sourceSyncedAt: true } }),
    ]);
    const testedUsers = Number(testedUsersRows[0]?.count ?? 0);
    const productSyncedAt = productSync._max.sourceSyncedAt?.toISOString() ?? null;

    let skinTypeRaw: Array<{ skin_type: string; count: bigint }> = [];
    try {
        skinTypeRaw = await prisma.$queryRaw<Array<{ skin_type: string; count: bigint }>>`
            SELECT
                LOWER(COALESCE(
                    "analysisResult"->'skinProfile'->>'type',
                    "analysisResult"->'skinAnalysis'->>'type',
                    "analysisResult"->'skinAnalysis'->>'skinType'
                )) as skin_type,
                COUNT(*) as count
            FROM "AdvisorSession"
            WHERE "analysisResult" IS NOT NULL
            GROUP BY 1
            HAVING LOWER(COALESCE(
                "analysisResult"->'skinProfile'->>'type',
                "analysisResult"->'skinAnalysis'->>'type',
                "analysisResult"->'skinAnalysis'->>'skinType'
            )) IS NOT NULL
        `;
    } catch (error) {
        logger.warn(
            "[admin-dashboard-stats] skin type aggregation failed, degrading to empty distribution:",
            error
        );
    }

    const skinTypeCount: Record<string, number> = Object.fromEntries(
        VALID_SKIN_TYPES.map((type) => [type, 0])
    );
    for (const row of skinTypeRaw) {
        const type = row.skin_type;
        if (type && (VALID_SKIN_TYPES as readonly string[]).includes(type)) {
            const count = Number(row.count);
            skinTypeCount[type] = Number.isFinite(count) && count >= 0 ? count : 0;
        }
    }

    const skinTypeDistribution: AdminSkinTypeDistributionItem[] = Object.entries(
        skinTypeCount
    ).map(([key, value]) => ({
        key,
        name: SKIN_TYPE_LABELS[key] || key.charAt(0).toUpperCase() + key.slice(1),
        value,
        fill: getSkinTypeColor(key),
    }));

    const timezone = "Asia/Shanghai";
    const todayStart = startOfTodayShanghai();
    const DAY_MS = 24 * 60 * 60 * 1000;
    // 最近 7 个北京时间自然日（含今天），而不是“now - 7*24h”导致的 8 天窗口
    const weekStart = new Date(todayStart.getTime() - 6 * DAY_MS);

    let weeklyRaw: Array<{ day: string; started: bigint; completed: bigint }> = [];
    try {
        weeklyRaw = await prisma.$queryRaw<
            Array<{ day: string; started: bigint; completed: bigint }>
        >`
            SELECT day, SUM(started)::bigint AS started, SUM(completed)::bigint AS completed
            FROM (
                SELECT
                    TO_CHAR("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day,
                    1 AS started, 0 AS completed
                FROM "AdvisorSession"
                WHERE "createdAt" >= ${weekStart}
                UNION ALL
                SELECT
                    TO_CHAR("completedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day,
                    0 AS started, 1 AS completed
                FROM "AdvisorSession"
                WHERE "completedAt" >= ${weekStart}
            ) t
            GROUP BY day
            ORDER BY day
        `;
    } catch (error) {
        logger.warn(
            "[admin-dashboard-stats] weekly trend aggregation failed, degrading to zero trend:",
            error
        );
    }

    const weeklyData: Record<string, { started: number; completed: number }> = {};
    for (const row of weeklyRaw) {
        weeklyData[row.day] = {
            started: Number(row.started),
            completed: Number(row.completed),
        };
    }

    const weeklyGrowth: AdminWeeklyGrowthItem[] = Array.from({ length: 7 }, (_, index) => {
        const date = new Date(todayStart.getTime() - (6 - index) * DAY_MS);
        const key = date.toLocaleDateString("en-CA", { timeZone: timezone });
        const data = weeklyData[key] ?? { started: 0, completed: 0 };
        return {
            day: date.toLocaleDateString("en-US", { timeZone: timezone, weekday: "short" }),
            started: data.started,
            completed: data.completed,
        };
    });
    const [todaySessions, todayCompletions] = await Promise.all([
        prisma.advisorSession.count({ where: { createdAt: { gte: todayStart } } }),
        prisma.advisorSession.count({ where: { completedAt: { gte: todayStart } } }),
    ]);

    return {
        overview: {
            totalUsers,
            totalProducts,
            totalSessions,
            completedSessions,
            todaySessions,
            todayCompletions,
            completionRate:
                totalSessions > 0 ? Math.round((completedSessions / totalSessions) * 100) : 0,
            testedUsers,
            aiProducts,
            productSyncedAt,
        },
        skinTypeDistribution,
        weeklyGrowth,
    };
}
