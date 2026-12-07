import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    findUser: vi.fn(),
    findToken: vi.fn(),
    updateMany: vi.fn(),
    create: vi.fn(),
    updateUser: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        $transaction: mocks.transaction,
        user: { findUnique: mocks.findUser },
        refreshToken: {
            findFirst: mocks.findToken,
            updateMany: mocks.updateMany,
            create: mocks.create,
        },
    },
}));

import { rotateLocalSession, signRefreshToken } from "./auth";

beforeEach(() => {
    vi.clearAllMocks();
    process.env.JWT_SECRET = "test-jwt-secret-must-be-at-least-32-characters-long";
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({
        user: { findUnique: mocks.findUser, update: mocks.updateUser },
        refreshToken: {
            findFirst: mocks.findToken,
            updateMany: mocks.updateMany,
            create: mocks.create,
        },
    }));
    mocks.findToken.mockResolvedValue(null);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.create.mockResolvedValue({});
    mocks.updateUser.mockResolvedValue({});
    mocks.findUser.mockResolvedValue({
        id: "user-1",
        email: null,
        phoneNumber: null,
        name: "User",
        avatarUrl: null,
        gender: null,
        role: "user",
        tokenVersion: 0,
        dailyTestLimit: 10,
        membershipLevel: null,
        totalSpent: 0,
    });
});

describe("rotateLocalSession", () => {
    it("在事务内消费旧令牌并保存新令牌", async () => {
        const token = await signRefreshToken({ sub: "user-1", tokenVersion: 0 });
        const rotated = await rotateLocalSession(token);
        expect(rotated).not.toBeNull();
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: expect.objectContaining({
                userId: "user-1",
                revokedAt: null,
                token: expect.any(String),
                expiresAt: { gt: expect.any(Date) },
            }),
            data: {
                revokedAt: expect.any(Date),
                familyId: expect.any(String),
            },
        });
        expect(mocks.create).toHaveBeenCalledWith({
            data: expect.objectContaining({ userId: "user-1", token: expect.any(String) }),
        });
    });

    it("轮换保留 oauthSessionId", async () => {
        const token = await signRefreshToken({ sub: "user-1", tokenVersion: 0, oauthSessionId: "sid-1" });
        const rotated = await rotateLocalSession(token);
        expect(rotated).not.toBeNull();
        expect(mocks.create).toHaveBeenCalledWith({
            data: expect.objectContaining({ oauthSessionId: "sid-1" }),
        });
    });

    it("旧令牌已被消费时拒绝重放且不再签发", async () => {
        mocks.updateMany.mockResolvedValue({ count: 0 });
        const token = await signRefreshToken({ sub: "user-1", tokenVersion: 0 });
        await expect(rotateLocalSession(token)).resolves.toBeNull();
        expect(mocks.create).not.toHaveBeenCalled();
        expect(mocks.findUser).not.toHaveBeenCalled();
    });

    it("并发/重试在宽限期内重复提交旧令牌时返回同一次轮换结果", async () => {
        const token = await signRefreshToken({ sub: "user-1", tokenVersion: 0 });
        const first = await rotateLocalSession(token);
        const second = await rotateLocalSession(token);

        expect(first).not.toBeNull();
        expect(second).not.toBeNull();
        expect(second?.issued.refreshToken).toBe(first?.issued.refreshToken);
        expect(mocks.create).toHaveBeenCalledTimes(1);
    });

    it("超过宽限期后重放已撤销令牌只吊销同一 token family", async () => {
        mocks.updateMany.mockResolvedValueOnce({ count: 0 });
        mocks.findToken.mockResolvedValue({
            revokedAt: new Date(),
            familyId: "family-1",
            oauthSessionId: "sid-1",
        });
        const token = await signRefreshToken({ sub: "user-1", tokenVersion: 0 });

        await expect(rotateLocalSession(token)).resolves.toBeNull();

        expect(mocks.updateMany).toHaveBeenLastCalledWith({
            where: { userId: "user-1", familyId: "family-1", revokedAt: null },
            data: { revokedAt: expect.any(Date) },
        });
        // 不能递增 tokenVersion：那会误伤同一用户之后重新登录的新 family
        expect(mocks.updateUser).not.toHaveBeenCalled();
        expect(mocks.create).not.toHaveBeenCalled();
    });
});
