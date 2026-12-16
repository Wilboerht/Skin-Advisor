
/**
 * 配置 REDIS_URL 时使用 Redis 滑动窗口，多实例共享计数且故障时拒绝请求；
 * 未配置 Redis 时使用进程内内存，仅供单实例部署。
 */

import { isIP } from "node:net";
import { FACE_ANALYZE_RATE_LIMIT, COMPREHENSIVE_ANALYZE_RATE_LIMIT } from "@/config/ai";
import { consumeDistributedRateLimit } from "@/lib/distributed-state";
import { logger } from "@/lib/logger";

/** 速率限制配置 */
export interface RateLimitOptions {
    /** 最大请求数 */
    maxRequests: number;
    /** 时间窗口（毫秒） */
    windowMs: number;
}

/** 速率限制结果 */
export interface RateLimitResult {
    /** 是否允许请求 */
    success: boolean;
    /** 剩余请求次数 */
    remaining: number;
    /** 重置时间戳 */
    reset: number;
    /** 限制总次数 */
    limit: number;
}

/** 请求记录 */
interface RequestRecord {
    timestamps: number[];
    windowStart: number;
}

/** 内存缓存 - 存储 IP 请求记录 */
const rateLimitCache = new Map<string, RequestRecord>();

/** 最大缓存条目数（防止内存无限增长） */
const MAX_CACHE_SIZE = 10000;

/** 缓存清理间隔（5分钟） */
const CLEANUP_INTERVAL = 5 * 60 * 1000;

/** 定期清理过期记录 */
let cleanupTimer: ReturnType<typeof setInterval> | null = null;

function enforceCacheLimit() {
    if (rateLimitCache.size <= MAX_CACHE_SIZE) return;
    // 删除最旧的 20% 条目（基于 windowStart）
    const entries = Array.from(rateLimitCache.entries());
    entries.sort((a, b) => a[1].windowStart - b[1].windowStart);
    const deleteCount = Math.floor(MAX_CACHE_SIZE * 0.2);
    for (let i = 0; i < deleteCount; i++) {
        rateLimitCache.delete(entries[i][0]);
    }
}

function startCleanup() {
    if (cleanupTimer) return;

    cleanupTimer = setInterval(() => {
        const now = Date.now();
        rateLimitCache.forEach((record, key) => {
            // 删除超过 1 小时未活跃的记录
            if (now - record.windowStart > 60 * 60 * 1000) {
                rateLimitCache.delete(key);
            }
        });
    }, CLEANUP_INTERVAL);
}

/** 默认配置 */
const DEFAULT_OPTIONS: RateLimitOptions = {
    maxRequests: 100,
    windowMs: 60 * 1000, // 1 分钟
};

export const RATE_LIMIT_PRESETS = {
    default: { maxRequests: 100, windowMs: 60 * 1000 },
    advisor: { maxRequests: 30, windowMs: 60 * 1000 },
    "face-analyze": { maxRequests: FACE_ANALYZE_RATE_LIMIT, windowMs: 60 * 60 * 1000 },
    "comprehensive-analyze": { maxRequests: COMPREHENSIVE_ANALYZE_RATE_LIMIT, windowMs: 60 * 60 * 1000 },
    form: { maxRequests: 10, windowMs: 60 * 1000 },
    login: { maxRequests: 5, windowMs: 15 * 60 * 1000 },
    "oss-sign": { maxRequests: 20, windowMs: 60 * 1000 },
    "session-status": { maxRequests: 60, windowMs: 60 * 1000 },
};

/**
 * 速率限制检查
 *
 * @param identifier - 唯一标识符（通常是 IP 地址）
 * @param type - 限制类型（使用预设配置）
 * @param options - 自定义配置（覆盖预设）
 * @returns 限制检查结果
 */
// 多实例检测缓存：首次检测后 5 分钟内不再重复调用（避免每次 rateLimit 都 await）
let multiInstanceChecked = false;
let multiInstanceCheckAt = 0;
const MULTI_INSTANCE_RECHECK_MS = 5 * 60_000;
// Redis 降级告警降噪：避免 Redis 故障时每个请求都写一条日志
let lastRedisFallbackWarningAt = 0;
const REDIS_FALLBACK_WARN_INTERVAL_MS = 60_000;

export async function rateLimit(
    identifier: string,
    type: keyof typeof RATE_LIMIT_PRESETS = "default",
    options?: Partial<RateLimitOptions>
): Promise<RateLimitResult> {
    // 安全检测：多实例部署下内存限流将失效
    // 缓存检测结果，避免每次调用都执行动态导入 + DB 查询
    const now = Date.now();
    if (!multiInstanceChecked || now - multiInstanceCheckAt > MULTI_INSTANCE_RECHECK_MS) {
        try {
            const { detectMultiInstance } = await import("@/lib/instance-check");
            await detectMultiInstance();
        } catch {
            // 检测失败不阻塞主流程
        }
        multiInstanceChecked = true;
        multiInstanceCheckAt = now;
    }

    // 启动清理定时器
    startCleanup();

    // 合并配置
    const preset = RATE_LIMIT_PRESETS[type] || DEFAULT_OPTIONS;
    const opts: RateLimitOptions = { ...preset, ...options };

    const cacheKey = `${type}:${identifier}`;
    const distributed = await consumeDistributedRateLimit(cacheKey, opts.maxRequests, opts.windowMs);
    if (distributed && !distributed.degraded) return distributed;
    if (distributed?.degraded && now - lastRedisFallbackWarningAt > REDIS_FALLBACK_WARN_INTERVAL_MS) {
        lastRedisFallbackWarningAt = now;
        // 限流不是安全 nonce：Redis 故障时回退进程内计数，避免整站请求被误判为超限。
        // 多实例下该回退会放大各实例的允许量，但比“全站 429”更可控，且已记录告警。
        logger.warn(
            "[ratelimit] Redis unavailable; falling back to in-memory rate limit. " +
            "Multi-instance deployments may temporarily allow more requests per window."
        );
    }

    // 获取或创建请求记录
    let record = rateLimitCache.get(cacheKey);

    if (!record) {
        record = {
            timestamps: [],
            windowStart: now,
        };
        rateLimitCache.set(cacheKey, record);
    }

    // 清理过期的请求记录
    const windowStart = now - opts.windowMs;
    record.timestamps = record.timestamps.filter((t: number) => t > windowStart);
    // Update windowStart on every request to reflect latest activity.
    // Cleanup uses windowStart to determine stale entries.
    record.windowStart = now;

    // 检查是否超过限制
    const currentCount = record.timestamps.length;
    const remaining = Math.max(0, opts.maxRequests - currentCount);
    const reset = now + opts.windowMs;

    if (currentCount >= opts.maxRequests) {
        return {
            success: false,
            remaining: 0,
            reset,
            limit: opts.maxRequests,
        };
    }

    // 记录本次请求
    record.timestamps.push(now);

    // 防止缓存无限增长
    enforceCacheLimit();

    return {
        success: true,
        remaining: remaining - 1,
        reset,
        limit: opts.maxRequests,
    };
}

/**
 * Reset rate limit for a given identifier
 */
export function resetRateLimit(
    identifier: string,
    type: keyof typeof RATE_LIMIT_PRESETS = "default"
): void {
    const cacheKey = `${type}:${identifier}`;
    rateLimitCache.delete(cacheKey);
}

/** 可信代理层数（从请求头最右端向左排除的代理数量）
 *
 * 生产部署要求：
 * 1. 必须配置 TRUSTED_PROXY_HOPS（例如 nginx 单层代理设 1），
 *    否则 X-Real-IP / X-Forwarded-For 均不被信任，所有客户端共享
 *    "unknown" 限流桶（getClientIP 退回未知标识）。
 * 2. 边缘代理（nginx）必须主动覆写而非透传客户端 IP，例如：
 *      proxy_set_header X-Real-IP $remote_addr;
 *      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
 */
const TRUSTED_PROXY_HOPS = (() => {
    const raw = process.env.TRUSTED_PROXY_HOPS;
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 0;
})();

// 启动告警：生产环境未配置可信代理时，所有客户端共享 "unknown" 限流桶，
// IP 维度限流/配额失效（宁可误伤也不信任可伪造头）
if (process.env.NODE_ENV === "production" && !process.env.TRUSTED_PROXY_HOPS) {
    console.warn(
        "[ratelimit] WARNING: TRUSTED_PROXY_HOPS is not set in production. " +
        "X-Real-IP/X-Forwarded-For will be IGNORED (client-spoofable) and all clients " +
        "share the \"unknown\" rate-limit bucket. " +
        "Set TRUSTED_PROXY_HOPS and ensure the edge proxy overwrites X-Real-IP/X-Forwarded-For."
    );
}

function normalizeIpEntry(value: string): string | null {
    let candidate = value.trim();
    if (!candidate) return null;
    if (candidate.startsWith("[")) {
        const end = candidate.indexOf("]");
        if (end <= 0) return null;
        candidate = candidate.slice(1, end);
    } else {
        const ipv4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d+)$/.exec(candidate);
        if (ipv4WithPort) candidate = ipv4WithPort[1];
    }
    return isIP(candidate) === 4 || isIP(candidate) === 6 ? candidate : null;
}

function normalizeClientIp(ip: string): string {
    const lower = ip.trim().toLowerCase();
    if (lower === '::1' || lower === '127.0.0.1') {
        return 'local_dev_loopback';
    }
    const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(lower);
    if (mapped && isIP(mapped[1]) === 4) {
        return mapped[1];
    }
    return isIP(lower) ? lower : 'unknown';
}

/**
 * 获取客户端 IP 地址（与主站 client-ip.ts 口径对齐）
 * 支持代理环境
 *
 * 优先级（仅当配置了 TRUSTED_PROXY_HOPS 时）：
 * 1. X-Forwarded-For：按 TRUSTED_PROXY_HOPS 取从右往左第 N 个条目（idx = len - hops）
 * 2. X-Real-IP / CF-Connecting-IP 回退
 *
 * 未配置可信代理时，X-Real-IP / X-Forwarded-For 均可被客户端任意伪造，
 * 一律不信任，退回 "unknown"（Request 上拿不到 socket 直连 IP）；
 * 生产环境必须配置 TRUSTED_PROXY_HOPS 恢复按 IP 区分。
 */
export function getClientIP(request: Request): string {
    if (TRUSTED_PROXY_HOPS > 0) {
        const forwardedFor = request.headers.get("x-forwarded-for");
        if (forwardedFor) {
            const ips = forwardedFor
                .split(",")
                .map((entry) => normalizeIpEntry(entry))
                .filter((entry): entry is string => entry !== null);
            if (ips.length === 0) return "unknown";
            if (TRUSTED_PROXY_HOPS > ips.length) return "unknown";
            const idx = ips.length - TRUSTED_PROXY_HOPS;
            return normalizeClientIp(ips[idx]);
        }

        for (const header of ["x-real-ip", "cf-connecting-ip"]) {
            const raw = request.headers.get(header);
            if (!raw) continue;
            const parsed = normalizeIpEntry(raw);
            if (parsed) return normalizeClientIp(parsed);
        }
    }

    return "unknown";
}


