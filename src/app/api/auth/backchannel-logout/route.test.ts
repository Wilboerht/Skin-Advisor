import { beforeEach, describe, expect, it, vi } from "vitest";

type TestConfig = {
    onLogout: (payload: { sub?: string; sid?: string }) => Promise<void>;
    jtiStore: {
        addIfAbsent: (key: string, ttlSeconds: number) => Promise<boolean>;
    };
};

const mocks = vi.hoisted(() => ({
    config: undefined as unknown as TestConfig,
    revokeSid: vi.fn(),
    revokeAll: vi.fn(),
    consumeOnce: vi.fn(),
    exists: vi.fn(),
    release: vi.fn(),
}));

vi.mock("@nihplod/sso-sdk/next", () => ({
    createBackchannelLogoutRouteHandler: (config: TestConfig) => {
        mocks.config = config;
        return vi.fn();
    },
}));
vi.mock("@/lib/auth", () => ({
    revokeLocalSessionBySid: mocks.revokeSid,
    revokeAllLocalSessionsAndInvalidateAccess: mocks.revokeAll,
}));
vi.mock("@/lib/sso-config", () => ({ SSO_INSECURE_LOCAL_DEV: false }));
vi.mock("@/lib/distributed-state", () => ({
    consumeOnce: mocks.consumeOnce,
    exists: mocks.exists,
    release: mocks.release,
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import "./route";

beforeEach(() => {
    vi.clearAllMocks();
    mocks.revokeSid.mockResolvedValue(1);
    mocks.revokeAll.mockResolvedValue(3);
    mocks.consumeOnce.mockResolvedValue(true);
});

describe("backchannel logout scoping", () => {
    it("sid 通知只撤销对应会话", async () => {
        await mocks.config.onLogout({ sub: "user-1", sid: "sid-1" });
        expect(mocks.revokeSid).toHaveBeenCalledWith("user-1", "sid-1");
        expect(mocks.revokeAll).not.toHaveBeenCalled();
    });

    it("sub-only 通知撤销全部并使 access 失效", async () => {
        await mocks.config.onLogout({ sub: "user-1" });
        expect(mocks.revokeAll).toHaveBeenCalledWith("user-1");
        expect(mocks.revokeSid).not.toHaveBeenCalled();
    });

    it("JTI 防重放使用共享原子存储", async () => {
        await expect(mocks.config.jtiStore.addIfAbsent("issuer:jti", 360)).resolves.toBe(true);
        expect(mocks.consumeOnce).toHaveBeenCalledWith("backchannel-logout-jti", "issuer:jti", 360000);
    });
});
