import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    upsert: vi.fn(),
    findUnique: vi.fn(),
    deleteMany: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
    default: {
        setting: {
            upsert: mocks.upsert,
            findUnique: mocks.findUnique,
            deleteMany: mocks.deleteMany,
        },
    },
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { clearPendingPhone, getPendingPhone, storePendingPhone } from "./pending-phone-sync";

const USER = "user-1";
const PHONE = "13800138000";

beforeEach(() => {
    vi.clearAllMocks();
    process.env.JWT_SECRET = "test-jwt-secret-at-least-32-characters-long";
    mocks.upsert.mockResolvedValue({});
    mocks.findUnique.mockResolvedValue(null);
    mocks.deleteMany.mockResolvedValue({ count: 1 });
});

describe("pending-phone-sync", () => {
    it("暂存手机号使用密文，Setting JSON 不含明文手机号", async () => {
        await storePendingPhone(USER, PHONE);
        const call = mocks.upsert.mock.calls[0][0] as {
            create: { value: { encrypted?: string; phone?: string } };
        };
        expect(call.create.value.phone).toBeUndefined();
        expect(typeof call.create.value.encrypted).toBe("string");
        expect(JSON.stringify(call.create.value)).not.toContain(PHONE);
        expect(call.create.value.encrypted).toMatch(/^enc:v1:/);
    });

    it("读取时解密还原手机号", async () => {
        await storePendingPhone(USER, PHONE);
        const saved = (mocks.upsert.mock.calls[0][0] as {
            create: { value: { encrypted: string } };
        }).create.value;
        mocks.findUnique.mockResolvedValue({ key: `pending_phone_sync:${USER}`, value: saved });
        expect(await getPendingPhone(USER)).toBe(PHONE);
    });

    it("兼容旧明文暂存行并原地加密迁移", async () => {
        mocks.findUnique.mockResolvedValue({
            key: `pending_phone_sync:${USER}`,
            value: { phone: PHONE },
        });
        expect(await getPendingPhone(USER)).toBe(PHONE);
        expect(mocks.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { key: `pending_phone_sync:${USER}` },
                update: expect.objectContaining({
                    value: expect.objectContaining({
                        encrypted: expect.stringMatching(/^enc:v1:/),
                    }),
                }),
            })
        );
    });

    it("密文被篡改/密钥不匹配返回 null", async () => {
        mocks.findUnique.mockResolvedValue({
            key: `pending_phone_sync:${USER}`,
            value: { encrypted: "enc:v1:tampered.invalid.value" },
        });
        expect(await getPendingPhone(USER)).toBeNull();
    });

    it("缺少 JWT_SECRET 时拒绝落库明文", async () => {
        delete process.env.JWT_SECRET;
        await storePendingPhone(USER, PHONE);
        expect(mocks.upsert).not.toHaveBeenCalled();
    });

    it("清理会删除整个暂存 key", async () => {
        await clearPendingPhone(USER);
        expect(mocks.deleteMany).toHaveBeenCalledWith({
            where: { key: `pending_phone_sync:${USER}` },
        });
    });
});
