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
});
