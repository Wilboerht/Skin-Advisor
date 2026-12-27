import { describe, expect, it, vi, beforeEach } from "vitest";

const mockGetConsentState = vi.fn();
const mockConsentCount = vi.fn();
vi.mock("@/lib/consent", () => ({
    getConsentState: (...args: unknown[]) => mockGetConsentState(...args),
}));
vi.mock("@/lib/prisma", () => ({
    default: { consentRecord: { count: (...args: unknown[]) => mockConsentCount(...args) } },
}));
vi.mock("@/lib/api-response", () => ({
    apiError: (code: string, message: string, status: number) => ({
        status,
        body: { success: false, error: { code, message } },
    }),
}));

import { enforceDataConsent, USER_DATA_CONSENT_SCOPES } from "./consent-guard";

function state(granted: string[], missing: string[]) {
    return {
        version: "2026-11-19",
        granted,
        missing,
        versions: {},
        contentHashes: { privacy: null, terms: null },
    };
}

describe("enforceDataConsent", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        delete process.env.CONSENT_ENFORCEMENT_ENABLED;
    });

    it("已同意隐私/条款/面部/健康时放行", async () => {
        mockGetConsentState.mockResolvedValue(state([...USER_DATA_CONSENT_SCOPES], []));
        const result = await enforceDataConsent("user-1");
        expect(result).toBeNull();
        expect(mockGetConsentState).toHaveBeenCalledWith("user-1");
    });

    it("缺失任一范围返回 403 CONSENT_REQUIRED", async () => {
        mockGetConsentState.mockResolvedValue(state(["privacy", "terms"], ["face", "health"]));
        mockConsentCount.mockResolvedValue(1);
        const result = (await enforceDataConsent("user-1")) as unknown as {
            status: number;
            body: { success: boolean; error: { code: string } };
        };
        expect(result.status).toBe(403);
        expect(result.body.success).toBe(false);
        expect(result.body.error.code).toBe("CONSENT_REQUIRED");
    });

    it("旧版兼容：仅缺 face/health 且从未有记录时放行历史数据读取", async () => {
        mockGetConsentState.mockResolvedValue(state(["privacy", "terms"], ["face", "health"]));
        mockConsentCount.mockResolvedValue(0);
        expect(await enforceDataConsent("legacy-user")).toBeNull();
        expect(mockConsentCount).toHaveBeenCalledWith({
            where: { userId: "legacy-user", scope: { in: ["face", "health"] } },
        });
    });

    it("明确撤回 face/health（存在 ConsentRecord）仍拒绝", async () => {
        mockGetConsentState.mockResolvedValue(state(["privacy", "terms"], ["face", "health"]));
        mockConsentCount.mockResolvedValue(2);
        const result = (await enforceDataConsent("revoked-user")) as unknown as { status: number };
        expect(result.status).toBe(403);
    });

    it("依赖异常返回 503 而不是误判未同意", async () => {
        mockGetConsentState.mockRejectedValue(new Error("db down"));
        const result = (await enforceDataConsent("user-1")) as unknown as { status: number };
        expect(result.status).toBe(503);
    });

    it("不做进程内缓存：撤回后下一次请求立即重新校验并拒绝", async () => {
        mockGetConsentState
            .mockResolvedValueOnce(state([...USER_DATA_CONSENT_SCOPES], []))
            .mockResolvedValueOnce(state(["privacy", "terms"], ["face", "health"]));
        mockConsentCount.mockResolvedValue(1);
        expect(await enforceDataConsent("user-1")).toBeNull();
        const denied = (await enforceDataConsent("user-1")) as unknown as { status: number };
        expect(denied.status).toBe(403);
        expect(mockGetConsentState).toHaveBeenCalledTimes(2);
    });

    it("CONSENT_ENFORCEMENT_ENABLED=false 可紧急回滚", async () => {
        process.env.CONSENT_ENFORCEMENT_ENABLED = "false";
        const result = await enforceDataConsent("user-1");
        expect(result).toBeNull();
        expect(mockGetConsentState).not.toHaveBeenCalled();
    });
});
