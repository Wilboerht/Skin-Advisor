import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { processNotificationTasks, getNotificationBacklogStats } from "@/lib/notifications";
import { sendAlert } from "@/lib/alerting";
import { scheduleSeasonChangeCampaign } from "@/lib/season-change";

vi.mock("@/lib/notifications", () => ({
    processNotificationTasks: vi.fn(),
    getNotificationBacklogStats: vi.fn(),
}));
vi.mock("@/lib/alerting", () => ({ sendAlert: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/lib/season-change", () => ({ scheduleSeasonChangeCampaign: vi.fn() }));
vi.mock("@/lib/notification-reconciliation", () => ({
    reconcileWithErrorLogging: vi.fn().mockResolvedValue({
        checked: 0,
        delivered: 0,
        dead: 0,
        cancelled: 0,
        pending: 0,
        failed: 0,
    }),
}));

const worker = vi.mocked(processNotificationTasks);
const backlog = vi.mocked(getNotificationBacklogStats);
const alert = vi.mocked(sendAlert);
const seasonChange = vi.mocked(scheduleSeasonChangeCampaign);
const stats = { scanned: 1, claimed: 1, accepted: 1, retrying: 0, dead: 0, cancelled: 0, leaseLost: 0 };

function request(secret = "cron-secret") {
    return new NextRequest("http://localhost/api/cron/notifications", {
        headers: { authorization: `Bearer ${secret}` },
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.stubEnv("NODE_ENV", "test");
    worker.mockResolvedValue(stats);
    backlog.mockResolvedValue({
        pending: 0,
        processing: 0,
        retry: 0,
        dead: 0,
        cancelled: 0,
        accepted: 0,
        delivered: 0,
        oldestDeadAt: null,
    });
    alert.mockResolvedValue({ status: "sent", httpStatus: 200 });
    seasonChange.mockResolvedValue({ scheduled: 0, candidates: 0, skippedReason: "outside_send_hour" });
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("notification cron", () => {
    it("拒绝错误密钥", async () => {
        expect((await GET(request("wrong"))).status).toBe(401);
        expect(worker).not.toHaveBeenCalled();
    });

    it("返回真实投递统计", async () => {
        const response = await GET(request());
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.stats).toEqual(stats);
        expect(body.seasonChange).toEqual({ scheduled: 0, candidates: 0, skippedReason: "outside_send_hour" });
        expect(seasonChange).toHaveBeenCalledTimes(1);
        expect(alert).not.toHaveBeenCalled();
    });

    it("历史永久失败任务也持续触发运维告警", async () => {
        worker.mockResolvedValue({ ...stats, accepted: 0, dead: 1 });
        backlog.mockResolvedValue({
            pending: 0,
            processing: 0,
            retry: 0,
            dead: 2,
            cancelled: 0,
            accepted: 0,
            delivered: 0,
            oldestDeadAt: "2026-12-01T00:00:00.000Z",
        });
        const response = await GET(request());
        expect(response.status).toBe(200);
        expect(alert).toHaveBeenCalledWith(expect.objectContaining({
            key: expect.stringContaining("notification-worker-dead"),
            metadata: expect.objectContaining({ dead: 1 }),
        }));
    });
});
