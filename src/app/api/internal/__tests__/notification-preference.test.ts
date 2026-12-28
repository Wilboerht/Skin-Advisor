import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { GET } from "../notification-preference/route";

const mocks = vi.hoisted(() => ({
    authorizeInternalRequest: vi.fn(),
    findUnique: vi.fn(),
}));

vi.mock("@/lib/internal-api", () => ({
    authorizeInternalRequest: mocks.authorizeInternalRequest,
}));
vi.mock("@/lib/prisma", () => ({
    default: {
        notificationPreference: {
            findUnique: mocks.findUnique,
        },
    },
}));

function fakeReq(query: string): NextRequest {
    const url = `http://localhost/api/internal/notification-preference${query}`;
    return {
        url,
        nextUrl: new URL(url),
        headers: new Headers(),
    } as unknown as NextRequest;
}

describe("GET /api/internal/notification-preference", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.authorizeInternalRequest.mockResolvedValue({ ok: true, mode: "signed" });
        mocks.findUnique.mockResolvedValue(null);
    });

    it("鉴权失败返回 401", async () => {
        mocks.authorizeInternalRequest.mockResolvedValue({
            ok: false,
            mode: "signed",
            status: 401,
        });
        expect((await GET(fakeReq("?userId=u1&topic=retest"))).status).toBe(401);
        expect(mocks.findUnique).not.toHaveBeenCalled();
    });

    it("参数无效返回 400", async () => {
        expect((await GET(fakeReq("?userId=u1&topic=unknown"))).status).toBe(400);
        expect((await GET(fakeReq("?topic=retest"))).status).toBe(400);
    });

    it("未保存偏好时返回主题默认值", async () => {
        const res = await GET(fakeReq("?userId=u1&topic=report_ready"));
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("no-store");
        await expect(res.json()).resolves.toMatchObject({
            success: true,
            userId: "u1",
            topic: "report_ready",
            enabled: true,
        });
    });

    it("返回用户保存的关闭状态", async () => {
        mocks.findUnique.mockResolvedValue({ enabled: false });
        const res = await GET(fakeReq("?userId=u1&topic=retest"));
        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toMatchObject({ enabled: false });
    });
});
