import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { requireRole } from "@/lib/admin-auth";
import { AdminRole, canViewFullPII } from "@/lib/permissions";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";

function maskPhone(phone: string | null): string | null {
    if (!phone) return null;
    if (phone.length < 7) return "***";
    return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

function maskEmail(email: string | null): string | null {
    if (!email) return null;
    const [local, domain] = email.split("@");
    if (!domain) return "***";
    return `${local.charAt(0)}***@${domain}`;
}

// GET /api/admin/product-feedback - 查看用户产品反馈（管理端只读）
export const GET = requireRole(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)(async (
    request: NextRequest,
    { admin }
) => {
    const ip = getClientIP(request);
    const limitResult = await rateLimit(`admin-product-feedback-${ip}`, "default", {
        maxRequests: 60,
        windowMs: 60 * 1000,
    });
    if (!limitResult.success) {
        return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
    }

    try {
        const { searchParams } = new URL(request.url);
        const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
        const q = (searchParams.get("q") || searchParams.get("productId") || "")
            .trim()
            .slice(0, 100);
        const ratingRaw = searchParams.get("rating");
        const rating = ratingRaw && /^[1-5]$/.test(ratingRaw) ? Number(ratingRaw) : null;
        const skip = (page - 1) * limit;

        const where: Prisma.ProductFeedbackWhereInput = {};
        if (rating) where.rating = rating;
        if (q) {
            where.OR = [
                { productId: q },
                { product: { name: { contains: q, mode: "insensitive" } } },
            ];
        }

        const [rows, total, aggregate] = await Promise.all([
            prisma.productFeedback.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip,
                take: limit,
                select: {
                    id: true,
                    rating: true,
                    skinFeel: true,
                    effect: true,
                    repurchase: true,
                    note: true,
                    createdAt: true,
                    sessionId: true,
                    product: { select: { id: true, name: true, category: true } },
                    user: { select: { id: true, name: true, email: true, phoneNumber: true } },
                },
            }),
            prisma.productFeedback.count({ where }),
            prisma.productFeedback.aggregate({
                where,
                _avg: { rating: true },
                _count: { rating: true },
            }),
        ]);

        const showFullPII = canViewFullPII(admin.role);
        const items = rows.map((row) => ({
            id: row.id,
            rating: row.rating,
            skinFeel: row.skinFeel,
            effect: row.effect,
            repurchase: row.repurchase,
            note: showFullPII ? row.note : null,
            noteRestricted: !showFullPII && Boolean(row.note),
            createdAt: row.createdAt.toISOString(),
            sessionId: row.sessionId,
            product: row.product,
            user: {
                id: row.user.id,
                name: row.user.name,
                email: maskEmail(row.user.email),
                phoneNumber: maskPhone(row.user.phoneNumber),
            },
        }));

        return NextResponse.json({
            success: true,
            data: {
                items,
                summary: {
                    total,
                    averageRating:
                        typeof aggregate._avg.rating === "number"
                            ? Math.round(aggregate._avg.rating * 10) / 10
                            : null,
                },
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages: Math.ceil(total / limit),
                },
                noteRestricted: !showFullPII,
            },
        });
    } catch (error) {
        logger.error("[admin/product-feedback] failed", { error: String(error) });
        return NextResponse.json({ error: "加载商品反馈失败" }, { status: 500 });
    }
});
