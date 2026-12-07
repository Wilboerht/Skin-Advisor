import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { normalizeProductPurchaseLinks } from "@/lib/product-links";
import { logger } from "@/lib/logger";

// GET /api/products - 公开产品列表（无需登录）
export async function GET(request: NextRequest) {
    try {
        const ip = getClientIP(request);
        const ipLimit = await rateLimit(`products-ip-${ip}`, "default", { maxRequests: 60, windowMs: 60 * 1000 });
        if (!ipLimit.success) {
            return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
        }
        const { searchParams } = new URL(request.url);
        const ids = searchParams.get('ids'); // 逗号分隔的 ID 列表

        const whereClause: Prisma.ProductWhereInput = { active: true };

        // 如果传入了 ids 参数，只返回指定的产品
        if (ids) {
            const idList = ids.split(',').filter(Boolean);
            // 防止构造超长 IN 列表造成数据库压力/放大响应
            if (idList.length > 100) {
                return NextResponse.json(
                    { error: "Too many product ids (max 100)" },
                    { status: 400 },
                );
            }
            if (idList.length > 0) {
                whereClause.id = { in: idList };
            }
        }

        const products = await prisma.product.findMany({
            where: whereClause,
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                name: true,
                category: true,
                image: true,
                images: true,
                price: true,
                description: true,
                ingredients: true,
                keyIngredients: true,
                suitableSkinTypes: true,
                benefits: true,
                howToUse: true,
                origin: true,
                capacity: true,
                affiliateLinks: true,
                purchaseLinks: true,
            }
        });

        return NextResponse.json(
            products.map((product) => ({
                ...product,
                purchaseLinks: normalizeProductPurchaseLinks(
                    product.purchaseLinks,
                    product.affiliateLinks
                ),
            }))
        );
    } catch (error) {
        logger.error("Failed to fetch products:", error);
        return NextResponse.json({ error: "Failed to fetch products" }, { status: 500 });
    }
}
