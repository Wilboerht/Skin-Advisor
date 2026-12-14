import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
    normalizeAdvisorAnalyticsDays,
    resolveAdvisorAnalyticsWindow,
} from "@/lib/admin-analytics-window";

export type AdminReportSource = "ai" | "fallback" | null;

export interface AdminReportListFilters {
    q?: string;
    days?: number | null;
    source?: AdminReportSource;
    page?: number;
    limit?: number;
}

export interface AdminReportListItem {
    sessionId: string;
    userId: string;
    user: {
        id: string;
        nickname: string | null;
        phoneMasked: string | null;
    };
    createdAt: string;
    completedAt: string;
    overallScore: number | null;
    skinTypeLabel: string | null;
    reportVersion: number | null;
    dataSource: string | null;
    narrativeSource: AdminReportSource;
    fallbackReason: string | null;
    expired: boolean;
}

export interface AdminReportListResult {
    reports: AdminReportListItem[];
    pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
    };
    days: number | null;
}

/** 列表只返回展示掩码，完整手机号仅由主站用户详情接口提供。 */
function maskPhone(phone: string | null): string | null {
    if (!phone) return null;
    if (phone.length <= 7) return phone;
    return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

export async function listAdminReports(
    filters: AdminReportListFilters = {},
): Promise<AdminReportListResult> {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(50, Math.max(1, filters.limit ?? 20));
    const skip = (page - 1) * limit;
    const q = filters.q?.trim().slice(0, 64) ?? "";
    const source = filters.source === "ai" || filters.source === "fallback"
        ? filters.source
        : null;
    const days = filters.days == null ? null : normalizeAdvisorAnalyticsDays(filters.days);

    const where: Prisma.AdvisorSessionWhereInput = {
        completedAt: { not: null },
        archivedAt: null,
        userId: { not: null },
        analysisResult: { not: Prisma.DbNull },
    };

    if (days != null) {
        const window = resolveAdvisorAnalyticsWindow(days);
        where.completedAt = { gte: window.from, lt: window.to };
    }

    if (source) {
        where.reportQualityLog = { is: { narrativeSource: source } };
    }

    if (q) {
        where.OR = [
            { sessionId: { contains: q, mode: "insensitive" } },
            { userId: q },
            {
                user: {
                    is: {
                        OR: [
                            { name: { contains: q, mode: "insensitive" } },
                            { phoneNumber: { contains: q } },
                        ],
                    },
                },
            },
        ];
    }

    const [rows, total] = await Promise.all([
        prisma.advisorSession.findMany({
            where,
            orderBy: { completedAt: "desc" },
            skip,
            take: limit,
            select: {
                sessionId: true,
                userId: true,
                createdAt: true,
                completedAt: true,
                expiresAt: true,
                user: { select: { id: true, name: true, phoneNumber: true } },
                skinAssessment: {
                    select: {
                        overallScore: true,
                        skinTypeLabel: true,
                        reportVersion: true,
                        dataSource: true,
                    },
                },
                reportQualityLog: {
                    select: { narrativeSource: true, fallbackReason: true },
                },
            },
        }),
        prisma.advisorSession.count({ where }),
    ]);

    const now = Date.now();

    return {
        reports: rows.map((row) => {
            const source = row.reportQualityLog?.narrativeSource === "fallback"
                ? "fallback"
                : row.reportQualityLog?.narrativeSource === "ai"
                    ? "ai"
                    : null;
            const userId = row.userId ?? row.user?.id ?? "";
            return {
                sessionId: row.sessionId,
                userId,
                user: {
                    id: userId,
                    nickname: row.user?.name ?? null,
                    phoneMasked: maskPhone(row.user?.phoneNumber ?? null),
                },
                createdAt: row.createdAt.toISOString(),
                completedAt: (row.completedAt ?? row.createdAt).toISOString(),
                overallScore: row.skinAssessment?.overallScore ?? null,
                skinTypeLabel: row.skinAssessment?.skinTypeLabel ?? null,
                reportVersion: row.skinAssessment?.reportVersion ?? null,
                dataSource: row.skinAssessment?.dataSource ?? null,
                narrativeSource: source,
                fallbackReason: row.reportQualityLog?.fallbackReason ?? null,
                expired: Boolean(row.expiresAt && row.expiresAt.getTime() < now),
            };
        }),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
        days,
    };
}
