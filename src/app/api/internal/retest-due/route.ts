import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { authorizeInternalRequest } from "@/lib/internal-api";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { UserRole } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { startOfTodayShanghai } from "@/lib/time";
import { RETEST_INTERVAL_DAYS } from "@/lib/retest-policy";

const DAY_MS = 86_400_000;
const MAX_PAGE_SIZE = 500;

type DueUserRow = { userId: string; lastTestAt: Date };
type DueCursor = { userId: string; lastTestAt: Date };

function parseLimit(value: string | null): number | null {
    if (value === null || value === "") return null;
    const limit = Number(value);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
        throw new Error(`limit 必须是 1-${MAX_PAGE_SIZE} 的整数`);
    }
    return limit;
}

function parseLookbackDays(value: string | null): number {
    if (value === null || value === "") return 1;
    const days = Number(value);
    if (!Number.isInteger(days) || days < 1 || days > 30) {
        throw new Error("lookbackDays 必须是 1-30 的整数");
    }
    return days;
}

function encodeCursor(row: DueUserRow): string {
    return Buffer.from(JSON.stringify({
        userId: row.userId,
        lastTestAt: row.lastTestAt.toISOString(),
    })).toString("base64url");
}

function parseCursor(value: string | null): DueCursor | null {
    if (!value) return null;
    try {
        const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as {
            userId?: unknown;
            lastTestAt?: unknown;
        };
        const lastTestAt = new Date(parsed.lastTestAt as string);
        if (
            typeof parsed.userId !== "string" ||
            !parsed.userId ||
            Number.isNaN(lastTestAt.getTime())
        ) {
            throw new Error("invalid cursor");
        }
        return { userId: parsed.userId, lastTestAt };
    } catch {
        throw new Error("cursor 无效");
    }
}

export async function GET(request: NextRequest) {
    const auth = await authorizeInternalRequest(request, {
        legacy: "bearer-advisor-secret",
        requireSigned: true,
        allowedProjects: ["advisor"],
    });
    if (!auth.ok) {
        return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
    }

    const ip = getClientIP(request);
    const ipLimit = await rateLimit(`internal-retest-due-ip-${ip}`, "default", {
        maxRequests: 30,
        windowMs: 60 * 1000,
    });
    if (!ipLimit.success) {
        return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
    }

    let limit: number | null;
    let cursor: DueCursor | null;
    let lookbackDays: number;
    try {
        limit = parseLimit(request.nextUrl.searchParams.get("limit"));
        cursor = parseCursor(request.nextUrl.searchParams.get("cursor"));
        lookbackDays = parseLookbackDays(request.nextUrl.searchParams.get("lookbackDays"));
    } catch (error) {
        return NextResponse.json({
            error: error instanceof Error ? error.message : "分页参数无效",
        }, { status: 400 });
    }

    try {
        const today = startOfTodayShanghai();
        const start = new Date(today.getTime() - (RETEST_INTERVAL_DAYS + lookbackDays - 1) * DAY_MS);
        const end = new Date(today.getTime() - (RETEST_INTERVAL_DAYS - 1) * DAY_MS);
        const cursorCondition = cursor
            ? Prisma.sql`AND (
                latest."lastTestAt" < ${cursor.lastTestAt}
                OR (latest."lastTestAt" = ${cursor.lastTestAt} AND latest."userId" > ${cursor.userId})
            )`
            : Prisma.empty;
        const limitClause = limit === null ? Prisma.empty : Prisma.sql`LIMIT ${limit + 1}`;

        const dueUsers = await prisma.$queryRaw<DueUserRow[]>`
            SELECT latest."userId", latest."lastTestAt"
            FROM (
                SELECT DISTINCT ON (s."userId")
                    s."userId",
                    s."completedAt" AS "lastTestAt"
                FROM "AdvisorSession" s
                JOIN "User" u ON u."id" = s."userId"
                WHERE s."userId" IS NOT NULL
                  AND s."completedAt" IS NOT NULL
                  AND u."role" <> ${UserRole.DISABLED}
                ORDER BY s."userId", s."completedAt" DESC
            ) latest
            WHERE latest."lastTestAt" >= ${start}
              AND latest."lastTestAt" < ${end}
              AND NOT EXISTS (
                  SELECT 1 FROM "NotificationPreference" np
                  WHERE np."userId" = latest."userId"
                    AND np."topic" = ${"retest"}
                    AND np."enabled" = false
              )
              ${cursorCondition}
            ORDER BY latest."lastTestAt" DESC, latest."userId" ASC
            ${limitClause}
        `;

        const hasMore = limit !== null && dueUsers.length > limit;
        const rows = limit === null ? dueUsers : dueUsers.slice(0, limit);
        const lastRow = rows.at(-1);
        const users = rows.map((row) => ({
            userId: row.userId,
            lastTestAt: new Date(row.lastTestAt).toISOString(),
        }));

        return NextResponse.json(
            {
                users,
                page: {
                    limit,
                    lookbackDays,
                    hasMore,
                    nextCursor: hasMore && lastRow ? encodeCursor(lastRow) : null,
                },
            },
            { headers: { "Cache-Control": "no-store" } }
        );
    } catch (error) {
        logger.error("[internal/retest-due] 查询失败", { error: String(error) });
        return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
}
