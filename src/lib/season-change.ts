import prisma from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { UserRole } from "@/lib/permissions";
import { loadNotificationAvailability } from "@/lib/notification-availability";
import { enqueueNotificationBatch, type EnqueueNotificationInput } from "@/lib/notifications";
import { todayKeyShanghai } from "@/lib/time";

const DAY_MS = 86_400_000;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DEFAULT_TRIGGER_DATES = "03-01,06-01,09-01,12-01";
const DEFAULT_LOOKBACK_DAYS = 3;
const DEFAULT_AUDIENCE_DAYS = 180;
const DEFAULT_SEND_HOUR = 10;
const ENQUEUE_BATCH_SIZE = 500;
const MAX_LOOKBACK_DAYS = 14;
const MAX_AUDIENCE_DAYS = 730;

export type SeasonKey = "spring" | "summer" | "autumn" | "winter";

export interface SeasonChangeTrigger {
    triggerDate: string;
    year: number;
    seasonKey: SeasonKey;
    seasonLabel: string;
    ageDays: number;
}

export interface SeasonChangeScheduleResult {
    scheduled: number;
    candidates: number;
    skippedReason?: string;
    trigger?: SeasonChangeTrigger;
}

interface MonthDay {
    month: number;
    day: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) return fallback;
    return value;
}

function parseTriggerDates(raw: string | undefined): MonthDay[] {
    const source = (raw || DEFAULT_TRIGGER_DATES).trim();
    const parsed: MonthDay[] = [];
    const seen = new Set<string>();
    for (const token of source.split(",")) {
        const match = /^(\d{1,2})-(\d{1,2})$/.exec(token.trim());
        if (!match) continue;
        const month = Number(match[1]);
        const day = Number(match[2]);
        if (month < 1 || month > 12 || day < 1 || day > 31) continue;
        const probe = new Date(Date.UTC(2024, month - 1, day));
        if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) continue;
        const key = `${month}-${day}`;
        if (seen.has(key)) continue;
        seen.add(key);
        parsed.push({ month, day });
    }
    return parsed.length > 0 ? parsed : parseTriggerDates(DEFAULT_TRIGGER_DATES);
}

export function seasonForMonth(month: number): { seasonKey: SeasonKey; seasonLabel: string } {
    if (month >= 3 && month <= 5) return { seasonKey: "spring", seasonLabel: "春季" };
    if (month >= 6 && month <= 8) return { seasonKey: "summer", seasonLabel: "夏季" };
    if (month >= 9 && month <= 11) return { seasonKey: "autumn", seasonLabel: "秋季" };
    return { seasonKey: "winter", seasonLabel: "冬季" };
}

function dateKey(year: number, month: number, day: number): string {
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * 计算当前北京时间日期命中的换季活动档期。
 * 允许在触发日后的 lookbackDays 内补发（默认 3 天），同一档期由调用方按季节+年份去重。
 */
export function resolveSeasonChangeTrigger(
    now: Date = new Date(),
    options: { triggerDates?: string; lookbackDays?: number } = {}
): SeasonChangeTrigger | null {
    const lookbackDays = Math.min(
        MAX_LOOKBACK_DAYS,
        Math.max(1, Math.floor(options.lookbackDays ?? parsePositiveInt(
            process.env.SEASON_CHANGE_LOOKBACK_DAYS,
            DEFAULT_LOOKBACK_DAYS,
            1,
            MAX_LOOKBACK_DAYS
        )))
    );
    const triggerDates = parseTriggerDates(options.triggerDates ?? process.env.SEASON_CHANGE_TRIGGER_DATES);
    const todayKey = todayKeyShanghai(now);
    const [yearRaw, monthRaw, dayRaw] = todayKey.split("-").map(Number);
    const todayUtc = Date.UTC(yearRaw, monthRaw - 1, dayRaw);

    let best: SeasonChangeTrigger | null = null;
    for (const candidateYear of [yearRaw, yearRaw - 1]) {
        for (const { month, day } of triggerDates) {
            const candidateUtc = Date.UTC(candidateYear, month - 1, day);
            const probe = new Date(candidateUtc);
            if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) continue;
            const ageDays = Math.floor((todayUtc - candidateUtc) / DAY_MS);
            if (ageDays < 0 || ageDays >= lookbackDays) continue;
            if (
                !best ||
                ageDays < best.ageDays ||
                (ageDays === best.ageDays && candidateYear > best.year)
            ) {
                best = {
                    triggerDate: dateKey(candidateYear, month, day),
                    year: candidateYear,
                    ...seasonForMonth(month),
                    ageDays,
                };
            }
        }
    }
    return best;
}

export function resolveSeasonChangeLink(): string {
    const fallback = `${(process.env.NEXT_PUBLIC_SITE_URL || "https://smart.nihplod.cn").replace(/\/+$/, "")}/`;
    const raw = (process.env.SEASON_CHANGE_LINK || "").trim();
    if (!raw) return fallback;
    try {
        const url = new URL(raw);
        if (url.protocol === "https:" || (process.env.NODE_ENV !== "production" && url.protocol === "http:")) {
            return url.toString();
        }
    } catch {
        // 非法配置回落默认地址
    }
    logger.warn("[SeasonChange] SEASON_CHANGE_LINK 非法，使用默认首页链接");
    return fallback;
}

function shanghaiHour(now: Date): number {
    return new Date(now.getTime() + SHANGHAI_OFFSET_MS).getUTCHours();
}

interface SeasonChangeCandidate {
    userId: string;
    sessionId: string;
}

export function buildSeasonChangeTasks(
    candidates: SeasonChangeCandidate[],
    trigger: SeasonChangeTrigger,
    link: string
): EnqueueNotificationInput[] {
    return candidates.map((candidate) => ({
        type: "season_change",
        userId: candidate.userId,
        sessionId: candidate.sessionId,
        dedupeKey: `season-change:${trigger.year}:${trigger.seasonKey}:${candidate.userId}`,
        payload: {
            userId: candidate.userId,
            templateType: "season_change",
            season: trigger.seasonLabel,
            reportUrl: link,
            recommendUrl: link,
            sessionId: candidate.sessionId,
        },
    }));
}

/**
 * 换季营销通知调度（保留代码，默认不启用）：
 * - 仅显式设置 SEASON_CHANGE_ENABLED=true 后才运行；
 * - 默认在 3/6/9/12 月 1 日 10:00（北京时间）触发，可通过环境变量覆盖；
 * - 只触达近 180 天有已完成测肤且显式开启 season_change 偏好的活跃用户；
 * - 同一用户同一季节+年份仅入队一次；主站模板未配置时直接跳过，不写无效任务。
 */
export async function scheduleSeasonChangeCampaign(
    options: { now?: Date } = {}
): Promise<SeasonChangeScheduleResult> {
    if (process.env.SEASON_CHANGE_ENABLED !== "true") {
        return { scheduled: 0, candidates: 0, skippedReason: "disabled" };
    }
    const now = options.now ?? new Date();
    const sendHour = parsePositiveInt(process.env.SEASON_CHANGE_SEND_HOUR, DEFAULT_SEND_HOUR, 0, 23);
    if (shanghaiHour(now) !== sendHour) {
        return { scheduled: 0, candidates: 0, skippedReason: "outside_send_hour" };
    }
    const trigger = resolveSeasonChangeTrigger(now);
    if (!trigger) {
        return { scheduled: 0, candidates: 0, skippedReason: "outside_trigger_window" };
    }
    const availability = await loadNotificationAvailability();
    if (availability?.season_change !== true) {
        return { scheduled: 0, candidates: 0, skippedReason: "template_unavailable", trigger };
    }

    const audienceDays = parsePositiveInt(
        process.env.SEASON_CHANGE_AUDIENCE_DAYS,
        DEFAULT_AUDIENCE_DAYS,
        1,
        MAX_AUDIENCE_DAYS
    );
    const cutoff = new Date(now.getTime() - audienceDays * DAY_MS);
    const candidates = await prisma.$queryRaw<SeasonChangeCandidate[]>`
        SELECT latest."userId", latest."sessionId"
        FROM (
            SELECT DISTINCT ON (s."userId")
                s."userId",
                s."sessionId"
            FROM "AdvisorSession" s
            JOIN "User" u ON u."id" = s."userId"
            WHERE s."completedAt" IS NOT NULL
              AND s."completedAt" >= ${cutoff}
              AND u."role" <> ${UserRole.DISABLED}
            ORDER BY s."userId", s."completedAt" DESC
        ) latest
        JOIN "NotificationPreference" np
          ON np."userId" = latest."userId"
         AND np."topic" = ${"season_change"}
         AND np."enabled" = true
        ORDER BY latest."userId" ASC
    `;
    if (candidates.length === 0) {
        return { scheduled: 0, candidates: 0, trigger };
    }

    const link = resolveSeasonChangeLink();
    const tasks = buildSeasonChangeTasks(candidates, trigger, link);
    let scheduled = 0;
    for (let i = 0; i < tasks.length; i += ENQUEUE_BATCH_SIZE) {
        scheduled += await enqueueNotificationBatch(tasks.slice(i, i + ENQUEUE_BATCH_SIZE));
    }
    logger.info("[SeasonChange] 换季提醒已入队", {
        triggerDate: trigger.triggerDate,
        season: trigger.seasonLabel,
        candidates: candidates.length,
        scheduled,
    });
    return { scheduled, candidates: candidates.length, trigger };
}
