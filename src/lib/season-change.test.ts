import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    queryRaw: vi.fn(),
    loadAvailability: vi.fn(),
    enqueueBatch: vi.fn(),
    loggerInfo: vi.fn(),
    loggerWarn: vi.fn(),
    loggerError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: { $queryRaw: mocks.queryRaw },
}));
vi.mock("@/lib/notification-availability", () => ({
    loadNotificationAvailability: mocks.loadAvailability,
}));
vi.mock("@/lib/notifications", () => ({
    enqueueNotificationBatch: mocks.enqueueBatch,
}));
vi.mock("@/lib/logger", () => ({
    logger: { info: mocks.loggerInfo, warn: mocks.loggerWarn, error: mocks.loggerError },
}));

import {
    buildSeasonChangeTasks,
    resolveSeasonChangeTrigger,
    scheduleSeasonChangeCampaign,
    seasonForMonth,
} from "@/lib/season-change";

describe("season change trigger", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("默认在 3/6/9/12 月 1 日触发，并按北京时间计算季节", () => {
        const spring = resolveSeasonChangeTrigger(new Date("2026-03-01T10:00:00+08:00"));
        expect(spring).toMatchObject({
            triggerDate: "2026-03-01",
            year: 2026,
            seasonKey: "spring",
            seasonLabel: "春季",
            ageDays: 0,
        });
        expect(resolveSeasonChangeTrigger(new Date("2026-06-01T00:00:00+08:00"))?.seasonKey).toBe("summer");
        expect(resolveSeasonChangeTrigger(new Date("2026-09-01T00:00:00+08:00"))?.seasonKey).toBe("autumn");
        expect(resolveSeasonChangeTrigger(new Date("2026-12-01T00:00:00+08:00"))?.seasonKey).toBe("winter");
        expect(seasonForMonth(2).seasonKey).toBe("winter");
    });

    it("支持触发日后的补发窗口，超过窗口不再触发", () => {
        expect(resolveSeasonChangeTrigger(new Date("2026-03-03T09:00:00+08:00"))).toMatchObject({
            triggerDate: "2026-03-01",
            ageDays: 2,
        });
        expect(resolveSeasonChangeTrigger(new Date("2026-03-04T00:00:00+08:00"))).toBeNull();
    });

    it("支持自定义触发日期并处理跨年窗口", () => {
        const trigger = resolveSeasonChangeTrigger(new Date("2027-01-01T10:00:00+08:00"), {
            triggerDates: "12-31",
            lookbackDays: 3,
        });
        expect(trigger).toMatchObject({
            triggerDate: "2026-12-31",
            year: 2026,
            seasonKey: "winter",
            ageDays: 1,
        });
    });

    it("忽略非法触发日期并回退默认配置", () => {
        vi.stubEnv("SEASON_CHANGE_TRIGGER_DATES", "13-40,bad");
        expect(resolveSeasonChangeTrigger(new Date("2026-03-01T10:00:00+08:00"))?.triggerDate).toBe("2026-03-01");
    });
});

describe("scheduleSeasonChangeCampaign", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-06-01T10:00:00+08:00"));
        mocks.loadAvailability.mockResolvedValue({ season_change: true });
        mocks.queryRaw.mockResolvedValue([
            { userId: "u1", sessionId: "s1" },
            { userId: "u2", sessionId: "s2" },
        ]);
        mocks.enqueueBatch.mockImplementation(async (tasks: unknown[]) => tasks.length);
        vi.stubEnv("SEASON_CHANGE_ENABLED", "true");
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
    });

    it("发送时间窗口外不查询候选", async () => {
        const result = await scheduleSeasonChangeCampaign({
            now: new Date("2026-06-01T09:59:00+08:00"),
        });
        expect(result.skippedReason).toBe("outside_send_hour");
        expect(mocks.loadAvailability).not.toHaveBeenCalled();
        expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it("默认未显式启用时跳过调度", async () => {
        vi.stubEnv("SEASON_CHANGE_ENABLED", "");
        const result = await scheduleSeasonChangeCampaign();
        expect(result.skippedReason).toBe("disabled");
        expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it("可通过环境变量关闭调度", async () => {
        vi.stubEnv("SEASON_CHANGE_ENABLED", "false");
        const result = await scheduleSeasonChangeCampaign();
        expect(result.skippedReason).toBe("disabled");
        expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it("主站未开通 season_change 模板时不创建任务", async () => {
        mocks.loadAvailability.mockResolvedValue({ season_change: false });
        const result = await scheduleSeasonChangeCampaign();
        expect(result).toMatchObject({ scheduled: 0, skippedReason: "template_unavailable" });
        expect(mocks.queryRaw).not.toHaveBeenCalled();
        expect(mocks.enqueueBatch).not.toHaveBeenCalled();
    });

    it("仅对开启偏好的候选用户入队并携带季节与跳转链接", async () => {
        vi.stubEnv("SEASON_CHANGE_LINK", "https://smart.nihplod.cn/season");
        const result = await scheduleSeasonChangeCampaign();

        expect(result).toMatchObject({
            scheduled: 2,
            candidates: 2,
            trigger: { triggerDate: "2026-06-01", seasonKey: "summer", seasonLabel: "夏季" },
        });
        expect(mocks.enqueueBatch).toHaveBeenCalledWith([
            expect.objectContaining({
                type: "season_change",
                userId: "u1",
                sessionId: "s1",
                dedupeKey: "season-change:2026:summer:u1",
                payload: expect.objectContaining({
                    templateType: "season_change",
                    season: "夏季",
                    reportUrl: "https://smart.nihplod.cn/season",
                    recommendUrl: "https://smart.nihplod.cn/season",
                    sessionId: "s1",
                }),
            }),
            expect.objectContaining({
                type: "season_change",
                userId: "u2",
                dedupeKey: "season-change:2026:summer:u2",
            }),
        ]);
    });

    it("候选超过单批上限时分批入队并累计数量", async () => {
        const candidates = Array.from({ length: 501 }, (_, index) => ({
            userId: `u${index}`,
            sessionId: `s${index}`,
        }));
        mocks.queryRaw.mockResolvedValue(candidates);
        const result = await scheduleSeasonChangeCampaign();
        expect(result.scheduled).toBe(501);
        expect(mocks.enqueueBatch).toHaveBeenCalledTimes(2);
        expect((mocks.enqueueBatch.mock.calls[0][0] as unknown[]).length).toBe(500);
        expect((mocks.enqueueBatch.mock.calls[1][0] as unknown[]).length).toBe(1);
    });

    it("buildSeasonChangeTasks 使用稳定去重键与链接兜底", () => {
        const tasks = buildSeasonChangeTasks(
            [{ userId: "u1", sessionId: "s1" }],
            {
                triggerDate: "2026-03-01",
                year: 2026,
                seasonKey: "spring",
                seasonLabel: "春季",
                ageDays: 0,
            },
            "https://smart.nihplod.cn/"
        );
        expect(tasks[0].dedupeKey).toBe("season-change:2026:spring:u1");
        expect(tasks[0].payload).toMatchObject({
            reportUrl: "https://smart.nihplod.cn/",
            recommendUrl: "https://smart.nihplod.cn/",
        });
    });
});
