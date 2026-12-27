
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getSessionUser, isSubsiteAccountDisabled } from '@/lib/sso-auth';
import { ACCOUNT_DISABLED_MESSAGE } from '@/lib/api-response';
import { isAutoDiaryEntry, parseClientDate } from './diary-utils';
import { withDbRetry } from './utils';
import { startOfTodayShanghai, todayKeyShanghai } from './time';

/**
 * 使用频率限制结果
 */
export interface UsageLimitResult {
    canTest: boolean;
    error?: string;
    remaining: number;
    dailyLimit: number;
    /** 额度口径：day = 每日上限，lifetime = 终身总量（普通/银卡会员） */
    quotaPeriod?: 'day' | 'lifetime';
    resetTime?: Date;
    role: 'guest' | 'member';
    /** 游客拒绝时置 true：测肤功能需登录，调用方应返回 401 并引导登录 */
    requireLogin?: boolean;
    /** 子站本地账号被管理员禁用（与未登录区分，避免客户端反复登录） */
    accountDisabled?: boolean;
    /** 归一化后的会员档位（仅登录用户） */
    level?: MemberLevel;
    /** 用量与配额明细（仅登录用户，供 test-limit / 前端展示） */
    usage?: {
        totalUsed: number;
        todayUsed: number;
        lifetimeLimit: number | null;
        dailyLimit: number | null;
        unlimited: boolean;
    };
}

/**
 * 原子性预占额度结果
 */
export interface ReserveUsageResult {
    success: boolean;
    error?: string;
    role: 'guest' | 'member';
    /**
     * 本次预占租约 token。回滚时必须带回，只删除本次租约对应的 reserved 记录，
     * 避免请求 A 失败回滚时误删请求 B 复用的同一 session 预占。
     */
    leaseToken?: string;
    /**
     * true 表示同一 sessionId 已存在预占记录（P2002 幂等命中），本次并未实际新增计数。
     * 调用方据此决定是否可安全回滚，避免误删其他请求的预占。
     */
    alreadyReserved?: boolean;
    /** 游客拒绝时置 true，调用方应返回 401 而非 429 */
    requireLogin?: boolean;
    /** 管理员显式将每日额度设为 0：按账号受限处理（403 ACCOUNT_DISABLED） */
    accountDisabled?: boolean;
    /** sessionId 已被其他用户预占：调用方应返回 404/403，避免跨用户冒用 */
    forbidden?: boolean;
    /**
     * 预占归属用户 id。调用方回滚时应传回该 id，避免请求期间会话过期后
     * rollbackUsage 重新 getSessionUser 失败，导致 TestRecord 永久残留。
     */
    userId?: string;
}

// ===== 会员测肤额度（四档会员规则，单点配置）=====
// 普通会员（REGULAR 或未识别）：终身总量 10 次，无每日上限
const REGULAR_TOTAL_LIMIT = 10;
// 银卡（SILVER）：终身池 = 10 + 每消费满 1000 元加赠 20 次
const SILVER_BONUS_PER_1000 = 20;
// 银卡（SILVER）：每日最多 10 次
const SILVER_DAILY_LIMIT = 10;
// 金卡/钻石（GOLD/DIAMOND，含历史 ADVANCED 兜底）：总量不限，每日 10 次
const UNLIMITED_DAILY_LIMIT = 10;
// dailyTestLimit 的历史系统默认值；等于该值视为未被管理员自定义
const LEGACY_DEFAULT_DAILY_LIMIT = 10;

/** 预占租约有效期：覆盖队列等待 + 视觉/文本最坏耗时，过期记录由 data-cleanup 回收 */
const RESERVATION_LEASE_MS = 15 * 60 * 1000;

function newLease() {
    return {
        leaseToken: crypto.randomUUID(),
        leaseExpiresAt: new Date(Date.now() + RESERVATION_LEASE_MS),
    };
}

// ===== 错误文案（单点配置）=====
// 导出供 analyze 路由 freeRetry 分支的游客 401 复用，保证全链路同文案
export const GUEST_REQUIRE_LOGIN_MESSAGE = '测肤功能需登录后使用，注册即享 10 次免费 AI 测肤。';
const REGULAR_EXHAUSTED_MESSAGE = `免费测肤次数已用完（共 ${REGULAR_TOTAL_LIMIT} 次），升级银卡会员可享更多测肤次数。`;
const SILVER_EXHAUSTED_MESSAGE = '测肤次数已用完，每消费满 ¥1,000 可加赠 20 次，或升级金卡享不限次测肤。';
const DAILY_EXHAUSTED_MESSAGE = '今日测肤次数已用完，明天再来。';

/** 归一化后的会员档位 */
export type MemberLevel = 'REGULAR' | 'SILVER' | 'GOLD' | 'DIAMOND';

export interface MemberQuota {
    /** 归一化后的会员档位 */
    level: MemberLevel;
    /** 每日上限；null = 不限（普通会员） */
    dailyLimit: number | null;
    /** 终身总量上限；null = 不限（金卡/钻石） */
    lifetimeLimit: number | null;
    /** 总量不限（GOLD/DIAMOND/历史 ADVANCED） */
    unlimited: boolean;
}

/**
 * 归一化会员等级：
 * - 历史残留值 ADVANCED 按 GOLD 兜底（下次 SSO 登录会刷新为新四档值）
 * - null/未知值按 REGULAR 兜底
 */
export function normalizeMembershipLevel(level?: string | null): MemberLevel {
    switch (level) {
        case 'SILVER': return 'SILVER';
        case 'GOLD': return 'GOLD';
        case 'DIAMOND': return 'DIAMOND';
        case 'ADVANCED': return 'GOLD';
        default: return 'REGULAR';
    }
}

/**
 * 会员测肤额度规则（官网四档会员策略）：
 * - REGULAR（普通，含 null/未知兜底）：终身总量 10 次，无每日上限
 * - SILVER（银卡）：终身池 = 10 + 20 × ⌊totalSpent/1000⌋，每日最多 10 次
 * - GOLD/DIAMOND（金卡/钻石，历史 ADVANCED 同等待遇）：总量不限，每日 10 次
 * - 管理员自定义 dailyTestLimit（≠ 系统默认 10）优先级最高：每日上限按设定值，
 *   且解除终身总量限制——否则普通/银卡会员的终身上限会静默架空管理员调整。
 *   注意：schema 默认 10，显式设 10 与未设置无法区分（均视为未自定义）
 */
export function getMemberQuota(
    user: {
        membershipLevel?: string | null;
        dailyTestLimit?: number | null;
        dailyTestLimitCustomized?: boolean | null;
        totalSpent?: number | null;
        totalSpentKnown?: boolean;
    } | null | undefined
): MemberQuota {
    const level = normalizeMembershipLevel(user?.membershipLevel);
    // 新字段可精确表达“管理员显式设置 10”；旧数据没有该字段时仍按
    // value !== 10 兼容历史自定义值。
    const customized =
        user?.dailyTestLimitCustomized === true ||
        (user?.dailyTestLimitCustomized !== false &&
            typeof user?.dailyTestLimit === 'number' &&
            user.dailyTestLimit !== LEGACY_DEFAULT_DAILY_LIMIT);
    const adminOverride =
        user && customized && typeof user.dailyTestLimit === 'number'
            ? Math.max(0, user.dailyTestLimit)
            : null;

    if (adminOverride !== null) {
        return {
            level,
            dailyLimit: adminOverride,
            lifetimeLimit: null,
            unlimited: level === 'GOLD' || level === 'DIAMOND',
        };
    }

    if (level === 'GOLD' || level === 'DIAMOND') {
        return {
            level,
            dailyLimit: UNLIMITED_DAILY_LIMIT,
            lifetimeLimit: null,
            unlimited: true,
        };
    }

    if (level === 'SILVER') {
        // 微信登录等场景可能拿不到 totalSpent：先按普通档保守计算，避免把未知消费额当成 0 永久少给。
        const spentKnown = user?.totalSpentKnown !== false;
        const spent = spentKnown && typeof user?.totalSpent === 'number' && user.totalSpent > 0 ? user.totalSpent : 0;
        return {
            level,
            dailyLimit: SILVER_DAILY_LIMIT,
            lifetimeLimit: spentKnown
                ? REGULAR_TOTAL_LIMIT + SILVER_BONUS_PER_1000 * Math.floor(spent / 1000)
                : REGULAR_TOTAL_LIMIT,
            unlimited: false,
        };
    }

    return {
        level: 'REGULAR',
        dailyLimit: null,
        lifetimeLimit: REGULAR_TOTAL_LIMIT,
        unlimited: false,
    };
}

/**
 * 检查用户或访客的测试频率限制（快速前置检查，不扣费）
 *
 * 规则：
 * 1. 游客：一律拒绝（requireLogin），不再按 IP/指纹计次
 * 2. 普通会员（REGULAR）：终身总量 10 次
 * 3. 银卡（SILVER）：终身池 = 10 + 20 × ⌊totalSpent/1000⌋，每日最多 10 次
 * 4. 金卡/钻石（GOLD/DIAMOND，历史 ADVANCED 兜底）：总量不限，每日 10 次
 * 5. 管理员自定义 dailyTestLimit（≠ 系统默认 10）覆盖每日上限，且解除终身总量限制
 */
export async function checkUsageLimit(request: NextRequest): Promise<UsageLimitResult> {
    // 本地开发环境不限制次数
    if (process.env.NODE_ENV !== "production") {
        return { canTest: true, remaining: 999, dailyLimit: 999, role: 'member' };
    }

    const user = await getSessionUser(request);

    // 1. 未登录 / 子站账号被禁用：不再查 GuestUsage 计次
    if (!user) {
        // 关键区分：有效凭证但本地 role=disabled 时返回 accountDisabled，
        // 客户端据此提示“功能被限制”，而不是反复刷新/登录。
        if (await isSubsiteAccountDisabled(request)) {
            return {
                canTest: false,
                remaining: 0,
                dailyLimit: 0,
                quotaPeriod: 'lifetime',
                // 有效登录但被禁用：不是游客，避免前端触发“游客→刷新用户”重试路径
                role: 'member',
                requireLogin: false,
                accountDisabled: true,
                error: ACCOUNT_DISABLED_MESSAGE,
            };
        }
        return {
            canTest: false,
            remaining: 0,
            dailyLimit: 0,
            quotaPeriod: 'lifetime',
            role: 'guest',
            requireLogin: true,
            error: GUEST_REQUIRE_LOGIN_MESSAGE,
        };
    }

    // 2. 登录用户：按新四档口径（lifetime 与 daily 两个维度）
    const userId = user.id;
    // 日界固定北京时间，避免 UTC 部署时凌晨时段额度计算漂移
    const today = startOfTodayShanghai();
    const quota = getMemberQuota(user);

    // 只按 TestRecord 计数：所有正式分析路径都先经 reserveUsage 写入 TestRecord（预占即扣数），
    // 若再叠加 advisorSession 在途计数会把同一分析计两次（预占的 TestRecord + 在途 session）。
    // freeRetry 分支不写 TestRecord 是设计使然（重试免费、本来就不计次），不受影响。
    const [count, lifetimeCount] = await Promise.all([
        withDbRetry(() =>
            prisma.testRecord.count({
                where: { userId, testDate: { gte: today } }
            })
        ),
        withDbRetry(() => prisma.testRecord.count({ where: { userId } }))
    ]);

    const usedToday = count;
    const usedTotal = lifetimeCount;
    const dailyRemaining = quota.dailyLimit == null ? Infinity : Math.max(0, quota.dailyLimit - usedToday);
    const totalRemaining = quota.lifetimeLimit == null ? Infinity : Math.max(0, quota.lifetimeLimit - usedTotal);
    const remaining = Math.min(dailyRemaining, totalRemaining);
    // 展示口径：终身额度更紧张时按总量展示（普通/银卡会员），否则按日（金卡/钻石/管理员自定义）
    const lifetimeBinding = totalRemaining <= dailyRemaining;
    const effectiveLimit = lifetimeBinding ? (quota.lifetimeLimit ?? 0) : (quota.dailyLimit ?? 0);

    let error: string | undefined;
    if (remaining <= 0) {
        if (quota.dailyLimit === 0) {
            // 管理员显式把每日额度设为 0：视为账号被限制，而不是“明天自动恢复”
            error = ACCOUNT_DISABLED_MESSAGE;
        } else if (totalRemaining <= 0) {
            error = quota.level === 'SILVER' ? SILVER_EXHAUSTED_MESSAGE : REGULAR_EXHAUSTED_MESSAGE;
        } else {
            error = DAILY_EXHAUSTED_MESSAGE;
        }
    }

    return {
        canTest: remaining > 0,
        remaining: remaining === Infinity ? 999 : remaining,
        dailyLimit: effectiveLimit,
        quotaPeriod: lifetimeBinding ? 'lifetime' : 'day',
        role: 'member',
        ...(quota.dailyLimit === 0 ? { accountDisabled: true } : {}),
        level: quota.level,
        usage: {
            totalUsed: usedTotal,
            todayUsed: usedToday,
            lifetimeLimit: quota.lifetimeLimit,
            dailyLimit: quota.dailyLimit,
            unlimited: quota.unlimited,
        },
        error,
    };
}

/**
 * 原子性预占额度：在数据库事务内检查限制并创建使用记录
 *
 * 最佳实践：在 AI 分析前调用，防止"结果已出但额度未扣"的 TOCTOU 竞态窗口。
 * 如果分析最终失败，预占的额度不自动释放（服务器资源已消耗）。
 *
 * 游客一律拒绝（requireLogin=true），不再写 TestRecord / GuestUsage。
 *
 * @returns ReserveUsageResult 预占成功时 success=true；失败时返回错误信息
 */
export async function reserveUsage(
    request: NextRequest,
    sessionId: string
): Promise<ReserveUsageResult> {
    // 本地开发环境不限制次数
    if (process.env.NODE_ENV !== "production") {
        return { success: true, role: 'member' };
    }

    const user = await getSessionUser(request);

    // 游客：测肤功能需登录，不再写 TestRecord / 自增 GuestUsage
    if (!user) {
        return { success: false, role: 'guest', requireLogin: true, error: GUEST_REQUIRE_LOGIN_MESSAGE };
    }

    try {
        return await withDbRetry(async () => {
            return await prisma.$transaction(async (tx) => {
                const today = startOfTodayShanghai();
                const userId = user.id;

                // 串行化同一用户的并发预占：事务级行锁（提交/回滚自动释放）。
                // 原实现 count→createMany 之间无锁，不同 sessionId 并发可同时通过并突破终身/每日上限
                await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;

                // 同一 sessionId 已存在记录：只校验归属并续租，不再占用新额度。
                // 续租会更换 leaseToken，旧请求的回滚 token 随之失效，避免误删复用中的记录。
                const existing = await tx.testRecord.findUnique({
                    where: { sessionId },
                    select: { userId: true, status: true },
                });
                if (existing) {
                    if (existing.userId !== userId) {
                        return {
                            success: false,
                            role: 'member',
                            forbidden: true,
                            error: '报告会话不存在或无权访问',
                        };
                    }
                    if (existing.status === 'consumed') {
                        // 已消费的记录不能再次回滚；调用方按 alreadyReserved 处理
                        return { success: true, role: 'member', alreadyReserved: true, userId };
                    }
                    const lease = newLease();
                    await tx.testRecord.update({
                        where: { sessionId },
                        data: { status: 'reserved', ...lease },
                    });
                    return {
                        success: true,
                        role: 'member',
                        alreadyReserved: true,
                        userId,
                        leaseToken: lease.leaseToken,
                    };
                }

                // 从数据库读取最新额度与消费金额，避免 JWT 缓存滞后
                // 与 checkUsageLimit 同口径：仅按 TestRecord 计数（预占即落库），不叠加在途 session
                const [dbUser, count, lifetimeCount] = await Promise.all([
                    tx.user.findUnique({ where: { id: userId }, select: { dailyTestLimit: true, dailyTestLimitCustomized: true, membershipLevel: true, totalSpent: true, profileSyncedAt: true } }),
                    tx.testRecord.count({ where: { userId, testDate: { gte: today } } }),
                    tx.testRecord.count({ where: { userId } })
                ]);
                const quota = getMemberQuota(dbUser ? {
                    ...dbUser,
                    totalSpentKnown: Boolean(dbUser.profileSyncedAt) || dbUser.totalSpent > 0,
                } : null);
                const usedToday = count;
                const usedTotal = lifetimeCount;
                if (quota.dailyLimit != null && usedToday >= quota.dailyLimit) {
                    return {
                        success: false,
                        error: quota.dailyLimit === 0 ? ACCOUNT_DISABLED_MESSAGE : DAILY_EXHAUSTED_MESSAGE,
                        role: 'member',
                        userId,
                        ...(quota.dailyLimit === 0 ? { accountDisabled: true } : {}),
                    };
                }
                if (quota.lifetimeLimit != null && usedTotal >= quota.lifetimeLimit) {
                    const error = quota.level === 'SILVER' ? SILVER_EXHAUSTED_MESSAGE : REGULAR_EXHAUSTED_MESSAGE;
                    return { success: false, error, role: 'member', userId };
                }
                // upsert 语义：createMany + skipDuplicates 天然幂等，
                // 按实际插入行数判断是否首次预占，避免重试导致的漏计/重复计数。
                const lease = newLease();
                const created = await tx.testRecord.createMany({
                    data: {
                        userId,
                        sessionId,
                        testDate: new Date(),
                        status: 'reserved',
                        leaseToken: lease.leaseToken,
                        leaseExpiresAt: lease.leaseExpiresAt,
                    },
                    skipDuplicates: true
                });
                if (created.count === 0) {
                    // 并发兜底：createMany 0 行说明记录刚被创建，重读并校验归属后续租
                    const raced = await tx.testRecord.findUnique({
                        where: { sessionId },
                        select: { userId: true, status: true },
                    });
                    if (!raced) {
                        return { success: false, role: 'member', error: '请稍后再试。', userId };
                    }
                    if (raced.userId !== userId) {
                        return {
                            success: false,
                            role: 'member',
                            forbidden: true,
                            error: '报告会话不存在或无权访问',
                        };
                    }
                    if (raced.status === 'consumed') {
                        return { success: true, role: 'member', alreadyReserved: true, userId };
                    }
                    const racedLease = newLease();
                    await tx.testRecord.update({
                        where: { sessionId },
                        data: { status: 'reserved', ...racedLease },
                    });
                    return {
                        success: true,
                        role: 'member',
                        alreadyReserved: true,
                        userId,
                        leaseToken: racedLease.leaseToken,
                    };
                }
                return { success: true, role: 'member', userId, leaseToken: lease.leaseToken };
            });
        });
    } catch (e: unknown) {
        const err = e instanceof Error ? e : new Error(String(e));
        // P2002 = unique constraint violation — createMany skipDuplicates 下不应再触发，
        // 保留作兼容兜底：视为幂等成功，但标记 alreadyReserved，调用方不得据此回滚。
        if ((err as { code?: string }).code === 'P2002' || err.message?.includes('Unique constraint')) {
            return { success: true, role: 'member', alreadyReserved: true, userId: user.id };
        }
        console.error('Failed to reserve usage:', e);
        return { success: false, error: '请稍后再试。', role: 'member', userId: user.id };
    }
}

/**
 * 为既有预占续租（analyze 复用 face-analyze 预占时调用）。
 * 续租会生成新的 leaseToken，使先前请求的回滚 token 失效。
 */
export async function renewUsageLease(
    sessionId: string,
    userId: string
): Promise<{ success: boolean; leaseToken?: string; consumed?: boolean; forbidden?: boolean }> {
    try {
        return await withDbRetry(async () => {
            return await prisma.$transaction(async (tx) => {
                const existing = await tx.testRecord.findUnique({
                    where: { sessionId },
                    select: { userId: true, status: true },
                });
                if (!existing) return { success: false };
                if (existing.userId !== userId) return { success: false, forbidden: true };
                if (existing.status === "consumed") return { success: true, consumed: true };

                const lease = newLease();
                const updated = await tx.testRecord.updateMany({
                    where: { sessionId, userId, status: "reserved" },
                    data: { status: "reserved", ...lease },
                });
                if (updated.count === 0) return { success: false };
                return { success: true, leaseToken: lease.leaseToken };
            });
        });
    } catch (e) {
        console.error(`[renewUsageLease] Failed for session ${sessionId}:`, e);
        return { success: false };
    }
}

/**
 * 分析成功后把预占标记为已消费。
 *
 * 不按 leaseToken 过滤：任意一个并发请求成功完成分析，都必须把该 session 的额度
 * 置为 consumed；否则另一个请求续租后，成功请求的标记会落空，随后失败请求的
 * rollback 仍可能删掉已消费记录（导致少计额度）。
 */
export async function markUsageConsumed(
    sessionId: string,
    userId: string,
    leaseToken?: string
): Promise<void> {
    void leaseToken;
    try {
        await prisma.testRecord.updateMany({
            where: { sessionId, userId, status: "reserved" },
            data: { status: "consumed", leaseToken: null, leaseExpiresAt: null },
        });
    } catch (e) {
        // 标记失败只影响清理判定，不阻断已成功的分析响应
        console.error(`[markUsageConsumed] Failed for session ${sessionId}:`, e);
    }
}

/**
 * 回滚已预占的额度（用于 AI 服务不可用、图片验证失败等明确非用户原因的场景）
 *
 * 规则：
 * 1. 按 sessionId + userId + leaseToken 精确冲销：只删除本次请求持有的 reserved 租约；
 *    若同一 session 已被后续请求续租（token 变化），本次回滚不会误删。
 * 2. 天然幂等：重复调用时删除 0 行，不会重复扣减。
 * 3. 已消费（consumed）的记录永不删除，避免分析成功后额度被释放。
 */
export async function rollbackUsage(
    request: NextRequest,
    sessionId: string,
    userId?: string,
    leaseToken?: string
): Promise<boolean> {
    // 归属校验：优先使用预占时捕获的 userId。
    // 原实现重新 getSessionUser，若请求期间 SSO/本地会话过期，回滚直接失败，
    // 会留下大量“无 AI 消费但已扣次”的孤儿 TestRecord。
    const ownerId = userId ?? (await getSessionUser(request))?.id;
    if (!ownerId) return false;

    try {
        await withDbRetry(async () => {
            await prisma.$transaction(async (tx) => {
                await tx.testRecord.deleteMany({
                    where: {
                        sessionId,
                        userId: ownerId,
                        status: "reserved",
                        ...(leaseToken ? { leaseToken } : {}),
                    },
                });
            });
        });
        return true;
    } catch (e: unknown) {
        console.error(`[rollbackUsage] Failed to rollback usage for session ${sessionId}:`, e);
        return false;
    }
}

/**
 * 用户测肤用量汇总（供内部接口 / 会员面板复用）
 *
 * 统计口径：仅 TestRecord 实际落库计数（终身 + 北京时间当日），不含在途分析。
 * 与 checkUsageLimit().usage 口径一致（两者都只按 TestRecord 计），会员面板展示与预检结果不会互相打架。
 * 用户不存在（从未用过子站）且主站未传会员覆盖时 level 返回 null，quota 按 REGULAR 档计算。
 */
export interface SkinTestUsageMembershipOverride {
    /** 主站会员等级（REGULAR/SILVER/GOLD/DIAMOND）；缺省时沿用子站本地副本 */
    level?: string | null;
    /** 主站累计消费额（元）；缺省时沿用子站本地副本 */
    totalSpent?: number | null;
}

export interface SkinTestUsageSummary {
    /** 归一化后的会员档位；用户不存在时为 null */
    level: MemberLevel | null;
    totalUsed: number;
    todayUsed: number;
    quota: {
        lifetimeLimit: number | null;
        dailyLimit: number | null;
        unlimited: boolean;
    };
    /** 当前可继续测肤次数：终身剩余与今日剩余取较小值；两者都不限时为 null */
    remaining: number | null;
    /** 终身剩余次数；unlimited 时为 null */
    lifetimeRemaining: number | null;
    /** 今日剩余次数；dailyLimit 为 null 时为 null */
    dailyRemaining: number | null;
    /** 今日是否已完成手动打卡（自动测肤日记不计入） */
    todayCheckedIn: boolean;
}

export async function getSkinTestUsageSummary(
    userId: string,
    membership?: SkinTestUsageMembershipOverride
): Promise<SkinTestUsageSummary> {
    const today = startOfTodayShanghai();
    const todayDiaryDate = parseClientDate(todayKeyShanghai());
    const [user, totalUsed, todayUsed, todayDiary] = await Promise.all([
        prisma.user.findUnique({
            where: { id: userId },
            select: {
                membershipLevel: true,
                totalSpent: true,
                dailyTestLimit: true,
                dailyTestLimitCustomized: true,
                profileSyncedAt: true,
            },
        }),
        prisma.testRecord.count({ where: { userId } }),
        prisma.testRecord.count({ where: { userId, testDate: { gte: today } } }),
        todayDiaryDate
            ? prisma.diaryEntry.findUnique({
                  where: { userId_date: { userId, date: todayDiaryDate } },
                  select: { note: true, tags: true },
              })
            : Promise.resolve(null),
    ]);

    // 与自动日记接管口径一致：自动备注且无手填标签视为自动记录，不算手动打卡
    const todayCheckedIn =
        !!todayDiary &&
        (!isAutoDiaryEntry(todayDiary) || ((todayDiary.tags as unknown[] | null)?.length ?? 0) > 0);

    // 主站是会员等级/累计消费的权威来源：本地用户缺失或资料尚未同步时，
    // 用主站传入的 level/totalSpent 计算配额，避免“GOLD 用户显示 REGULAR 剩余次数”。
    const effectiveUser = user
        ? {
              ...user,
              membershipLevel: membership?.level ?? user.membershipLevel,
              totalSpent: membership?.totalSpent ?? user.totalSpent,
              totalSpentKnown: membership?.totalSpent != null
                  || Boolean(user.profileSyncedAt)
                  || user.totalSpent > 0,
          }
        : membership?.level
          ? {
                membershipLevel: membership.level,
                totalSpent: membership.totalSpent ?? 0,
                dailyTestLimit: null,
            }
          : null;

    const quota = getMemberQuota(effectiveUser);
    const lifetimeRemaining =
        quota.lifetimeLimit == null ? null : Math.max(0, quota.lifetimeLimit - totalUsed);
    const dailyRemaining =
        quota.dailyLimit == null ? null : Math.max(0, quota.dailyLimit - todayUsed);
    const bounded = [lifetimeRemaining, dailyRemaining].filter(
        (value): value is number => value !== null
    );
    return {
        level: effectiveUser ? quota.level : null,
        totalUsed,
        todayUsed,
        quota: {
            lifetimeLimit: quota.lifetimeLimit,
            dailyLimit: quota.dailyLimit,
            unlimited: quota.unlimited,
        },
        remaining: bounded.length ? Math.min(...bounded) : null,
        lifetimeRemaining,
        dailyRemaining,
        todayCheckedIn,
    };
}
