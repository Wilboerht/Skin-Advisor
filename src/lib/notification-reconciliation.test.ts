import { beforeEach, describe, expect, it, vi } from "vitest";
import { reconcileNotificationDeliveries } from "./notification-reconciliation";

const mocks = vi.hoisted(() => ({
    findMany: vi.fn(),
    updateMany: vi.fn(),
    createSigned: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        notificationTask: {
            findMany: mocks.findMany,
            updateMany: mocks.updateMany,
        },
    },
}));
vi.mock("@/lib/internal-api", () => ({
    createSignedInternalApiHeaders: mocks.createSigned,
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
    vi.clearAllMocks();
    mocks.findMany.mockResolvedValue([{ id: "sub-1", upstreamTaskIds: ["main-1"] }]);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.createSigned.mockResolvedValue({ headers: {} });
});

describe("reconcileNotificationDeliveries", () => {
    it("主站 SENT 后子站进入 DELIVERED", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({
            success: true,
            data: {
                deliveries: [{
                    id: "main-1",
                    status: "SENT",
                    sentAt: "2026-12-01T00:00:00.000Z",
                    providerMessageId: "provider-1",
                }],
            },
        }), { status: 200 }));
        const stats = await reconcileNotificationDeliveries();
        expect(stats.delivered).toBe(1);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: { id: "sub-1", status: "ACCEPTED" },
            data: expect.objectContaining({
                status: "DELIVERED",
                providerMessageId: "provider-1",
            }),
        });
    });

    it("任一通道 DEAD 时优先保留失败状态", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({
            success: true,
            data: {
                deliveries: [
                    { id: "main-1", status: "SENT", sentAt: "2026-12-01T00:00:00.000Z" },
                    { id: "main-2", status: "DEAD", lastError: "template invalid" },
                ],
            },
        }), { status: 200 }));
        const stats = await reconcileNotificationDeliveries();
        expect(stats.dead).toBe(1);
        expect(stats.delivered).toBe(0);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: { id: "sub-1", status: "ACCEPTED" },
            data: expect.objectContaining({ status: "DEAD", lastError: "template invalid" }),
        });
    });

    it("状态查询失败时保留 ACCEPTED 等待下轮", async () => {
        fetchMock.mockResolvedValue(new Response("unavailable", { status: 503 }));
        const stats = await reconcileNotificationDeliveries();
        expect(stats.failed).toBe(1);
        expect(mocks.updateMany).not.toHaveBeenCalled();
    });
});
