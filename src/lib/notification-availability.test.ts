import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    createSignedInternalApiHeaders: vi.fn(),
}));

vi.mock("@/lib/internal-api", () => ({
    createSignedInternalApiHeaders: mocks.createSignedInternalApiHeaders,
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import {
    loadNotificationAvailability,
    resetNotificationAvailabilityCacheForTests,
} from "@/lib/notification-availability";

const AVAILABILITY_PATH = "/api/v1/internal/wechat/notification-availability";

describe("notification availability", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-28T00:00:00.000Z"));
        resetNotificationAvailabilityCacheForTests();
        mocks.createSignedInternalApiHeaders.mockResolvedValue({ headers: { "x-test": "1" } });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        resetNotificationAvailabilityCacheForTests();
    });

    it("成功拉取主站模板可用性并缓存 5 分钟", async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                success: true,
                data: {
                    topics: {
                        report_ready: true,
                        lifecycle_day1: false,
                        lifecycle_day3: false,
                        lifecycle_day7: false,
                        season_change: false,
                        retest: true,
                    },
                },
            }),
        });
        vi.stubGlobal("fetch", fetchMock);

        const first = await loadNotificationAvailability();
        expect(first).toEqual({
            report_ready: true,
            lifecycle_day1: false,
            lifecycle_day3: false,
            lifecycle_day7: false,
            season_change: false,
            retest: true,
        });
        expect(mocks.createSignedInternalApiHeaders).toHaveBeenCalledWith(
            "advisor",
            "GET",
            AVAILABILITY_PATH,
            ""
        );

        vi.setSystemTime(new Date("2026-12-28T00:04:00.000Z"));
        const cached = await loadNotificationAvailability();
        expect(cached).toEqual(first);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("无已知缓存且主站不可达时返回 null（由调用方按不可用处理）", async () => {
        const fetchMock = vi.fn().mockRejectedValue(new Error("timeout"));
        vi.stubGlobal("fetch", fetchMock);

        await expect(loadNotificationAvailability()).resolves.toBeNull();
        // 失败冷却期内不再重复请求主站
        await expect(loadNotificationAvailability()).resolves.toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("缓存过期后主站失败时沿用上次已知结果", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    success: true,
                    data: { topics: { report_ready: true, retest: true } },
                }),
            })
            .mockResolvedValueOnce({ ok: false, status: 503 });
        vi.stubGlobal("fetch", fetchMock);

        const initial = await loadNotificationAvailability();
        expect(initial).toEqual({ report_ready: true, retest: true });

        vi.setSystemTime(new Date("2026-12-28T00:06:00.000Z"));
        const stale = await loadNotificationAvailability();
        expect(stale).toEqual(initial);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("内部签名不可用时返回 null 且不请求主站", async () => {
        mocks.createSignedInternalApiHeaders.mockResolvedValue(null);
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        await expect(loadNotificationAvailability()).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
