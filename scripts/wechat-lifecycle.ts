/**
 * 微信生命周期消息：Day 1 / Day 3 / Day 7 / 换季。
 * 用法：npx tsx scripts/wechat-lifecycle.ts [--dry-run] [--stage=day1|day3|day7|season|all]
 */

import { config } from "dotenv";
import { pathToFileURL } from "url";
import { Prisma, PrismaClient } from "@prisma/client";
import { getSeason, getSeasonLabel, type Season } from "../src/lib/weather-context";
import { startOfTodayShanghai, todayKeyShanghai } from "../src/lib/time";
import { UserRole } from "../src/lib/permissions";
import {
    enqueueNotificationBatch,
    processNotificationTasks,
    type EnqueueNotificationInput,
    type NotificationWorkerStats,
} from "../src/lib/notifications";

config({ path: ".env.production" });
config({ path: ".env" });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set (.env.production / .env)");
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Pool } = require("pg");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PrismaPg } = require("@prisma/adapter-pg");
const prisma = new PrismaClient({
    adapter: new PrismaPg(new Pool({ connectionString: databaseUrl })),
});

const BASE_URL = (process.env.NEXT_PUBLIC_BASE_URL || "https://smart.nihplod.cn").replace(/\/+$/, "");
const DRY_RUN = process.argv.includes("--dry-run");
const STAGE_ARG = process.argv.find((arg) => arg.startsWith("--stage="));
const TARGET_STAGE = STAGE_ARG?.split("=")[1] || "all";
const DAY_MS = 86_400_000;
const LOOKBACK_ARG = process.argv.find((arg) => arg.startsWith("--lookback="));
const LOOKBACK_DAYS = Math.max(1, Math.min(30, Math.floor(Number(LOOKBACK_ARG?.split("=")[1]) || 7)));
const BATCH_SIZE = 200;

type LifecycleStage = "day1" | "day3" | "day7";

const SEASON_CHANGE_MONTHS: Record<Season, number[]> = {
    spring: [3],
    early_summer: [5],
    midsummer: [7],
    autumn: [9],
    winter: [11],
};

function completedWindow(daysAgo: number) {
    const today = startOfTodayShanghai();
    const start = new Date(today.getTime() - (daysAgo + LOOKBACK_DAYS - 1) * DAY_MS);
    const end = new Date(today.getTime() - (daysAgo - 1) * DAY_MS);
    return { start, end };
}

type LifecycleSession = {
    userId: string;
    sessionId: string;
    completedAt: Date;
    analysisResult: unknown;
    userName: string | null;
};
type LifecycleCursor = { userId: string; completedAt: Date };

async function sessionsForStage(stage: LifecycleStage, cursor: LifecycleCursor | null) {
    const daysAgo = { day1: 1, day3: 3, day7: 7 }[stage];
    const { start, end } = completedWindow(daysAgo);
    const cursorCondition = cursor
        ? Prisma.sql`AND (
            latest."completedAt" < ${cursor.completedAt}
            OR (latest."completedAt" = ${cursor.completedAt} AND latest."userId" > ${cursor.userId})
        )`
        : Prisma.empty;
    return prisma.$queryRaw<LifecycleSession[]>`
        SELECT latest.*
        FROM (
            SELECT DISTINCT ON (s."userId")
                s."userId", s."sessionId", s."completedAt", s."analysisResult", u."name" AS "userName"
            FROM "AdvisorSession" s
            JOIN "User" u ON u."id" = s."userId"
            WHERE s."userId" IS NOT NULL
              AND s."completedAt" >= ${start}
              AND s."completedAt" < ${end}
              AND u."role" <> ${UserRole.DISABLED}
            ORDER BY s."userId", s."completedAt" DESC
        ) latest
        WHERE TRUE ${cursorCondition}
        ORDER BY latest."completedAt" DESC, latest."userId" ASC
        LIMIT ${BATCH_SIZE + 1}
    `;
}

async function enqueueStage(stage: LifecycleStage): Promise<number> {
    let total = 0;
    let cursor: LifecycleCursor | null = null;

    while (true) {
        const rows = await sessionsForStage(stage, cursor);
        const sessions = rows.slice(0, BATCH_SIZE);
        const tasks: EnqueueNotificationInput[] = [];

        for (const session of sessions) {
            const userId = session.userId;
            const userName = session.userName || "用户";
            const result = session.analysisResult as Record<string, unknown> | null;
            const dedupeKey = `lifecycle:${stage}:${session.sessionId}:${userId}`;
            let payload: Record<string, unknown>;

            if (stage === "day1") {
                const faceAnalysis = result?.faceAnalysis as { overallScore?: unknown } | undefined;
                const score = typeof faceAnalysis?.overallScore === "number"
                    ? faceAnalysis.overallScore
                    : "未知";
                payload = {
                    templateType: "lifecycle_day1",
                    userName,
                    reportUrl: `${BASE_URL}/reports/${session.sessionId}`,
                    score,
                };
            } else if (stage === "day3") {
                const rawProducts = result?.products;
                const firstProduct = Array.isArray(rawProducts) ? rawProducts[0] as {
                    name?: string;
                } : undefined;
                payload = {
                    templateType: "lifecycle_day3",
                    userName,
                    productName: firstProduct?.name || "推荐产品",
                };
            } else {
                payload = {
                    templateType: "lifecycle_day7",
                    userName,
                    feedbackUrl: `${BASE_URL}/reports/${session.sessionId}`,
                };
            }

            if (DRY_RUN) continue;
            tasks.push({
                type: `lifecycle_${stage}`,
                userId,
                sessionId: session.sessionId,
                dedupeKey,
                payload: { userId, ...payload },
            });
        }
        if (!DRY_RUN) await enqueueNotificationBatch(tasks, prisma);
        total += sessions.length;
        if (rows.length <= BATCH_SIZE) break;
        const last = sessions[sessions.length - 1];
        cursor = { userId: last.userId, completedAt: last.completedAt };
    }

    console.log(`${stage}: 找到 ${total} 个目标用户（回看 ${LOOKBACK_DAYS} 天）`);
    return total;
}

async function enqueueSeasonMessages(): Promise<number> {
    const [year, currentMonth, today] = todayKeyShanghai().split("-").map(Number);
    const currentSeason = getSeason(currentMonth);
    const seasonLabel = getSeasonLabel(currentSeason);
    if (!SEASON_CHANGE_MONTHS[currentSeason]?.includes(currentMonth) || today > 3) {
        console.log(`季节提醒：当前 ${currentMonth} 月 ${today} 日不在发送窗口`);
        return 0;
    }

    const activeUsers = await prisma.advisorSession.findMany({
        where: {
            completedAt: { gte: new Date(Date.now() - 30 * DAY_MS) },
            userId: { not: null },
            user: { is: { role: { not: UserRole.DISABLED } } },
        },
        select: { userId: true, user: { select: { name: true } } },
        distinct: ["userId"],
        orderBy: { userId: "asc" },
    });
    console.log(`${seasonLabel}提醒：找到 ${activeUsers.length} 个目标用户`);

    for (const record of activeUsers) {
        if (!record.userId || DRY_RUN) continue;
        const userId = record.userId;
        await enqueueNotificationBatch([{
            type: "season_change",
            userId,
            dedupeKey: `season:${year}:${currentSeason}:${userId}`,
            payload: {
                userId,
                templateType: "season_change",
                userName: record.user?.name || "用户",
                season: seasonLabel,
                recommendUrl: `${BASE_URL}/?ref=season_${currentSeason}`,
            },
        }], prisma);
    }
    return activeUsers.length;
}

function addStats(total: NotificationWorkerStats, batch: NotificationWorkerStats) {
    for (const key of Object.keys(total) as Array<keyof NotificationWorkerStats>) {
        total[key] += batch[key];
    }
}

async function drainNotifications(): Promise<NotificationWorkerStats> {
    const total: NotificationWorkerStats = {
        scanned: 0,
        claimed: 0,
        accepted: 0,
        retrying: 0,
        dead: 0,
        cancelled: 0,
        leaseLost: 0,
    };
    while (true) {
        const batch = await processNotificationTasks({ limit: 50 }, prisma);
        addStats(total, batch);
        if (batch.scanned < 50) break;
    }
    return total;
}

export async function runLifecycle() {
    if (!["all", "day1", "day3", "day7", "season"].includes(TARGET_STAGE)) {
        throw new Error(`未知阶段: ${TARGET_STAGE}`);
    }
    console.log(`微信生命周期消息 | 模式: ${DRY_RUN ? "DRY RUN" : "正式执行"} | 阶段: ${TARGET_STAGE}`);

    if (TARGET_STAGE === "all" || TARGET_STAGE === "day1") await enqueueStage("day1");
    if (TARGET_STAGE === "all" || TARGET_STAGE === "day3") await enqueueStage("day3");
    if (TARGET_STAGE === "all" || TARGET_STAGE === "day7") await enqueueStage("day7");
    if (TARGET_STAGE === "all" || TARGET_STAGE === "season") await enqueueSeasonMessages();

    if (DRY_RUN) return;
    const stats = await drainNotifications();
    console.log(`通知处理完成: ${JSON.stringify(stats)}`);
    if (stats.dead > 0) {
        throw new Error(`通知存在永久失败: dead=${stats.dead}`);
    }
    if (stats.leaseLost > 0) {
        console.warn(`${stats.leaseLost} 条任务已由其他 worker 接管`);
    }
    if (stats.retrying > 0) {
        console.warn(`${stats.retrying} 条通知已持久化，等待后台重试`);
    }
}

const isEntrypoint = process.argv[1]
    && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isEntrypoint) {
    runLifecycle()
        .catch((error) => {
            console.error("生命周期消息执行失败:", error);
            process.exitCode = 1;
        })
        .finally(() => prisma.$disconnect());
}
