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
    it("仅返回两个核心服务通知且默认开启", async () => {
        const res = await GET(request("GET"));
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(body.preferences).toHaveLength(2);
        expect(body.preferences.map((item: { topic: string }) => item.topic)).toEqual([
            "report_ready",
            "retest",
        ]);
        for (const item of body.preferences) {
            expect(item.enabled).toBe(true);
            expect(item.available).toBe(true);
        }
    });

    it("保存用户偏好并返回更新结果", async () => {
        mocks.preferenceFindMany.mockResolvedValue([{ topic: "retest", enabled: true }]);
        const res = await PUT(request("PUT", {
            preferences: [{ topic: "retest", enabled: true }],
        }));
        expect(res.status).toBe(200);
        expect(mocks.preferenceUpsert).toHaveBeenCalledWith({
            where: { userId_topic: { userId: "user-1", topic: "retest" } },
            create: { userId: "user-1", topic: "retest", enabled: true },
            update: { enabled: true },
        });
        const body = await res.json();
        expect(body.preferences.find((item: { topic: string }) => item.topic === "retest").enabled).toBe(true);
    });

    it("拒绝已停用的生命周期或换季主题", async () => {
        for (const topic of ["lifecycle_day1", "lifecycle_day3", "lifecycle_day7", "season_change"]) {
            const res = await PUT(request("PUT", {
                preferences: [{ topic, enabled: true }],
            }));
            expect(res.status).toBe(400);
        }
        expect(mocks.transaction).not.toHaveBeenCalled();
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
            retest: false,
        });
        mocks.preferenceFindMany.mockResolvedValue([{ topic: "retest", enabled: true }]);

        const getRes = await GET(request("GET"));
        const getBody = await getRes.json();
        const retest = getBody.preferences.find((item: { topic: string }) => item.topic === "retest");
        expect(getBody.availabilityKnown).toBe(true);
        expect(retest.available).toBe(false);
        expect(retest.enabled).toBe(false);
        expect(retest.unavailableReason).toBe("该通知渠道暂未开通");

        const putRes = await PUT(request("PUT", {
            preferences: [{ topic: "retest", enabled: true }],
        }));
        expect(putRes.status).toBe(200);
        expect(mocks.preferenceUpsert).toHaveBeenCalledWith({
            where: { userId_topic: { userId: "user-1", topic: "retest" } },
            create: { userId: "user-1", topic: "retest", enabled: false },
            update: { enabled: false },
        });
    });

    it("无法确认主站可用性时全部按不可用展示，且拒绝保存", async () => {
        mocks.loadAvailability.mockResolvedValue(null);

        const getRes = await GET(request("GET"));
        const getBody = await getRes.json();
        expect(getRes.status).toBe(200);
        expect(getBody.availabilityKnown).toBe(false);
        expect(getBody.preferences).toHaveLength(2);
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
