/**
 * AI 预算/用量熔断与成本审计
 *
 * 功能：
 * 1. 按 provider/model 估算每次 AI 调用的费用
 * 2. 将 token 用量持久化到数据库（AIUsageLog）
 * 3. 提供全局日/月 token 与费用预算检查，达到阈值时熔断
 * 4. 提供单用户/单会话用量统计，用于异常告警
 */

import prisma from "./prisma";
import { aiLogger } from "./logger";
import type { AIProvider } from "./ai";
import { AI_DAILY_TOKEN_BUDGET, AI_DAILY_COST_BUDGET_CNY, AI_MONTHLY_TOKEN_BUDGET, AI_MONTHLY_COST_BUDGET_CNY, USER_DAILY_AI_CALL_LIMIT } from "@/config/ai";

export type AIRequestType = "text" | "vision" | "advisor_chat";

export interface AIUsageRecord {
    provider: AIProvider | string;
    model: string;
    requestType: AIRequestType;
    sessionId?: string | null;
    userId?: string | null;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    durationMs?: number;
    success?: boolean;
    errorCode?: string | null;
}

export interface AIBudgetStatus {
    allowed: boolean;
    reason?: string;
    /** true = 单用户日限触发（用户侧问题，应 429 并展示原因）；缺省/false = 全局预算（平台侧，503） */
    userLimited?: boolean;
    dailyTokens: number;
    dailyCost: number;
    monthlyTokens: number;
    monthlyCost: number;
}

// ============================================================================
// 价格表（单位：人民币 / 1K tokens）
// 注意：价格为近似值，仅供参考与预算熔断；实际账单以云服务商为准。
// 未命中的模型按最贵一档估算，防止模型被切到高价模型后预算失效。
// ============================================================================

interface ModelPricing {
    input: number;   // 每 1K input tokens 人民币
    output: number;  // 每 1K output tokens 人民币
}

const DEFAULT_PRICING: ModelPricing = { input: 0.1, output: 0.3 };

// 代码内保留一份兜底价格表；生产可通过 AI_PRICING_JSON 覆盖/追加，
// 运营调整价格或新增模型时无需发版。
const PRICING_TABLE: Record<string, Partial<Record<string, ModelPricing>>> = {
    qwen: {
        "qwen-turbo": { input: 0.0005, output: 0.002 },
        "qwen-plus": { input: 0.004, output: 0.012 },
        "qwen-max": { input: 0.04, output: 0.12 },
        "qwen-vl-max": { input: 0.02, output: 0.02 },
        "qwen-vl-plus": { input: 0.008, output: 0.008 },
        "qwen3-vl-plus": { input: 0.008, output: 0.008 },
    },
    deepseek: {
        // 2026年7月起峰谷定价：高峰 9-12 和 14-18 (北京时间) 价格为 2 倍
        // deepseek-flash（V4.1-Flash，2026-09 现役主力）：谷时 $0.15/1M 输入、$0.60/1M 输出
        "deepseek-flash": { input: 0.0011, output: 0.0043 },
        // deepseek-v4-pro：约为 flash 的 4 倍（近似值）
        "deepseek-v4-pro": { input: 0.0044, output: 0.0145 },
        "deepseek-chat": { input: 0.001, output: 0.002 },
        "deepseek-reasoner": { input: 0.004, output: 0.016 },
        "deepseek-vl": { input: 0.005, output: 0.005 },
    },
};

let pricingTableCache: Record<string, Partial<Record<string, ModelPricing>>> | null = null;

/**
 * 合并 AI_PRICING_JSON（可选）：
 * {"qwen":{"qwen-plus":{"input":0.004,"output":0.012}}}
 */
function getPricingTable(): Record<string, Partial<Record<string, ModelPricing>>> {
    if (pricingTableCache) return pricingTableCache;
    const merged: Record<string, Partial<Record<string, ModelPricing>>> = {};
    for (const [provider, models] of Object.entries(PRICING_TABLE)) {
        merged[provider] = { ...models };
    }
    const raw = process.env.AI_PRICING_JSON;
    if (raw) {
        try {
            const parsed = JSON.parse(raw) as Record<string, Record<string, Partial<ModelPricing>>>;
            for (const [provider, models] of Object.entries(parsed)) {
                const target = (merged[provider] ||= {});
                for (const [model, pricing] of Object.entries(models)) {
                    // 只接受完整的 input/output 数值，避免部分覆盖产生 NaN 费用
                    if (
                        typeof pricing?.input === "number" &&
                        Number.isFinite(pricing.input) &&
                        typeof pricing?.output === "number" &&
                        Number.isFinite(pricing.output)
                    ) {
                        target[model] = { input: pricing.input, output: pricing.output };
                    } else {
                        aiLogger.warn("[AIBudget] AI_PRICING_JSON 忽略非法条目", { provider, model });
                    }
                }
            }
        } catch {
            aiLogger.warn("[AIBudget] AI_PRICING_JSON 解析失败，使用内置价格表");
        }
    }
    pricingTableCache = merged;
    return merged;
}

/**
 * 判断当前北京时间是否在 DeepSeek 高峰定价时段
 * 高峰: 每日 9:00-12:00 和 14:00-18:00 (北京时间)
 */
function isDeepSeekPeakHours(): boolean {
    const now = new Date();
    // UTC → 北京时间 (UTC+8)
    const beijingHour = now.getUTCHours() + 8;
    const hour = beijingHour >= 24 ? beijingHour - 24 : beijingHour;
    return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18);
}

/**
 * 估算单次调用的费用（人民币）
 * DeepSeek 峰谷定价：高峰时段 ×2
 */
export function estimateAICost(
    provider: string,
    model: string,
    promptTokens: number,
    completionTokens: number
): number {
    const normalizedProvider = provider.toLowerCase();
    const normalizedModel = model.toLowerCase();
    const providerTable = getPricingTable()[normalizedProvider] || {};
    const pricing = providerTable[normalizedModel] || DEFAULT_PRICING;

    const inputCost = (promptTokens / 1000) * pricing.input;
    const outputCost = (completionTokens / 1000) * pricing.output;

    // DeepSeek 峰谷定价：高峰时段 ×2
    let multiplier = 1;
    if (normalizedProvider === "deepseek" && isDeepSeekPeakHours()) {
        multiplier = 2;
    }

    return Math.round((inputCost + outputCost) * multiplier * 1_000_000) / 1_000_000;
}

function getBudgetConfig() {
    return {
        dailyTokenBudget: AI_DAILY_TOKEN_BUDGET || undefined,
        dailyCostBudget: AI_DAILY_COST_BUDGET_CNY || undefined,
        monthlyTokenBudget: AI_MONTHLY_TOKEN_BUDGET || undefined,
        monthlyCostBudget: AI_MONTHLY_COST_BUDGET_CNY || undefined,
    };
}

// ============================================================================
// 用量统计
// ============================================================================

function getDayBounds(date = new Date()) {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { start, end };
}

function getMonthBounds(date = new Date()) {
    const start = new Date(date.getFullYear(), date.getMonth(), 1);
    const end = new Date(date.getFullYear(), date.getMonth() + 1, 1);
    return { start, end };
}

interface UsageStats {
    dailyTokens: number;
    dailyCost: number;
    monthlyTokens: number;
    monthlyCost: number;
}

const USAGE_STATS_TTL_MS = 3_000;
const usageStatsCache = new Map<string, { value: UsageStats; expiresAt: number }>();
const usageStatsInflight = new Map<string, Promise<UsageStats>>();

async function loadUsageStats(requestType?: AIRequestType): Promise<UsageStats> {
    const day = getDayBounds();
    const month = getMonthBounds();

    const whereBase: { requestType?: string; createdAt: { gte: Date; lt: Date } } = {
        createdAt: { gte: day.start, lt: day.end },
    };
    if (requestType) whereBase.requestType = requestType;

    const [dailyAgg, monthlyAgg] = await Promise.all([
        prisma.aIUsageLog.aggregate({
            where: whereBase,
            _sum: { totalTokens: true, estimatedCost: true },
        }),
        prisma.aIUsageLog.aggregate({
            where: {
                ...(requestType ? { requestType } : {}),
                createdAt: { gte: month.start, lt: month.end },
            },
            _sum: { totalTokens: true, estimatedCost: true },
        }),
    ]);

    return {
        dailyTokens: dailyAgg._sum.totalTokens || 0,
        dailyCost: dailyAgg._sum.estimatedCost || 0,
        monthlyTokens: monthlyAgg._sum.totalTokens || 0,
        monthlyCost: monthlyAgg._sum.estimatedCost || 0,
    };
}

/**
 * 预算统计短 TTL 缓存（3s）+ 并发防击穿：
 * 高频 AI 调用时避免每次都打两条聚合查询；3s 内的少量滞后由 pending 预留兜底。
 */
async function getUsageStats(requestType?: AIRequestType): Promise<UsageStats> {
    const key = requestType ?? "all";
    const cached = usageStatsCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const inflight = usageStatsInflight.get(key);
    if (inflight) return inflight;

    const task = loadUsageStats(requestType)
        .then((value) => {
            usageStatsCache.set(key, { value, expiresAt: Date.now() + USAGE_STATS_TTL_MS });
            return value;
        })
        .finally(() => {
            usageStatsInflight.delete(key);
        });
    usageStatsInflight.set(key, task);
    return task;
}

/** 进程内串行化预算检查与预留，关闭 check-then-act 并发窗口 */
let budgetCheckMutex: Promise<void> = Promise.resolve();

async function withBudgetCheckLock<T>(fn: () => Promise<T>): Promise<T> {
    const previous = budgetCheckMutex;
    let release!: () => void;
    budgetCheckMutex = new Promise<void>((resolve) => {
        release = resolve;
    });
    await previous;
    try {
        return await fn();
    } finally {
        release();
    }
}

// ============================================================================
// 预算检查
// ============================================================================

/**
 * 在途调用预留（防止 TOCTOU 竞态：并发请求同时通过预算检查）
 * 在 checkAIBudget 时加预留，在 recordAIUsage 时释放。
 * 注意：进程内有效，多实例部署时精确度有限但不会造成超支漏网。
 */
const pendingReservations = new Map<string, number>(); // requestType -> 预留费用

function addPendingReservation(requestType: string, estimatedCost: number): void {
    const current = pendingReservations.get(requestType) || 0;
    pendingReservations.set(requestType, current + estimatedCost);
}

export function releasePendingReservation(requestType: string, estimatedCost: number): void {
    const current = pendingReservations.get(requestType) || 0;
    const next = Math.max(0, current - estimatedCost);
    if (next <= 0) {
        pendingReservations.delete(requestType);
    } else {
        pendingReservations.set(requestType, next);
    }
}

/** 全类型在途预占合计：日/月预算是全局口径，不能只算 text 或 vision 单一类型 */
function getTotalPendingReservationCost(): number {
    let total = 0;
    for (const cost of pendingReservations.values()) total += cost;
    return total;
}

/**
 * 轻量预算检查（仅检查内存中的在途预留，不查询 DB）
 * 用于 Key 重试循环中快速判断是否接近预算上限，避免重试风暴超支。
 * @returns true 表示安全继续，false 表示应中止重试
 */
export function isBudgetSafeForRetry(requestType: string): boolean {
    // 保留参数签名供调用方按类型传入；预算判断已改为全类型合计
    void requestType;
    const budget = getBudgetConfig();
    // 在途预占按全类型合计判断（文本+视觉共享同一份日预算）
    const pendingCost = getTotalPendingReservationCost();
    // 在途预占接近日预算的 40% 时拒绝下一次重试（8 并发安全余量按全类型合计）
    if (budget.dailyCostBudget && pendingCost >= budget.dailyCostBudget * 0.4) {
        return false;
    }
    return true;
}

/**
 * 检查全局 AI 预算是否已超限
 * 在发起 AI 调用前调用，若超限则拒绝请求。
 * 同时考虑已在途（pending）的调用预留，防止并发绕过。
 * @param requestType - AI 请求类型 (text/vision)
 * @param estimatedCost - 当前调用的预估成本（默认: text=¥0.05, vision=¥0.15），
 *                        用于在途预留防止并发请求同时通过预算检查
 * @param userId - 可选：登录用户ID，用于单用户每日硬限流（默认 30 次/天）
 */
export async function checkAIBudget(
    requestType?: AIRequestType,
    estimatedCost?: number,
    userId?: string | null,
    options: { userDailyLimit?: number; userUsageRequestType?: AIRequestType; skipAdminOverride?: boolean; skipUserLimit?: boolean } = {}
): Promise<AIBudgetStatus> {
    // 本地开发环境不限制 AI 预算
    if (process.env.NODE_ENV !== "production") {
        return { allowed: true, dailyTokens: 0, dailyCost: 0, monthlyTokens: 0, monthlyCost: 0 };
    }

    return withBudgetCheckLock(async () => {
        const budget = getBudgetConfig();
        // 预算阈值是全局口径：文本 + 视觉一起统计，避免两者各自花满一份预算。
        const stats = await getUsageStats();
        const pendingCost = getTotalPendingReservationCost();

        // 实际用量 = 已入库用量 + 在途预留
        const effectiveDailyCost = stats.dailyCost + pendingCost;
        const effectiveMonthlyCost = stats.monthlyCost + pendingCost;

        // 单用户每日 AI 调用硬上限（防止单用户无限刷额度）
        if (userId && !options.skipUserLimit) {
            const userLimitCheck = await checkUserAILimit(userId, {
                limit: options.userDailyLimit,
                requestType: options.userUsageRequestType,
                skipAdminOverride: options.skipAdminOverride,
            });
            if (!userLimitCheck.allowed) {
                return {
                    allowed: false,
                    reason: userLimitCheck.reason,
                    userLimited: true,
                    ...stats,
                };
            }
        }

        if (budget.dailyTokenBudget && stats.dailyTokens >= budget.dailyTokenBudget) {
            return { allowed: false, reason: "服务当前繁忙，请稍后再试。", ...stats };
        }
        if (budget.dailyCostBudget && effectiveDailyCost >= budget.dailyCostBudget) {
            return { allowed: false, reason: "服务当前繁忙，请稍后再试。", ...stats };
        }
        if (budget.monthlyTokenBudget && stats.monthlyTokens >= budget.monthlyTokenBudget) {
            return { allowed: false, reason: "服务当前繁忙，请稍后再试。", ...stats };
        }
        if (budget.monthlyCostBudget && effectiveMonthlyCost >= budget.monthlyCostBudget) {
            return { allowed: false, reason: "服务当前繁忙，请稍后再试。", ...stats };
        }

        // 预留预估成本作为在途开销，防止并发请求同时通过预算检查
        // 默认: text=¥0.10, vision=¥0.30（基于 qwen-plus/qwen-vl-max 单次调用上限估算）
        const effectiveEstimatedCost = estimatedCost ?? (requestType === "vision" ? 0.30 : 0.10);

        // 二次校验：当前调用成本 + 在途预留（锁内执行，并发窗口已关闭）
        if (budget.dailyCostBudget && effectiveDailyCost + effectiveEstimatedCost > budget.dailyCostBudget * 1.05) {
            return { allowed: false, reason: "服务当前繁忙，请稍后再试。", ...stats };
        }

        if (requestType) {
            addPendingReservation(requestType, effectiveEstimatedCost);
        }

        return { allowed: true, ...stats };
    });
}

// ============================================================================
// 单用户每日 AI 调用硬上限
// ============================================================================

async function checkUserAILimit(
    userId: string,
    options: { limit?: number; requestType?: AIRequestType; skipAdminOverride?: boolean } = {}
): Promise<{ allowed: boolean; reason?: string }> {
    // 管理员显式自定义测肤次数（dailyTestLimitCustomized=true）的用户视为受信，
    // 豁免防刷硬限——与 usage-limit.ts getMemberQuota 的管理员覆盖口径一致
    if (!options.skipAdminOverride) {
        const dbUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { dailyTestLimit: true, dailyTestLimitCustomized: true },
        });
        const customized =
            dbUser?.dailyTestLimitCustomized === true ||
            (dbUser?.dailyTestLimitCustomized === undefined &&
                typeof dbUser?.dailyTestLimit === "number" &&
                dbUser.dailyTestLimit !== 10);
        if (dbUser && customized) {
            return { allowed: true };
        }
    }

    const day = getDayBounds();
    const userCallCount = await prisma.aIUsageLog.count({
        where: {
            userId,
            ...(options.requestType ? { requestType: options.requestType } : {}),
            createdAt: { gte: day.start, lt: day.end },
            success: true, // 仅统计成功的调用
        },
    });
    if (userCallCount >= (options.limit ?? USER_DAILY_AI_CALL_LIMIT)) {
        return {
            allowed: false,
            reason: options.requestType === "advisor_chat"
                ? "今日顾问咨询次数已达上限，明天自动恢复。如需继续请联系客服。"
                : "今日分析次数已达上限，明天自动恢复。如需继续请联系客服。",
        };
    }
    return { allowed: true };
}

// ============================================================================
// 用量记录
// ============================================================================

/**
 * 持久化一次 AI 调用用量
 * 应在 AI 调用返回后（无论成功/失败）调用。
 */
export async function recordAIUsage(record: AIUsageRecord): Promise<void> {
    const estimatedCost = estimateAICost(
        record.provider,
        record.model,
        record.promptTokens,
        record.completionTokens
    );

    try {

        await prisma.aIUsageLog.create({
            data: {
                provider: record.provider,
                model: record.model,
                requestType: record.requestType,
                sessionId: record.sessionId || null,
                userId: record.userId || null,
                promptTokens: record.promptTokens,
                completionTokens: record.completionTokens,
                totalTokens: record.totalTokens,
                estimatedCost,
                durationMs: record.durationMs || 0,
                success: record.success ?? true,
                errorCode: record.errorCode || null,
            },
        });

        aiLogger.info(`[TokenUsage] ${record.requestType} recorded`, {
            provider: record.provider,
            model: record.model,
            promptTokens: record.promptTokens,
            completionTokens: record.completionTokens,
            totalTokens: record.totalTokens,
            estimatedCost,
        });
    } catch (e) {
        // 用量记录失败不应阻塞主流程，但需告警
        aiLogger.error("[TokenUsage] Failed to persist AI usage log", {
            error: e instanceof Error ? e.message : String(e),
            provider: record.provider,
            model: record.model,
        });
    }
    // 注意：预留释放由调用方（generateText / analyzeFace）在自己的 finally 中负责，
    // 此处不释放，避免与调用方的安全释放产生双重释放。
}

// ============================================================================
// 单用户/单会话异常用量检测（供告警使用）
// ============================================================================
// 预算健康状态（供管理端 AI 成本页使用）
// ============================================================================

export interface AIBudgetHealth {
    budget: {
        dailyTokens: number;
        dailyCost: number;
        monthlyTokens: number;
        monthlyCost: number;
    };
    usage: {
        dailyTokens: number;
        dailyCost: number;
        monthlyTokens: number;
        monthlyCost: number;
    };
    /** 日预算使用百分比 (用 cost 维度) */
    dailyUsagePercent: number;
    /** 月预算使用百分比 (用 cost 维度) */
    monthlyUsagePercent: number;
    dailyTokenUsagePercent: number;
    monthlyTokenUsagePercent: number;
    /** 预算是否已耗尽 */
    exhausted: boolean;
    exhaustedReason: string | null;
}

export async function getAIBudgetHealth(): Promise<AIBudgetHealth> {
    const budgetConfig = getBudgetConfig();
    const stats = await getUsageStats();

    const dailyUsagePercent = budgetConfig.dailyCostBudget
        ? Math.round((stats.dailyCost / budgetConfig.dailyCostBudget) * 10000) / 100
        : 0;
    const monthlyUsagePercent = budgetConfig.monthlyCostBudget
        ? Math.round((stats.monthlyCost / budgetConfig.monthlyCostBudget) * 10000) / 100
        : 0;
    const dailyTokenUsagePercent = budgetConfig.dailyTokenBudget
        ? Math.round((stats.dailyTokens / budgetConfig.dailyTokenBudget) * 10000) / 100
        : 0;
    const monthlyTokenUsagePercent = budgetConfig.monthlyTokenBudget
        ? Math.round((stats.monthlyTokens / budgetConfig.monthlyTokenBudget) * 10000) / 100
        : 0;

    const exhausted =
        (budgetConfig.dailyTokenBudget ? stats.dailyTokens >= budgetConfig.dailyTokenBudget : false) ||
        (budgetConfig.dailyCostBudget ? stats.dailyCost >= budgetConfig.dailyCostBudget : false) ||
        (budgetConfig.monthlyTokenBudget ? stats.monthlyTokens >= budgetConfig.monthlyTokenBudget : false) ||
        (budgetConfig.monthlyCostBudget ? stats.monthlyCost >= budgetConfig.monthlyCostBudget : false);

    let exhaustedReason: string | null = null;
    if (budgetConfig.dailyCostBudget && stats.dailyCost >= budgetConfig.dailyCostBudget) {
        exhaustedReason = "日费用预算已耗尽";
    } else if (budgetConfig.dailyTokenBudget && stats.dailyTokens >= budgetConfig.dailyTokenBudget) {
        exhaustedReason = "日 Token 预算已耗尽";
    } else if (budgetConfig.monthlyCostBudget && stats.monthlyCost >= budgetConfig.monthlyCostBudget) {
        exhaustedReason = "月费用预算已耗尽";
    } else if (budgetConfig.monthlyTokenBudget && stats.monthlyTokens >= budgetConfig.monthlyTokenBudget) {
        exhaustedReason = "月 Token 预算已耗尽";
    }

    return {
        budget: {
            dailyTokens: budgetConfig.dailyTokenBudget ?? 0,
            dailyCost: budgetConfig.dailyCostBudget ?? 0,
            monthlyTokens: budgetConfig.monthlyTokenBudget ?? 0,
            monthlyCost: budgetConfig.monthlyCostBudget ?? 0,
        },
        usage: {
            dailyTokens: stats.dailyTokens,
            dailyCost: stats.dailyCost,
            monthlyTokens: stats.monthlyTokens,
            monthlyCost: stats.monthlyCost,
        },
        dailyUsagePercent,
        monthlyUsagePercent,
        dailyTokenUsagePercent,
        monthlyTokenUsagePercent,
        exhausted,
        exhaustedReason,
    };
}
