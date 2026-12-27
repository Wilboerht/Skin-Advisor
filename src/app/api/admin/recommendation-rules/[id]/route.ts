import { NextRequest, NextResponse } from "next/server";
import { apiError, apiSuccess } from "@/lib/api-response";
import { ErrorCode } from "@/lib/error-codes";
import prisma from "@/lib/prisma";
import { requireRole, logAdminAction, getClientInfo } from "@/lib/admin-auth";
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

const RuleUpdateSchema = z.object({
    name: z.string().trim().min(1).max(200).optional(),
    priority: z.number().int().optional(),
    conditions: conditionsSchema.optional(),
    message: z.string().trim().max(2000).nullable().optional(),
    active: z.boolean().optional(),
    productIds: z.array(z.string().min(1).max(128)).max(200).optional(),
});

// PUT /api/admin/recommendation-rules/[id]
export const PUT = requireRole(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)(async (req: NextRequest, { admin, params }) => {
    // Rate limit
    const ip = getClientIP(req);
    const limitResult = await rateLimit(`admin-rule-update-${ip}`, "default", { maxRequests: 30, windowMs: 60 * 1000 });
    if (!limitResult.success) {
        return apiError(ErrorCode.RATE_LIMITED, "请求过于频繁，请稍后再试", 429);
    }

    try {
        const { id } = await params;
        const body = await req.json().catch(() => null);
        const parsed = RuleUpdateSchema.safeParse(body);
        if (!parsed.success) {
            return apiError(
                ErrorCode.VALIDATION_ERROR,
                parsed.error.issues[0]?.message || "规则参数不合法",
                400,
                parsed.error.flatten()
            );
        }

        const { productIds: rawProductIds, ...ruleData } = parsed.data;
        const productIds = rawProductIds ? [...new Set(rawProductIds)] : undefined;

        const oldRule = await prisma.recommendationRule.findUnique({
            where: { id },
            include: { products: { select: { productId: true } } }
        });
        if (!oldRule) {
            return apiError(ErrorCode.NOT_FOUND, "规则不存在", 404);
        }

        // Validate all productIds exist before transaction
        if (productIds !== undefined && productIds.length > 0) {
            const existingProducts = await prisma.product.count({
                where: { id: { in: productIds } }
            });
            if (existingProducts !== productIds.length) {
                return apiError(ErrorCode.VALIDATION_ERROR, "部分关联产品不存在", 400);
            }
        }

        const clientInfo = getClientInfo(req);

        await prisma.$transaction(async (tx) => {
            await tx.recommendationRule.update({
                where: { id },
                data: {
                    ...(ruleData.name !== undefined && { name: ruleData.name }),
                    ...(ruleData.priority !== undefined && { priority: ruleData.priority }),
                    ...(ruleData.conditions !== undefined && { conditions: ruleData.conditions }),
                    ...(ruleData.message !== undefined && {
                        message: ruleData.message ? ruleData.message.trim() || null : null,
                    }),
                    ...(ruleData.active !== undefined && { active: ruleData.active }),
                }
            });

            if (productIds !== undefined) {
                await tx.recommendationRuleProduct.deleteMany({
                    where: { ruleId: id }
                });
                if (productIds.length > 0) {
                    await tx.recommendationRuleProduct.createMany({
                        data: productIds.map(pid => ({
                            ruleId: id,
                            productId: pid
                        }))
                    });
                }
            }

            // Audit log inside transaction
            await tx.adminAuditLog.create({
                data: {
                    adminId: admin.adminId,
                    action: "update",
                    resource: "RecommendationRule",
                    resourceId: id,
                    details: {
                        ruleName: oldRule.name,
                        oldProductCount: oldRule.products.length,
                        newProductCount: productIds?.length ?? oldRule.products.length,
                        changes: Object.keys(ruleData),
                    },
                    ip: clientInfo.ip,
                    userAgent: clientInfo.userAgent,
                }
            });
        });

        const updated = await prisma.recommendationRule.findUnique({
            where: { id },
            include: { products: { select: { productId: true } } }
        });

        return NextResponse.json({
            ...updated,
            productIds: updated?.products.map(p => p.productId) || []
        });
    } catch {
        return apiError(ErrorCode.INTERNAL_ERROR, "更新推荐规则失败", 500);
    }
});

// DELETE /api/admin/recommendation-rules/[id]
// 破坏性操作仅 super_admin（与产品删除保持一致）
export const DELETE = requireRole(AdminRole.SUPER_ADMIN)(async (req: NextRequest, { admin, params }) => {
    // Rate limit
    const ip = getClientIP(req);
    const limitResult = await rateLimit(`admin-rule-delete-${ip}`, "default", { maxRequests: 30, windowMs: 60 * 1000 });
    if (!limitResult.success) {
        return apiError(ErrorCode.RATE_LIMITED, "请求过于频繁，请稍后再试", 429);
    }

    try {
        const { id } = await params;

        const rule = await prisma.recommendationRule.findUnique({
            where: { id },
            select: { name: true }
        });
        if (!rule) {
            return apiError(ErrorCode.NOT_FOUND, "规则不存在", 404);
        }

        await prisma.recommendationRule.delete({ where: { id } });

        // Audit log
        const clientInfo = getClientInfo(req);
        await logAdminAction({
            adminId: admin.adminId,
            action: "delete",
            resource: "RecommendationRule",
            resourceId: id,
            details: { ruleName: rule.name },
            ...clientInfo,
        });

        return apiSuccess();
    } catch {
        return apiError(ErrorCode.INTERNAL_ERROR, "删除推荐规则失败", 500);
    }
});
