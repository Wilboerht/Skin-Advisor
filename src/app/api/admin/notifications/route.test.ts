import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { getNotificationBacklogStats, requeueNotificationTasks } from "@/lib/notifications";

vi.mock("@/lib/admin-auth", () => ({
    requireRole: () => (handler: unknown) => handler,
    logAdminAction: vi.fn(),
    getClientInfo: () => ({ ip: "127.0.0.1", userAgent: "test" }),
}));
vi.mock("@/lib/notifications", () => ({
    getNotificationBacklogStats: vi.fn(),
    requeueNotificationTasks: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
    default: {
        notificationTask: {
            findMany: vi.fn().mockResolvedValue([]),
            count: vi.fn().mockResolvedValue(0),
        },
    },
}));
vi.mock("@/lib/ratelimit", () => ({
    rateLimit: vi.fn().mockResolvedValue({ success: true }),
    getClientIP: () => "127.0.0.1",
}));

const backlog = vi.mocked(getNotificationBacklogStats);
const requeue = vi.mocked(requeueNotificationTasks);

beforeEach(() => {
    vi.clearAllMocks();
    backlog.mockResolvedValue({
        pending: 1,
        processing: 0,
        retry: 2,
        accepted: 0,
        delivered: 0,
        dead: 3,
        cancelled: 0,
        oldestDeadAt: "2026-12-01T00:00:00.000Z",
    });
    requeue.mockResolvedValue(2);
});

describe("admin notifications", () => {
    it("返回积压与死信统计", async () => {
        const res = await GET(
            new NextRequest("https://smart.example.com/api/admin/notifications"),
            { admin: { adminId: "admin-1" } }
        );
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(body.backlog).toMatchObject({ dead: 3, retry: 2 });
        expect(body.deadPagination).toMatchObject({ page: 1, limit: 20, total: 0, totalPages: 0 });
    });

    it("按 ID 重放死信并写审计", async () => {
        const res = await POST(new NextRequest("https://smart.example.com/api/admin/notifications", {
            method: "POST",
            body: JSON.stringify({ ids: ["task-1", "task-2"] }),
        }), { admin: { adminId: "admin-1" } });
        expect(res.status).toBe(200);
        expect(requeue).toHaveBeenCalledWith(["task-1", "task-2"]);
        expect((await res.json()).requeued).toBe(2);
    });

    it("空选择返回 400", async () => {
        const res = await POST(new NextRequest("https://smart.example.com/api/admin/notifications", {
            method: "POST",
            body: JSON.stringify({}),
        }), { admin: { adminId: "admin-1" } });
        expect(res.status).toBe(400);
        expect(requeue).not.toHaveBeenCalled();
    });
});
