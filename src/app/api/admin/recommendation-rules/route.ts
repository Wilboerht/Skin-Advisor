import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { withAdminAuth, requireRole, logAdminAction, getClientInfo } from "@/lib/admin-auth";
import { AdminRole } from "@/lib/permissions";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { SKIN_TYPE_OPTIONS } from "@/types/product";
import {
    RECOMMENDATION_CONCERN_KEYS,
    RECOMMENDATION_PERSONA_KEYS,
} from "@/lib/recommendation-constants";
import { z } from "zod";

const VALID_SKIN_TYPES = new Set<string>(SKIN_TYPE_OPTIONS.map((item) => item.value));
const VALID_CONCERNS = new Set(RECOMMENDATION_CONCERN_KEYS);
const VALID_PERSONAS = new Set(RECOMMENDATION_PERSONA_KEYS);

const conditionsSchema = z
    .object({
        skinType: z
            .array(z.string().max(50))
            .max(20)
            .refine((values) => values.every((value) => VALID_SKIN_TYPES.has(value)), {
                message: "存在无效的肤质条件",
            })
            .optional(),
        concern: z
            .array(z.string().max(50))
            .max(50)
            .refine((values) => values.every((value) => VALID_CONCERNS.has(value)), {
                message: "存在无效的诉求条件",
            })
            .optional(),
        persona: z
            .array(z.string().max(50))
            .max(20)
            .refine((values) => values.every((value) => VALID_PERSONAS.has(value)), {
                message: "存在无效的人群标签",
            })
            .optional(),
    })
    .strict()
    .refine(
        (conditions) =>
            Boolean(conditions.skinType?.length) ||
            Boolean(conditions.concern?.length) ||
            Boolean(conditions.persona?.length),
        { message: "请至少选择一个适用条件" }
    );

const RuleSchema = z.object({
    name: z.string().trim().min(1).max(200),
    priority: z.number().int().default(0),
    conditions: conditionsSchema,
    message: z.string().trim().max(2000).nullable().optional(),
    active: z.boolean().default(true),
    productIds: z.array(z.string().min(1).max(128)).max(200).default([]),
});

// GET /api/admin/recommendation-rules
export const GET = withAdminAuth(async (request: NextRequest) => {
    // Rate limit
    const ip = getClientIP(request);
    const limitResult = await rateLimit(`admin-rules-get-${ip}`, "default", { maxRequests: 60, windowMs: 60 * 1000 });
    if (!limitResult.success) {
        return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
    }

    try {
        const rules = await prisma.recommendationRule.findMany({
            orderBy: { priority: "desc" },
            include: {
                products: {
                    select: { productId: true }
                }
            }
        });

        return NextResponse.json(rules.map(r => ({
            ...r,
            productIds: r.products.map(p => p.productId)
        })));
    } catch {
        return NextResponse.json({ error: "加载推荐规则失败" }, { status: 500 });
    }
});

// POST /api/admin/recommendation-rules
export const POST = requireRole(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)(async (req: NextRequest, { admin }) => {
    // Rate limit
    const ip = getClientIP(req);
    const limitResult = await rateLimit(`admin-rule-create-${ip}`, "default", { maxRequests: 30, windowMs: 60 * 1000 });
    if (!limitResult.success) {
        return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
    }

    try {
        const body = await req.json().catch(() => null);
        const parsed = RuleSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || "规则参数不合法", details: parsed.error.flatten() },
                { status: 400 }
            );
        }

        const { productIds: rawProductIds, ...ruleData } = parsed.data;
        const productIds = [...new Set(rawProductIds)];

        // Validate all productIds exist
        if (productIds.length > 0) {
            const existingProducts = await prisma.product.count({
                where: { id: { in: productIds } }
            });
            if (existingProducts !== productIds.length) {
                return NextResponse.json(
                    { error: "部分关联产品不存在" },
                    { status: 400 }
                );
            }
        }

        const message = ruleData.message?.trim() ? ruleData.message.trim() : null;

        const rule = await prisma.recommendationRule.create({
            data: {
                name: ruleData.name,
                priority: ruleData.priority,
                conditions: ruleData.conditions,
                message,
                active: ruleData.active,
                products: {
                    create: productIds.map(pid => ({
                        productId: pid
                    }))
                }
            },
            include: {
                products: { select: { productId: true } }
            }
        });

        // Audit log
        const clientInfo = getClientInfo(req);
        await logAdminAction({
            adminId: admin.adminId,
            action: "create",
            resource: "RecommendationRule",
            resourceId: rule.id,
            details: { ruleName: rule.name, productCount: productIds.length },
            ...clientInfo,
        });

        return NextResponse.json({ ...rule, productIds });
    } catch {
        return NextResponse.json(
            { error: "创建推荐规则失败" },
            { status: 500 }
        );
    }
});
