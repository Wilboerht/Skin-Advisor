import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    updateMany: vi.fn(),
    updateUser: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        $transaction: mocks.transaction,
        refreshToken: { updateMany: mocks.updateMany },
    },
}));

import { revokeAllLocalSessionsAndInvalidateAccess, revokeLocalSessionBySid } from "./auth";

beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateMany.mockResolvedValue({ count: 3 });
    mocks.updateUser.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({
        refreshToken: { updateMany: mocks.updateMany },
        user: { updateMany: mocks.updateUser },
    }));
});

describe("local session revocation", () => {
    it("全局撤销同时递增 tokenVersion", async () => {
        await expect(revokeAllLocalSessionsAndInvalidateAccess("user-1")).resolves.toBe(3);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: { userId: "user-1", revokedAt: null },
            data: { revokedAt: expect.any(Date) },
        });
        expect(mocks.updateUser).toHaveBeenCalledWith({
            where: { id: "user-1" },
            data: { tokenVersion: { increment: 1 } },
        });
    });

    it("sid 撤销不修改其他会话的 tokenVersion", async () => {
        await expect(revokeLocalSessionBySid("user-1", "sid-1")).resolves.toBe(3);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: { userId: "user-1", oauthSessionId: "sid-1", revokedAt: null },
            data: { revokedAt: expect.any(Date) },
        });
        expect(mocks.updateUser).not.toHaveBeenCalled();
    });
});
