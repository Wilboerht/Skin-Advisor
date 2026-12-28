import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, PUT } from "../notifications/route";

const mocks = vi.hoisted(() => ({
    getSessionUser: vi.fn(),
    isDisabled: vi.fn(),
    rateLimit: vi.fn(),
    preferenceFindMany: vi.fn(),
    preferenceUpsert: vi.fn(),
    transaction: vi.fn(),
    loadAvailability: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        notificationPreference: {
            findMany: mocks.preferenceFindMany,
            upsert: mocks.preferenceUpsert,
        },
        $transaction: mocks.transaction,
    },
}));
vi.mock("@/lib/sso-auth", () => ({
    getSessionUser: mocks.getSessionUser,
    isSubsiteAccountDisabled: mocks.isDisabled,
}));
vi.mock("@/lib/ratelimit", () => ({
    rateLimit: mocks.rateLimit,
    getClientIP: () => "127.0.0.1",
}));
vi.mock("@/lib/notification-availability", () => ({
    loadNotificationAvailability: mocks.loadAvailability,
}));

const ALL_AVAILABLE = {
    report_ready: true,
    lifecycle_day1: true,
    lifecycle_day3: true,
    lifecycle_day7: true,
    season_change: true,
    retest: true,
};

function request(method: "GET" | "PUT", body?: unknown) {
    return new NextRequest("https://smart.example.com/api/account/notifications", {
        method,
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSessionUser.mockResolvedValue({ id: "user-1", role: "user" });
    mocks.isDisabled.mockResolvedValue(false);
    mocks.rateLimit.mockResolvedValue({ success: true });
    mocks.preferenceFindMany.mockResolvedValue([]);
    mocks.preferenceUpsert.mockResolvedValue({});
    mocks.transaction.mockImplementation((operations: unknown[]) => Promise.all(operations));
    mocks.loadAvailability.mockResolvedValue(ALL_AVAILABLE);
});

describe("account notification preferences", () => {
    it("返回默认通知偏好，营销类型默认关闭", async () => {
        const res = await GET(request("GET"));
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(body.preferences).toHaveLength(6);
        expect(body.preferences.find((item: { topic: string }) => item.topic === "lifecycle_day3").enabled).toBe(false);
        expect(body.preferences.find((item: { topic: string }) => item.topic === "season_change").enabled).toBe(false);
    });

    it("保存用户偏好并返回更新结果", async () => {
        mocks.preferenceFindMany.mockResolvedValue([{ topic: "lifecycle_day3", enabled: true }]);
        const res = await PUT(request("PUT", {
            preferences: [{ topic: "lifecycle_day3", enabled: true }],
        }));
        expect(res.status).toBe(200);
        expect(mocks.preferenceUpsert).toHaveBeenCalledWith({
            where: { userId_topic: { userId: "user-1", topic: "lifecycle_day3" } },
            create: { userId: "user-1", topic: "lifecycle_day3", enabled: true },
            update: { enabled: true },
        });
        const body = await res.json();
        expect(body.preferences.find((item: { topic: string }) => item.topic === "lifecycle_day3").enabled).toBe(true);
    });

    it("拒绝无效主题", async () => {
        const res = await PUT(request("PUT", {
            preferences: [{ topic: "unknown", enabled: true }],
        }));
        expect(res.status).toBe(400);
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("未登录返回 401", async () => {
        mocks.getSessionUser.mockResolvedValue(null);
        expect((await GET(request("GET"))).status).toBe(401);
    });

    it("主站未配置模板的主题返回不可用，并强制保持关闭", async () => {
        mocks.loadAvailability.mockResolvedValue({
            ...ALL_AVAILABLE,
            lifecycle_day1: false,
            season_change: false,
        });
        mocks.preferenceFindMany.mockResolvedValue([{ topic: "lifecycle_day1", enabled: true }]);

        const getRes = await GET(request("GET"));
        const getBody = await getRes.json();
        const day1 = getBody.preferences.find((item: { topic: string }) => item.topic === "lifecycle_day1");
        expect(getBody.availabilityKnown).toBe(true);
        expect(day1.available).toBe(false);
        expect(day1.enabled).toBe(false);
        expect(day1.unavailableReason).toBe("该通知渠道暂未开通");

        const putRes = await PUT(request("PUT", {
            preferences: [{ topic: "lifecycle_day1", enabled: true }],
        }));
        expect(putRes.status).toBe(200);
        expect(mocks.preferenceUpsert).toHaveBeenCalledWith({
            where: { userId_topic: { userId: "user-1", topic: "lifecycle_day1" } },
            create: { userId: "user-1", topic: "lifecycle_day1", enabled: false },
            update: { enabled: false },
        });
    });

    it("无法确认主站可用性时全部按不可用展示，且拒绝保存", async () => {
        mocks.loadAvailability.mockResolvedValue(null);

        const getRes = await GET(request("GET"));
        const getBody = await getRes.json();
        expect(getRes.status).toBe(200);
        expect(getBody.availabilityKnown).toBe(false);
        expect(getBody.preferences).toHaveLength(6);
        for (const item of getBody.preferences) {
            expect(item.available).toBe(false);
            expect(item.enabled).toBe(false);
            expect(item.unavailableReason).toBe("暂时无法确认通知渠道状态，请稍后重试");
        }

        const putRes = await PUT(request("PUT", {
            preferences: [{ topic: "report_ready", enabled: true }],
        }));
        expect(putRes.status).toBe(503);
        expect(mocks.transaction).not.toHaveBeenCalled();
    });
});
