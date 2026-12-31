import OpenAI from "openai";
import prisma from "./prisma";
import { aiLogger } from "./logger";
import { circuitBreaker } from "./circuit-breaker";
import { checkAIBudget, estimateAICost, recordAIUsage, releasePendingReservation, isBudgetSafeForRetry } from "./ai-budget";
import { filterHealthyKeys, recordKeyResult } from "./ai-key-health";
import {
    extractJsonFromResponse,
} from "./advisor-utils";

// ============================================================================
// 类型定义
// ============================================================================

export type AIProvider = "deepseek" | "qwen";

export const ALLOWED_AI_PROVIDERS: AIProvider[] = ["deepseek", "qwen"];

export const ALLOWED_AI_MODELS: Record<AIProvider, string[]> = {
    // deepseek-chat / deepseek-reasoner / deepseek-vl 已于 2026-07 从官方 API 退役，
    // 不再放行，避免存量 DB 配置命中后运行时失败。
    deepseek: ["deepseek-flash", "deepseek-v4-pro"],
    qwen: ["qwen-turbo", "qwen-plus", "qwen-max", "qwen-vl-max", "qwen-vl-plus", "qwen3-vl-plus"],
};

/**
 * 校验 provider + model 是否在成本白名单内。
 * 防止配置被写入 gpt-4o、claude-3-opus 等高价模型导致账单失控。
 */
export function isAllowedAIModel(provider: string, model: string): boolean {
    const p = provider as AIProvider;
    if (!ALLOWED_AI_PROVIDERS.includes(p)) return false;
    return ALLOWED_AI_MODELS[p]?.includes(model) ?? false;
}

export interface ApiKeys {
    deepseek?: string;
    qwen?: string;
}

export interface AISettings {
    provider: AIProvider;
    visionProvider: AIProvider;
    model: string;
    visionModel: string;
    maxTokens: number;
    temperature: number;
    apiKeys?: ApiKeys;
}

// 默认设置
// v2 顾问报告需要 3-6K 输出 tokens；默认 8000，避免推理链与正文争抢预算
export const TEXT_REPORT_MIN_TOKENS = 8000;

const TEXT_REPORT_MAX_TOKENS = 8000;

/** 环境变量显式指定的输出上限（唯一可把 maxTokens 调低到 6000 以下的入口） */
function getEnvMaxTokens(): number | null {
    const envMax = Number(process.env.AI_MAX_TOKENS);
    return Number.isInteger(envMax) && envMax >= 1000 && envMax <= 8000 ? envMax : null;
}

/** provider 内置默认模型（白名单内；env/DB 均非法时兜底） */
function getHardDefaultModel(provider: AIProvider, kind: "model" | "visionModel"): string {
    if (provider === "qwen") return kind === "model" ? "qwen-plus" : "qwen3-vl-plus";
    // deepseek-chat 已退役，flash 是现役文本/视觉通用主力
    return "deepseek-flash";
}

/**
 * provider 取值优先级：显式环境变量 > DB 配置 > 内置默认（均需通过白名单）。
 * 环境变量是部署侧的唯一权威配置，DB 里的历史值（如旧 seed）不再压制它。
 */
export function resolveAIProvider(
    envValue: string | undefined,
    dbValue: string | undefined,
    fallback: AIProvider
): AIProvider {
    const env = envValue?.trim();
    if (env && ALLOWED_AI_PROVIDERS.includes(env as AIProvider)) return env as AIProvider;
    if (env) aiLogger.warn(`[AISettings] Rejected illegal AI_PROVIDER: ${env}, fallback to ${fallback}`);

    const db = dbValue?.trim();
    if (db && ALLOWED_AI_PROVIDERS.includes(db as AIProvider)) return db as AIProvider;
    if (db) aiLogger.warn(`[AISettings] Rejected illegal provider from DB: ${db}, fallback to ${fallback}`);

    return fallback;
}

/**
 * 模型取值优先级：显式环境变量 > DB 配置 > provider 内置默认（均需通过成本白名单）。
 * 典型问题：生产 env 配了便宜的 qwen-vl-plus，但 DB 里是旧 seed 的 qwen-vl-max，
 * 旧实现 DB 优先导致 env 失效、账单升高。
 */
export function resolveModelPreference(
    envValue: string | undefined,
    dbValue: string | undefined,
    provider: AIProvider,
    kind: "model" | "visionModel"
): string {
    const hardDefault = getHardDefaultModel(provider, kind);

    const env = envValue?.trim();
    if (env) {
        if (isAllowedAIModel(provider, env)) return env;
        aiLogger.warn(`[AISettings] Rejected illegal env AI_${kind === "model" ? "MODEL" : "VISION_MODEL"}: ${provider}/${env}, fallback to ${hardDefault}`);
    }

    const db = dbValue?.trim();
    if (db) {
        if (isAllowedAIModel(provider, db)) return db;
        aiLogger.warn(`[AISettings] Rejected illegal ${kind} from DB: ${provider}/${db}, fallback to ${hardDefault}`);
    }

    return hardDefault;
}

const defaultProvider = resolveAIProvider(process.env.AI_PROVIDER, undefined, "qwen");
const defaultVisionProvider = resolveAIProvider(process.env.AI_VISION_PROVIDER, undefined, "qwen");

const DEFAULT_AI_SETTINGS: AISettings = {
    provider: defaultProvider,
    visionProvider: defaultVisionProvider,
    model: resolveModelPreference(process.env.AI_MODEL, undefined, defaultProvider, "model"),
    visionModel: resolveModelPreference(process.env.AI_VISION_MODEL, undefined, defaultVisionProvider, "visionModel"),
    maxTokens: getEnvMaxTokens() ?? TEXT_REPORT_MIN_TOKENS,
    temperature: 0.3,
    apiKeys: {
        deepseek: process.env.DEEPSEEK_API_KEY,
        qwen: process.env.QWEN_API_KEY,
    },
};

// 服务商降级链（qwen 优先，失败后降级 deepseek；deepseek 失败后降级 qwen）
export const PROVIDER_FALLBACK_CHAIN: Record<string, AIProvider[]> = {
    qwen: ["deepseek"],
    deepseek: ["qwen"],
};

// 缓存配置
let cachedSettings: AISettings | null = null;
let cacheTimestamp = 0;
const CACHE_TTL = 60 * 1000; // 60s

/**
 * 手动失效 AI 设置缓存
 * 供管理后台调用，确保配置修改后立即生效
 */
export function invalidateAISettingsCache(): void {
    cachedSettings = null;
    cacheTimestamp = 0;
    aiLogger.info("AI settings cache invalidated");
}

// ============================================================================
// 配置管理
// ============================================================================

/**
 * 安全合并数据库配置，强制校验 provider/model 在白名单内。
 */
function sanitizeAISettings(dbSettings: Partial<AISettings>): AISettings {
    const base = { ...DEFAULT_AI_SETTINGS };

    // provider/model 一律 env > DB > 内置默认，且都必须通过白名单校验
    base.provider = resolveAIProvider(process.env.AI_PROVIDER, dbSettings.provider, defaultProvider);
    base.visionProvider = resolveAIProvider(process.env.AI_VISION_PROVIDER, dbSettings.visionProvider, defaultVisionProvider);
    base.model = resolveModelPreference(process.env.AI_MODEL, dbSettings.model, base.provider, "model");
    base.visionModel = resolveModelPreference(process.env.AI_VISION_MODEL, dbSettings.visionModel, base.visionProvider, "visionModel");

    // 数值边界保护
    // maxTokens 优先级：显式环境变量 > DB 配置（不低于 v2 报告下限） > 默认 6000。
    // 存量 DB 里的 2000 是 v1 时代配置，直接沿用会截断 v2 JSON 导致整报告失败。
    const envMaxTokens = getEnvMaxTokens();
    if (envMaxTokens !== null) {
        base.maxTokens = envMaxTokens;
    } else if (typeof dbSettings.maxTokens === "number" && dbSettings.maxTokens > 0 && dbSettings.maxTokens <= 8000) {
        base.maxTokens = Math.min(Math.max(dbSettings.maxTokens, TEXT_REPORT_MIN_TOKENS), 8000);
    } else {
        base.maxTokens = Math.max(base.maxTokens, TEXT_REPORT_MIN_TOKENS);
    }
    if (typeof dbSettings.temperature === "number" && dbSettings.temperature >= 0 && dbSettings.temperature <= 2) {
        base.temperature = dbSettings.temperature;
    }

    // apiKeys 永远只从环境变量读取，禁止 DB 覆盖
    base.apiKeys = DEFAULT_AI_SETTINGS.apiKeys;

    return base;
}

/**
 * 获取 AI 配置 (带缓存)
 */
export async function getAISettings(): Promise<AISettings> {
    const now = Date.now();
    if (cachedSettings && now - cacheTimestamp < CACHE_TTL) {
        return cachedSettings;
    }

    try {
        // 尝试从数据库读取
        const setting = await prisma.setting.findUnique({
            where: { key: "advisor_ai_settings" },
        });

        if (setting?.value) {
            const dbSettings = setting.value as Partial<AISettings>;
            cachedSettings = sanitizeAISettings(dbSettings);
        } else {
            cachedSettings = { ...DEFAULT_AI_SETTINGS };
        }

        // 缓存时间戳应在 DB 读取完成后设置，避免读取期间并发重复请求
        cacheTimestamp = Date.now();
        return cachedSettings;
    } catch (error) {
        // DB 不可用时使用环境变量/内置默认（v2 报告需要 qwen-plus 级别的长 JSON 能力，
        // 不再回退 qwen-turbo：省下的单价抵不过报告失败率）
        aiLogger.warn("Failed to fetch settings from DB, using env/default settings", { error: String(error) });
        return { ...DEFAULT_AI_SETTINGS };
    }
}

/**
 * 检查 AI 功能是否全局启用
 * 优先检查环境变量，其次使用默认策略
 *
 * 注意：为避免后台偷跑费用，此处不再周期性调用 models.list() 验证 Key。
 * 只要配置了非空 Key 即认为启用；真正的无效 Key 会在首次 chat.completions.create()
 * 调用时快速失败，并在上层被错误处理捕获。
 */
export async function isAIEnabled(role: "text" | "vision" = "text"): Promise<boolean> {
    // 1. 环境变量强制开关 (最高优先级)
    if (process.env.AI_ENABLED === "false") {
        return false;
    }

    // 2. 检查对应链路的 API Key 配置（文本/视觉可能使用不同 provider）
    const settings = await getAISettings();
    const provider = role === "vision" ? settings.visionProvider : settings.provider;
    const keys = getApiKeysForProvider(provider, settings).filter(isKeyFormatValid);

    if (keys.length === 0) {
        return false;
    }

    // 3. 轻量缓存式 key 有效性校验（每 key 每 5 分钟最多一次 models.list）
    // 仅 401/403 视为明确无效；其他错误保守认为有效，避免网络抖动导致服务误判关闭。
    const validityResults = await Promise.all(keys.map(key => checkApiKeyValid(provider, key)));
    return validityResults.some(Boolean);
}

/**
 * API Key 格式校验：排除空值、含空白、过短、非标准前缀的 key
 */
function isKeyFormatValid(key: string): boolean {
    if (!key || typeof key !== "string") return false;
    if (key.length < 10) return false;
    if (/\s/.test(key)) return false;
    if (!key.startsWith("sk-")) return false;
    return true;
}

interface KeyValidityEntry {
    valid: boolean;
    checkedAt: number;
}

const keyValidityCache = new Map<string, KeyValidityEntry>();
const KEY_VALIDITY_CACHE_MS = 5 * 60 * 1000;

/**
 * 轻量校验 API Key 是否有效（缓存 5 分钟）
 * 使用 models.list 进行探测，失败时仅当 401/403 才判定为无效。
 */
async function checkApiKeyValid(provider: AIProvider, apiKey: string): Promise<boolean> {
    const cacheKey = `${provider}:${apiKey.slice(-8)}`;
    const cached = keyValidityCache.get(cacheKey);
    if (cached && Date.now() - cached.checkedAt < KEY_VALIDITY_CACHE_MS) {
        return cached.valid;
    }

    try {
        // 健康探测必须快速失败：3s 超时 + 不重试，避免请求路径被主站/供应商网络拖住
        const client = createOpenAIClient(provider, apiKey, { timeout: 3000, maxRetries: 0 });
        await client.models.list();
        keyValidityCache.set(cacheKey, { valid: true, checkedAt: Date.now() });
        return true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (error: any) {
        const status = error?.status || error?.response?.status;
        const errorStr = String(error);
        const isAuthError = status === 401 || status === 403 || errorStr.includes("401") || errorStr.includes("403");

        if (isAuthError) {
            aiLogger.warn(`[isAIEnabled] API key invalid for ${provider}: ${error.message || errorStr}`);
            keyValidityCache.set(cacheKey, { valid: false, checkedAt: Date.now() });
            return false;
        }

        // 网络/服务端错误不直接判定 key 无效，避免偶发抖动关闭 AI
        aiLogger.warn(`[isAIEnabled] API key validation inconclusive for ${provider}`, { error: errorStr });
        keyValidityCache.set(cacheKey, { valid: true, checkedAt: Date.now() });
        return true;
    }
}

/**
 * 获取特定服务商的所有 API Keys (支持逗号分隔)
 */
export function getApiKeysForProvider(provider: AIProvider, settings: AISettings): string[] {
    const keyMap = settings.apiKeys || {};
    const rawKeys = keyMap[provider];

    if (!rawKeys) return [];

    return rawKeys
        .split(/[,;\n]+/)
        .map(k => k.trim())
        .filter(k => k.length > 0);
}

// ============================================================================
// 客户端工厂
// ============================================================================

export function getProviderConfig(provider: AIProvider) {
    // 这是一个同步辅助函数，主要用于获取 BaseURL 等静态信息
    // 实际的 Key 获取应该使用 getApiKeysForProvider
    switch (provider) {
        case "deepseek":
            return { baseUrl: process.env.DEEPSEEK_API_URL || "https://api.deepseek.com/v1" };
        case "qwen":
            return { baseUrl: process.env.QWEN_API_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1" };
        default:
            return { baseUrl: "" };
    }
}

export function createOpenAIClient(
    provider: AIProvider,
    apiKey: string,
    options?: { timeout?: number; maxRetries?: number }
) {
    const config = getProviderConfig(provider);
    return new OpenAI({
        apiKey: apiKey,
        baseURL: config.baseUrl,
        // 默认关闭 SDK 自动重试：应用层已做多 Key 轮询/降级/repair，
        // SDK 默认 maxRetries=2 会把一次逻辑调用放大成 3 次 HTTP 请求，
        // 容易撞路由超时并让预算预估严重偏低。
        maxRetries: options?.maxRetries ?? 0,
        // 与文本 AI 内部 80s 超时对齐；路由 85s 会先兜底
        timeout: options?.timeout ?? 80_000,
    });
}

// ============================================================================
// 核心生成逻辑
// ============================================================================

export interface GenerateTextOptions {
    /** 单次输出 token 上限；默认使用 AISettings.maxTokens */
    maxTokens?: number;
    /** 采样温度；默认沿用 AISettings.temperature，并受 0.5 上限保护 */
    temperature?: number;
    /** 默认 true（报告 JSON 模式）；顾问聊天必须显式设为 false */
    jsonMode?: boolean;
    /** AIUsageLog 用量分类；默认 text */
    requestType?: "text" | "vision" | "advisor_chat";
    /** 截断后是否用精简提示重试 */
    truncatedRetry?: boolean;
    /** 自定义截断重试提示；不传时使用报告 JSON 专用提示 */
    truncatedRetryPrompt?: string;
    /** 截断重试时的输出上限；默认沿用 maxTokens */
    truncatedRetryMaxTokens?: number;
    /** 用户每日调用上限（与 requestType 配合，仅统计该分类） */
    budgetUserDailyLimit?: number;
    /** 用户每日调用限制是否使用独立分类计数 */
    budgetUserUsageRequestType?: "text" | "vision" | "advisor_chat";
    /** 是否跳过管理员自定义测肤额度的豁免逻辑 */
    skipAdminOverride?: boolean;
    skipUserLimit?: boolean;
    /** 提示词总长度上限；顾问聊天需要容纳 prompt + 知识库 + 历史 */
    maxPromptChars?: number;
}

/**
 * 文本生成 (支持服务商降级 & 多 Key 轮询)
 * @param userId - 可选登录用户ID，用于单用户每日AI调用硬限
 * @param sessionId - 可选会话ID，用于 AI 用量审计
 */
export async function generateText(
    systemPrompt: string,
    userPrompt: string,
    preferredProvider?: AIProvider,
    signal?: AbortSignal,
    userId?: string | null,
    sessionId?: string | null,
    timeoutMs?: number,
    /** 模型路由覆盖（仅对主 provider 生效；白名单校验失败时回退配置模型） */
    modelOverride?: string,
    options: GenerateTextOptions = {}
): Promise<string> {
    // 如果外部 signal 已 abort，直接抛出
    if (signal?.aborted) {
        throw new Error("Request cancelled by client.");
    }

    const settings = await getAISettings();
    const primaryProvider = preferredProvider || settings.provider || "qwen";
    const routedModel = modelOverride && isAllowedAIModel(primaryProvider, modelOverride)
        ? modelOverride
        : null;
    const primaryModel = routedModel
        || (primaryProvider === settings.provider
            ? settings.model
            : getModelForProvider(primaryProvider));

    // 模型感知预算预估：按实际模型与 maxTokens 预估，避免 qwen-max 等高价模型
    // 仍按 ¥0.10 预占导致并发时突破日预算。
    const effectiveMaxTokens = options.maxTokens ?? settings.maxTokens;
    const promptTokensEstimate = Math.ceil((systemPrompt.length + userPrompt.length) / 2);
    const estimatedCost = Math.max(
        0.01,
        estimateAICost(primaryProvider, primaryModel, promptTokensEstimate, effectiveMaxTokens)
    );
    let reservationCost: number | null = null;
    const budgetRequestType = options.requestType ?? "text";
    const budgetStatus = await checkAIBudget(budgetRequestType, estimatedCost, userId, {
        userDailyLimit: options.budgetUserDailyLimit,
        userUsageRequestType: options.budgetUserUsageRequestType,
        skipAdminOverride: options.skipAdminOverride,
        skipUserLimit: options.skipUserLimit,
    });
    if (!budgetStatus.allowed) {
        // 单用户日限与全局预算分开标记：用户侧限额走 [AIUserLimit]（路由返回 429+原因），
        // 全局预算/在途预留走 [AIBudget]（路由 503 平台口径）
        const tag = budgetStatus.userLimited ? "[AIUserLimit]" : "[AIBudget]";
        throw new Error(`${tag} ${budgetStatus.reason}`);
    }
    reservationCost = estimatedCost;

    try {

        // 构建尝试队列
        const fallbackList = PROVIDER_FALLBACK_CHAIN[primaryProvider] || [];
        const providerQueue = [primaryProvider, ...fallbackList];

        aiLogger.info(`AI Execution Plan: ${providerQueue.join(" -> ")}`);

        let lastError: Error | null = null;
        let truncatedRetryUsed = false;

        for (const provider of providerQueue) {
            const model = provider === primaryProvider ? primaryModel : getModelForProvider(provider);

            try {
                const result = await callProviderWithRetry(provider as AIProvider, model, systemPrompt, userPrompt, settings, signal, userId, sessionId, timeoutMs, options);
                aiLogger.info(`AI Generation Success using provider: ${provider}`);
                return result;
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } catch (error: any) {
                if (error.name === 'AbortError' || signal?.aborted) {
                    throw new Error("Request cancelled by client.");
                }
                // 内部超时属于总时限预算耗尽：不应再切换 provider 发起第二次完整调用
                if (typeof error?.message === "string" && error.message.startsWith("[Timeout]")) {
                    throw error;
                }
                // 截断自愈：同一 provider 用“精简输出”指令重试一次，仍失败再切换 provider
                if (typeof error?.message === "string"
                    && error.message.startsWith("[Truncated]")
                    && options.truncatedRetry !== false
                    && !truncatedRetryUsed) {
                    truncatedRetryUsed = true;
                    const concisePrompt = `${userPrompt}

${options.truncatedRetryPrompt || "【输出精简】上一次输出因长度上限被截断。请保持 JSON 结构完整，压缩每段文字：overview ≤ 120 字，每个 issue 各字段尽量短，最多 3 个 issue；宁少勿长，必须让 JSON 完整闭合。"}`;
                    const retryOptions =
                        options.truncatedRetryMaxTokens != null
                            ? {
                                  ...options,
                                  maxTokens: Math.min(
                                      options.truncatedRetryMaxTokens,
                                      TEXT_REPORT_MAX_TOKENS
                                  ),
                              }
                            : options;
                    aiLogger.warn(`Text output truncated (${provider}/${model}), retrying once with concise instruction`);
                    try {
                        const retried = await callProviderWithRetry(provider as AIProvider, model, systemPrompt, concisePrompt, settings, signal, userId, sessionId, timeoutMs, retryOptions);
                        aiLogger.info(`AI Generation Success after concise retry using provider: ${provider}`);
                        return retried;
                    } catch (retryError: unknown) {
                        lastError = retryError instanceof Error ? retryError : new Error(String(retryError));
                        aiLogger.warn(`Concise retry failed (${provider}): ${lastError.message}. Switching to next...`);
                        continue;
                    }
                }
                aiLogger.warn(`Provider ${provider} failed: ${error.message}. Switching to next...`);
                lastError = error;
                continue;
            }
        }

        throw lastError || new Error("All AI providers failed.");
    } finally {
        // 安全释放：确保即使异常路径未调 recordAIUsage 也能释放预留
        if (reservationCost !== null) releasePendingReservation(budgetRequestType, reservationCost);
    }
}

/**
 * 单个服务商调用 (含 Key 轮询)
 */
async function callProviderWithRetry(
    provider: AIProvider,
    model: string,
    systemPrompt: string,
    userPrompt: string,
    settings: AISettings,
    signal?: AbortSignal,
    userId?: string | null,
    sessionId?: string | null,
    timeoutMs?: number,
    options: GenerateTextOptions = {}
): Promise<string> {
    let apiKeys = getApiKeysForProvider(provider, settings);

    if (apiKeys.length === 0) {
        throw new Error(`No API keys found for provider: ${provider}`);
    }

    // 优先使用健康 key
    apiKeys = filterHealthyKeys(provider, apiKeys);
    if (apiKeys.length === 0) {
        aiLogger.warn(`All keys for ${provider} are in cooldown, trying anyway`);
        apiKeys = getApiKeysForProvider(provider, settings);
    }

    // Key 轮询（带指数退避 + key 健康管理）
    for (let i = 0; i < apiKeys.length; i++) {
        const apiKey = apiKeys[i];
        try {
            if (i > 0) aiLogger.info(`Retrying with key ${i + 1}/${apiKeys.length} for ${provider}`);
            const result = await callProviderInternal(provider, apiKey, model, systemPrompt, userPrompt, settings, signal, userId, sessionId, timeoutMs, options);
            recordKeyResult(provider, apiKey, { success: true });
            return result;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } catch (error: any) {
            if (error.name === 'AbortError' || signal?.aborted) {
                throw error;
            }
            const status = error.status;
            const statusStr = String(error);
            const isAbort = error.name === 'AbortError' || signal?.aborted;
            const isAuth = status === 401 || status === 403 || statusStr.includes("401") || statusStr.includes("403");
            const isRateLimit = status === 429 || statusStr.includes("429");
            const isBadRequest = status === 400 || statusStr.includes("400");
            const isServerError = status && status >= 500;

            if (isAbort) {
                throw error;
            }
            // 内部超时不是 key 的问题，不能换 key 重试；直接交给上层降级/退款。
            if (typeof error.message === 'string' && error.message.startsWith('[Timeout]')) {
                throw error;
            }

            // 记录 key 健康状态
            recordKeyResult(provider, apiKey, {
                success: false,
                isRateLimit,
                isAuthError: isAuth,
            });

            const isLastKey = i >= apiKeys.length - 1;
            // 明确的客户端错误（400）不重试；认证错误直接换 key；限流/服务端错误先退避再换 key
            if (isBadRequest || isLastKey) {
                throw error;
            }

            if (isRateLimit || isServerError) {
                const baseDelay = isRateLimit ? 1000 : 500;
                const maxDelay = isRateLimit ? 8000 : 4000;
                const delayMs = Math.min(baseDelay * Math.pow(2, i), maxDelay);
                aiLogger.warn(`Provider ${provider} returned ${isRateLimit ? '429' : '5xx'}, backing off ${delayMs}ms before next key`);
                await new Promise(r => setTimeout(r, delayMs));
                if (signal?.aborted) {
                    throw new Error("Request cancelled during backoff.");
                }
            }

            // 重试前轻量预算检查：在途预留过高时中止重试，防止并发风暴超支
            if (i > 0 && !isBudgetSafeForRetry(options.requestType ?? "text")) {
                aiLogger.warn(`Text AI retry aborted: pending reservation approaching budget limit`);
                throw new Error(`[AIBudget] Text retry budget limit approaching, request rejected`);
            }

            continue; // 尝试下一个 Key
        }
    }
    throw new Error(`All keys failed for ${provider}`);
}

async function callProviderInternal(
    provider: AIProvider,
    apiKey: string,
    model: string,
    systemPrompt: string,
    userPrompt: string,
    settings: AISettings,
    signal?: AbortSignal,
    userId?: string | null,
    sessionId?: string | null,
    timeoutOverrideMs?: number,
    options: GenerateTextOptions = {}
): Promise<string> {
    const serviceKey = `text-${provider}`;

    // 熔断器检查
    if (!circuitBreaker.allowRequest(serviceKey)) {
        throw new Error(`[CircuitBreaker] Text AI service ${provider} is temporarily unavailable (circuit open)`);
    }

    // 输入长度保护：防止超长 prompt 导致高额 token 费用或 413。
    // 截断必须保留 user prompt 的尾部（输出 JSON 结构说明在最末尾），
    // 否则模型收不到输出格式约束，必然解析失败导致整报告报错。
    const MAX_TOTAL_PROMPT_CHARS = options.maxPromptChars ?? 16000;
    const TAIL_RESERVE_CHARS = 2500;
    let safeUserPrompt = userPrompt;
    const totalPromptLength = systemPrompt.length + userPrompt.length;
    if (totalPromptLength > MAX_TOTAL_PROMPT_CHARS) {
        const maxUserChars = Math.max(1000, MAX_TOTAL_PROMPT_CHARS - systemPrompt.length);
        if (maxUserChars > TAIL_RESERVE_CHARS + 500) {
            const headChars = maxUserChars - TAIL_RESERVE_CHARS;
            safeUserPrompt =
                userPrompt.slice(0, headChars) +
                "\n\n[提示：输入内容过长，中段已截断以控制成本]\n\n" +
                userPrompt.slice(-TAIL_RESERVE_CHARS);
        } else {
            safeUserPrompt = userPrompt.slice(-maxUserChars);
        }
        aiLogger.warn(`Prompt truncated (head+tail kept): ${totalPromptLength} -> ${systemPrompt.length + safeUserPrompt.length} chars`);
    }

    aiLogger.info(`Calling AI: ${provider} (${model})`, { promptLength: safeUserPrompt.length, totalPromptLength });

    // 合并外部 signal 和内部 timeout 的辅助函数
    function createMergedAbortController(timeoutMs: number) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        const onExternalAbort = () => {
            clearTimeout(timeout);
            controller.abort();
        };
        if (signal) {
            signal.addEventListener('abort', onExternalAbort);
        }
        return {
            controller,
            cleanup: () => {
                clearTimeout(timeout);
                if (signal) {
                    signal.removeEventListener('abort', onExternalAbort);
                }
            }
        };
    }

    // OpenAI 兼容接口 (DeepSeek, Qwen)
    // 内部超时与视觉链路（90s，ai-vision.ts）对齐：
    // 顾问叙事报告（v2）在 qwen-plus 上生成 3-6K tokens 需要 60s+，30s 必超时。
    // 可用 AI_TEXT_TIMEOUT_MS 覆盖（analyze 路由 maxDuration=90s，保持 10s 余量）。
    const TEXT_TIMEOUT_MS = (() => {
        // 路由传入的剩余预算优先：队列等待后不能再用完整的 80s 超时，否则外层先 abort。
        if (typeof timeoutOverrideMs === "number" && Number.isFinite(timeoutOverrideMs)) {
            return Math.max(5_000, Math.min(85_000, Math.floor(timeoutOverrideMs)));
        }
        const envTimeout = Number(process.env.AI_TEXT_TIMEOUT_MS);
        return Number.isInteger(envTimeout) && envTimeout >= 5000 && envTimeout <= 85000 ? envTimeout : 80000;
    })();
    const { controller, cleanup } = createMergedAbortController(TEXT_TIMEOUT_MS);
    const startedAt = Date.now();
    const usageRequestType = options.requestType ?? "text";
    const effectiveTemperature = options.temperature ?? Math.min(settings.temperature, 0.5);
    const maxTokens = Math.min(options.maxTokens ?? settings.maxTokens, TEXT_REPORT_MAX_TOKENS);
    const jsonMode = options.jsonMode !== false && process.env.AI_JSON_MODE !== "false";
    try {
        const client = createOpenAIClient(provider, apiKey);
        const completion = await client.chat.completions.create(
            {
                model: model,
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: safeUserPrompt }
                ],
                temperature: effectiveTemperature,
                ...(jsonMode ? { response_format: { type: "json_object" as const } } : {}),
                ...(provider === "deepseek" ? { reasoning_effort: "low" as const } : {}),
                max_tokens: (() => {
                    if (!options.maxTokens && settings.maxTokens < TEXT_REPORT_MIN_TOKENS) {
                        aiLogger.warn(`[AISettings] maxTokens=${settings.maxTokens} 低于 v2 报告建议值 ${TEXT_REPORT_MIN_TOKENS}，存在 JSON 截断风险`);
                    }
                    return maxTokens;
                })()
            },
            { signal: controller.signal }
        );
        // 记录 Token 消耗日志
        const usage = completion.usage;
        if (usage) {
            aiLogger.info(`[TokenUsage] Text AI (${provider}/${model})`, {
                promptTokens: usage.prompt_tokens,
                completionTokens: usage.completion_tokens,
                totalTokens: usage.total_tokens,
                durationMs: Date.now() - startedAt,
                promptLength: systemPrompt.length + userPrompt.length,
            });
            // 持久化到数据库，用于成本审计与预算熔断
            await recordAIUsage({
                provider,
                model,
                requestType: usageRequestType,
                promptTokens: usage.prompt_tokens || 0,
                completionTokens: usage.completion_tokens || 0,
                totalTokens: usage.total_tokens || 0,
                durationMs: Date.now() - startedAt,
                success: true,
                userId,
                sessionId,
            });
        }
        // 记录成功到熔断器
        circuitBreaker.recordSuccess(serviceKey);
        const finishReason = completion.choices[0]?.finish_reason;
        if (finishReason === "length") {
            aiLogger.warn(`Text output truncated by max_tokens (${provider}/${model})`, {
                completionTokens: completion.usage?.completion_tokens,
            });
            // 交给上层做一次“精简重试”，不要把截断的 JSON 当正常输出返回
            throw new Error("[Truncated] Text output truncated by max_tokens");
        }
        return completion.choices[0]?.message?.content || "";
    } catch (err) {
        const e = err as Error & { name?: string };
        // 以内部 controller 是否 abort 为准：OpenAI SDK 有时把超时包装成普通 Error
        // （如 "This operation was aborted"），只看 e.name === 'AbortError' 会漏判。
        const isTimeout = controller.signal.aborted && !signal?.aborted;

        // 记录失败/超时调用（超时时服务商可能已处理并计费）
        await recordAIUsage({
            provider,
            model,
            requestType: usageRequestType,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            durationMs: Date.now() - startedAt,
            success: false,
            errorCode: isTimeout ? "timeout" : e.message?.slice(0, 200),
            userId,
            sessionId,
        });

        // 客户端主动取消或内部超时不应计入熔断器失败统计
        if (!isTimeout && !signal?.aborted) {
            circuitBreaker.recordFailure(serviceKey);
        }
        if (isTimeout) {
            // 内部超时必须走 provider 失败/降级/退款路径，不能被上层当成客户端取消。
            throw new Error(`[Timeout] Text AI 响应超时（${provider}/${model}）`);
        }
        throw err;
    } finally {
        cleanup();
    }
}

// ============================================================================
// 工具函数
// ============================================================================

function getModelForProvider(provider: string): string {
    // 降级时使用该 provider 最便宜的现役模型（deepseek-chat 已退役，不可用）
    switch (provider) {
        case "deepseek": return "deepseek-flash";
        case "qwen": return "qwen-plus";
        default: return "deepseek-flash";
    }
}

export function extractJson(content: string) {
    return extractJsonFromResponse(content);
}


