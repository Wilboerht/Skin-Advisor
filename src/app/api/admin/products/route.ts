import { NextRequest, NextResponse } from "next/server";
import { Prisma, type Product } from "@prisma/client";
import prisma from "@/lib/prisma";
import { withAdminAuth } from "@/lib/admin-auth";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";

// GET /api/admin/products - List products with pagination
// Available to super_admin and admin
export const GET = withAdminAuth(async (request: NextRequest) => {
    try {
        const ip = getClientIP(request);
        const rc = await rateLimit(`admin-products-${ip}`, "default", {
            maxRequests: 60,
            windowMs: 60 * 1000,
        });
        if (!rc.success) {
            return NextResponse.json(
                { error: "请求过于频繁" },
                { status: 429 },
            );
        }
        const searchParams = request.nextUrl.searchParams;
        const page = Math.max(
            1,
            parseInt(searchParams.get("page") || "1") || 1,
        );
        const limit = Math.min(
            500,
            Math.max(1, parseInt(searchParams.get("limit") || "50") || 50),
        );
        const search = (searchParams.get("search") || "").slice(0, 100).trim();
        const category = (searchParams.get("category") || "").trim();
        const status = searchParams.get("status") || "all";
        const configParam = searchParams.get("config") || "all";
        const config = ["needs_config", "ai_disabled", "source_missing"].includes(configParam)
            ? configParam
            : "all";
        const sort = searchParams.get("sort") || "createdAt";
        const order = searchParams.get("order") === "asc" ? "asc" : "desc";
        const idsParam = searchParams.get("ids");
        const skip = (page - 1) * limit;

        // 按 ID 精确获取（推荐规则回显已选产品等场景）
        if (idsParam) {
            const ids = [...new Set(idsParam.split(",").map((item) => item.trim()).filter(Boolean))];
            if (ids.length > 200) {
                return NextResponse.json({ error: "Too many product ids (max 200)" }, { status: 400 });
            }
            const selected = ids.length > 0
                ? await prisma.product.findMany({ where: { id: { in: ids } } })
                : [];
            return NextResponse.json({
                products: selected,
                categories: [],
                pagination: {
                    page: 1,
                    limit: selected.length || 1,
                    total: selected.length,
                    totalPages: 1,
                },
            });
        }

        const where: Prisma.ProductWhereInput = {};
        if (search)
            where.OR = [{ name: { contains: search, mode: "insensitive" } }];
        if (category) where.category = category;
        if (status === "active") where.active = true;
        else if (status === "inactive") where.active = false;
        if (config === "ai_disabled") where.advisorAiEnabled = false;
        else if (config === "source_missing") where.sourceMissingAt = { not: null };

        const orderBy: Prisma.ProductOrderByWithRelationInput =
            sort === "name"
                ? { name: order }
                : { createdAt: order };

        const categoryRowsPromise = prisma.product.findMany({
            distinct: ["category"],
            select: { category: true },
            orderBy: { category: "asc" },
        });

        let products: Product[];
        let total: number;
        const useRawQuery = sort === "price" || config === "needs_config";

        if (useRawQuery) {
            // 复杂过滤/数值排序走 SQL：price 是字符串需数值化；待配置需检查 JSON 数组/对象是否为空
            const searchClause = search
                ? Prisma.sql`AND "name" ILIKE ${`%${search}%`}`
                : Prisma.empty;
            const categoryClause = category
                ? Prisma.sql`AND "category" = ${category}`
                : Prisma.empty;
            const statusClause =
                status === "active"
                    ? Prisma.sql`AND "active" = true`
                    : status === "inactive"
                      ? Prisma.sql`AND "active" = false`
                      : Prisma.empty;
            const configClause =
                config === "needs_config"
                    ? Prisma.sql`AND (
                        COALESCE(CASE WHEN jsonb_typeof("keyIngredients") = 'array' THEN jsonb_array_length("keyIngredients") ELSE 0 END, 0) = 0
                        OR COALESCE(CASE WHEN jsonb_typeof("benefits") = 'array' THEN jsonb_array_length("benefits") ELSE 0 END, 0) = 0
                        OR COALESCE(CASE WHEN jsonb_typeof("suitableSkinTypes") = 'array' THEN jsonb_array_length("suitableSkinTypes") ELSE 0 END, 0) = 0
                        OR "recommendReasons" IS NULL
                        OR jsonb_typeof("recommendReasons") <> 'object'
                        OR "recommendReasons" = '{}'::jsonb
                      )`
                    : config === "ai_disabled"
                      ? Prisma.sql`AND "advisorAiEnabled" = false`
                      : config === "source_missing"
                        ? Prisma.sql`AND "sourceMissingAt" IS NOT NULL`
                        : Prisma.empty;
            const direction = order === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
            const orderClause =
                sort === "price"
                    ? Prisma.sql`COALESCE((substring(regexp_replace("price", ',', '', 'g') from '[0-9]+([.][0-9]+)?'))::numeric, 0) ${direction} NULLS LAST, "createdAt" ${direction}`
                    : sort === "name"
                      ? Prisma.sql`"name" ${direction} NULLS LAST, "createdAt" DESC`
                      : Prisma.sql`"createdAt" ${direction}`;

            const [rawProducts, countRows, categoryRows] = await Promise.all([
                prisma.$queryRaw<Product[]>`
                    SELECT * FROM "Product"
                    WHERE true ${searchClause} ${categoryClause} ${statusClause} ${configClause}
                    ORDER BY ${orderClause}
                    LIMIT ${limit} OFFSET ${skip}
                `,
                prisma.$queryRaw<Array<{ count: number }>>`
                    SELECT COUNT(*)::int AS count FROM "Product"
                    WHERE true ${searchClause} ${categoryClause} ${statusClause} ${configClause}
                `,
                categoryRowsPromise,
            ]);
            products = rawProducts;
            total = Number(countRows[0]?.count ?? 0);
            return NextResponse.json({
                products,
                categories: categoryRows.map((row) => row.category),
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages: Math.ceil(total / limit),
                },
            });
        }

        const [count, categoryRows] = await Promise.all([
            prisma.product.count({ where }),
            categoryRowsPromise,
        ]);
        total = count;
        products = await prisma.product.findMany({
            where,
            orderBy,
            skip,
            take: limit,
        });

        return NextResponse.json({
            products,
            categories: categoryRows.map((row) => row.category),
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        });
    } catch (error) {
        logger.error("Failed to fetch products:", error);
        return NextResponse.json(
            { error: "Failed to fetch products" },
            { status: 500 },
        );
    }
});

// POST /api/admin/products - 产品创建已收敛到主站同步
export async function POST() {
    return NextResponse.json(
        { error: "产品由主站同步创建" },
        { status: 405 },
    );
}
