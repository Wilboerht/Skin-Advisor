/**
 * 本地开发预览账号（仅 NODE_ENV !== "production" 生效）。
 *
 * 用途：本地没有主站 SSO 会话时，通过 `/api/dev/login` 一键登录一个本地测试账号，
 * 用于查看登录态页面（个人信息/护肤档案/会员中心/积分商城等）的视觉效果。
 * 登录后依赖主站 OAuth 的会员/积分接口会返回演示数据，避免被踢回主站登录。
 */

export const DEV_PREVIEW_USER_ID = "dev-preview-user";
export const DEV_PREVIEW_PHONE = "18700000000";
export const DEV_PREVIEW_NAME = "开发测试账号";

export function isDevPreviewEnabled(): boolean {
    return process.env.NODE_ENV !== "production";
}

export function isDevPreviewUserId(userId?: string | null): boolean {
    return isDevPreviewEnabled() && userId === DEV_PREVIEW_USER_ID;
}

export function isDevPreviewUser(user?: { id?: string | null } | null): boolean {
    return Boolean(user && isDevPreviewUserId(user.id));
}

interface DevMembershipUser {
    id: string;
    phone?: string | null;
    name?: string | null;
    membershipLevel?: string | null;
    totalSpent?: number | null;
}

interface DevLevel {
    level: string;
    name: string;
    minSpent: number;
    benefits: { title: string; desc: string }[];
}

const DEV_LEVELS: DevLevel[] = [
    {
        level: "REGULAR",
        name: "普通会员",
        minSpent: 0,
        benefits: [
            { title: "测肤体验", desc: "每月 10 次 AI 测肤分析" },
            { title: "肌肤档案留存", desc: "完整报告保留最近 10 份、最长 365 天；脱敏统计摘要最长 3 年" },
            { title: "积分兑礼", desc: "打卡与测肤积分可兑换品牌好礼" },
        ],
    },
    {
        level: "SILVER",
        name: "银卡会员",
        minSpent: 1000,
        benefits: [
            { title: "测肤体验", desc: "每月 AI 测肤额度 + 银卡加赠" },
            { title: "测肤加赠", desc: "累计消费每满 1000 元加赠 20 次测肤" },
            { title: "肌肤档案留存", desc: "完整报告保留最近 10 份、最长 365 天；脱敏统计摘要最长 3 年" },
            { title: "积分兑礼", desc: "打卡与测肤积分可兑换品牌好礼" },
        ],
    },
    {
        level: "GOLD",
        name: "金卡会员",
        minSpent: 5000,
        benefits: [
            { title: "测肤体验", desc: "每月 AI 测肤额度 + 金卡加赠" },
            { title: "测肤加赠", desc: "累计消费每满 1000 元加赠 20 次测肤" },
            { title: "专属 AI 护肤顾问", desc: "一对一肤质解析与护肤方案建议" },
            { title: "肌肤档案留存", desc: "完整报告保留最近 10 份、最长 365 天；脱敏统计摘要最长 3 年" },
            { title: "积分兑礼", desc: "打卡与测肤积分可兑换品牌好礼" },
        ],
    },
    {
        level: "DIAMOND",
        name: "钻石卡会员",
        minSpent: 20000,
        benefits: [
            { title: "不限次测肤", desc: "全年不限次 AI 测肤分析" },
            { title: "专属 AI 护肤顾问", desc: "一对一肤质解析与护肤方案建议" },
            { title: "生日礼遇", desc: "生日当月专属礼遇与积分加赠" },
            { title: "肌肤档案留存", desc: "完整报告保留最近 10 份、最长 365 天；脱敏统计摘要最长 3 年" },
            { title: "积分兑礼", desc: "打卡与测肤积分可兑换品牌好礼" },
        ],
    },
];

export function buildDevMembership(user: DevMembershipUser) {
    const levelKey = DEV_LEVELS.some((item) => item.level === user.membershipLevel)
        ? (user.membershipLevel as string)
        : "GOLD";
    const totalSpent = typeof user.totalSpent === "number" ? user.totalSpent : 8800;
    const currentLevel = DEV_LEVELS.find((item) => item.level === levelKey) ?? DEV_LEVELS[2];
    const nextLevelRaw = DEV_LEVELS.find((item) => item.minSpent > totalSpent) ?? null;
    const nextLevel = nextLevelRaw
        ? {
              name: nextLevelRaw.name,
              spentNeeded: Math.max(0, nextLevelRaw.minSpent - totalSpent),
              progress: Math.max(
                  0,
                  Math.min(
                      100,
                      Math.round(
                          ((totalSpent - currentLevel.minSpent) /
                              Math.max(1, nextLevelRaw.minSpent - currentLevel.minSpent)) *
                              100,
                      ),
                  ),
              ),
          }
        : null;
    return {
        membershipLevel: currentLevel.level,
        memberId: "88001234",
        totalSpent,
        currentLevel,
        nextLevel,
        allLevels: DEV_LEVELS,
    };
}

export function buildDevPointsOverview() {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    return {
        success: true,
        data: {
            available: 2680,
            frozen: 0,
            nextReleaseAt: null,
            expiringSoon: {
                points: 120,
                date: new Date(now + 12 * day).toISOString(),
            },
            recent: [
                {
                    id: "dev-points-1",
                    type: "CHECKIN",
                    amount: 120,
                    remaining: 120,
                    note: "每日打卡",
                    expiresAt: new Date(now + 12 * day).toISOString(),
                    createdAt: new Date(now - 1 * day).toISOString(),
                },
                {
                    id: "dev-points-2",
                    type: "CONSUME",
                    amount: 30,
                    remaining: 0,
                    note: "官方渠道消费",
                    expiresAt: null,
                    createdAt: new Date(now - 3 * day).toISOString(),
                },
                {
                    id: "dev-points-3",
                    type: "REDEEM",
                    amount: -800,
                    remaining: null,
                    note: "兑换礼品",
                    expiresAt: null,
                    createdAt: new Date(now - 6 * day).toISOString(),
                },
            ],
        },
    };
}

const DEV_GIFT_IMAGE = "/images/gift-package.webp";

function devGiftDetail(id: string, name: string, priceYuan: number) {
    return {
        id,
        name,
        nameEn: "NIHPLOD Gift",
        slug: id,
        description: `${name}（本地演示礼品数据）`,
        price: priceYuan,
        images: [{ url: DEV_GIFT_IMAGE, alt: name }],
        category: { name: "积分好礼" },
        benefits: [],
    };
}

export function buildDevGifts() {
    const available = 2680;
    const items = [
        { id: "dev-gift-1", name: "肌智派定制帆布袋", description: "轻便耐用，日常通勤好搭档", priceYuan: 129, cost: 1200 },
        { id: "dev-gift-2", name: "NIHPLOD 旅行装护肤三件套", description: "洁面 + 精华 + 面霜，出行随行装", priceYuan: 299, cost: 2600 },
        { id: "dev-gift-3", name: "品牌香氛护手霜", description: "清润不黏腻，随身呵护双手", priceYuan: 89, cost: 800 },
        { id: "dev-gift-4", name: "限定礼盒套装", description: "节日限定礼盒，积分尊享兑换", priceYuan: 599, cost: 5200 },
    ];
    return {
        success: true,
        data: {
            membershipLevel: "GOLD",
            redeemRate: 100,
            available,
            gifts: items.map((item) => ({
                ...item,
                image: DEV_GIFT_IMAGE,
                affordable: item.cost <= available,
                detail: devGiftDetail(item.id, item.name, item.priceYuan),
            })),
        },
    };
}

export function buildDevAddresses() {
    return {
        success: true,
        data: {
            addresses: [
                {
                    id: "dev-address-1",
                    recipient: "开发测试",
                    phone: "187****0000",
                    region: "上海市 浦东新区",
                    detail: "世纪大道 100 号",
                    isDefault: true,
                },
            ],
        },
    };
}

export interface DevSpentApplication {
    id: string;
    channel: string;
    orderNo: string;
    dealerName: string | null;
    amountClaimed: number | null;
    purchasedAt: string | null;
    images: string[];
    note: string | null;
    status: "PENDING" | "APPROVED" | "REJECTED";
    reviewAmount: number | null;
    reviewNote: string | null;
    createdAt: string;
    reviewedAt: string | null;
}

const nowMs = Date.now();
let devSpentApplications: DevSpentApplication[] = [
    {
        id: "dev-spent-1",
        channel: "TMALL",
        orderNo: "TB202612180001",
        dealerName: null,
        amountClaimed: 680,
        purchasedAt: "2026-12-10T00:00:00.000Z",
        images: ["dev-receipt-1"],
        note: "双十二活动下单",
        status: "PENDING",
        reviewAmount: null,
        reviewNote: null,
        createdAt: new Date(nowMs - 2 * 24 * 60 * 60 * 1000).toISOString(),
        reviewedAt: null,
    },
    {
        id: "dev-spent-2",
        channel: "XIAOHONGSHU",
        orderNo: "XHS202611250078",
        dealerName: null,
        amountClaimed: 1280,
        purchasedAt: "2026-11-20T00:00:00.000Z",
        images: ["dev-receipt-1"],
        note: "小红书官号直播下单",
        status: "APPROVED",
        reviewAmount: 1280,
        reviewNote: "审核通过，已计入累计消费",
        createdAt: new Date(nowMs - 12 * 24 * 60 * 60 * 1000).toISOString(),
        reviewedAt: new Date(nowMs - 11 * 24 * 60 * 60 * 1000).toISOString(),
    },
    {
        id: "dev-spent-3",
        channel: "DOUYIN",
        orderNo: "DY202610300012",
        dealerName: null,
        amountClaimed: 399,
        purchasedAt: "2026-10-30T00:00:00.000Z",
        images: [],
        note: null,
        status: "REJECTED",
        reviewAmount: null,
        reviewNote: "订单号与截图不一致，请补充凭证",
        createdAt: new Date(nowMs - 25 * 24 * 60 * 60 * 1000).toISOString(),
        reviewedAt: new Date(nowMs - 24 * 24 * 60 * 60 * 1000).toISOString(),
    },
];

export function buildDevSpentApplications() {
    return { success: true, data: { applications: devSpentApplications } };
}

export function addDevSpentApplication(input: {
    channel?: string;
    orderNo?: string;
    dealerName?: string;
    amountClaimed?: number;
    purchasedAt?: string;
    images?: string[];
    note?: string;
}) {
    const item: DevSpentApplication = {
        id: `dev-spent-${Date.now().toString(36)}`,
        channel: input.channel || "OTHER",
        orderNo: input.orderNo || "DEV-ORDER",
        dealerName: input.dealerName ?? null,
        amountClaimed: typeof input.amountClaimed === "number" ? input.amountClaimed : null,
        purchasedAt: input.purchasedAt ?? null,
        images: Array.isArray(input.images) ? input.images : [],
        note: input.note ?? null,
        status: "PENDING",
        reviewAmount: null,
        reviewNote: null,
        createdAt: new Date().toISOString(),
        reviewedAt: null,
    };
    devSpentApplications = [item, ...devSpentApplications];
    return { success: true, data: { application: item } };
}

export function buildDevRedemptions() {
    const now = Date.now();
    return {
        success: true,
        data: {
            redemptions: [
                {
                    id: "dev-redemption-1",
                    productName: "肌智派定制帆布袋",
                    priceYuan: 129,
                    points: 1200,
                    status: "FULFILLED",
                    recipient: "开发测试",
                    phone: "187****0000",
                    address: "上海市 浦东新区 世纪大道 100 号",
                    carrier: "顺丰速运",
                    waybillNo: null,
                    fulfilledAt: new Date(now - 4 * 24 * 60 * 60 * 1000).toISOString(),
                    createdAt: new Date(now - 6 * 24 * 60 * 60 * 1000).toISOString(),
                },
            ],
            hasMore: false,
            total: 1,
        },
    };
}
