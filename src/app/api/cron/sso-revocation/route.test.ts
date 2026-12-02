import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
    retry: vi.fn(),
    error: vi.fn(),
}));

vi.mock("@/lib/sso-revocation", () => ({ retrySsoRevocationTasks: mocks.retry }));
vi.mock("@/lib/logger", () => ({
    logger: { error: mocks.error, warn: vi.fn(), info: vi.fn() },
}));

import { GET } from "./route";

beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "cron-secret";
});

function request() {
    return new NextRequest("http://localhost/api/cron/sso-revocation", {
        headers: { authorization: "Bearer cron-secret" },
    });
}

describe("SSO revocation cron", () => {
    it("存在失败任务时返回 503 和监控指标", async () => {
        mocks.retry.mockResolvedValue({
            revoked: 1,
            failed: 2,
            expired: 0,
            remaining: 3,
            maxAttempts: 4,
            permanentFailures: 1,
            oldestRetryAt: "2026-12-01T00:00:00.000Z",
        });
        const response = await GET(request());
        expect(response.status).toBe(503);
        await expect(response.json()).resolves.toMatchObject({
            success: false,
            deferred: true,
            stats: { failed: 2, remaining: 3, permanentFailures: 1 },
        });
        expect(mocks.error).toHaveBeenCalled();
    });

    it("仅有待后续处理任务时不误报失败", async () => {
        mocks.retry.mockResolvedValue({
            revoked: 5,
            failed: 0,
            expired: 0,
            remaining: 2,
            maxAttempts: 0,
            permanentFailures: 0,
            oldestRetryAt: null,
        });
        const response = await GET(request());
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({ success: true, deferred: true });
    });
});
