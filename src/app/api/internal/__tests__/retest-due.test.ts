import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";
import { GET } from "../retest-due/route";
import { RETEST_INTERVAL_DAYS } from "@/lib/retest-policy";

const mocks = vi.hoisted(() => ({
  authorizeInternalRequest: vi.fn(),
  rateLimit: vi.fn(),
  getClientIP: vi.fn(),
  queryRaw: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/lib/internal-api", () => ({
  authorizeInternalRequest: mocks.authorizeInternalRequest,
}));
vi.mock("@/lib/ratelimit", () => ({
  rateLimit: mocks.rateLimit,
  getClientIP: mocks.getClientIP,
}));
vi.mock("@/lib/prisma", () => ({
  default: { $queryRaw: mocks.queryRaw },
}));
vi.mock("@/lib/logger", () => ({
  logger: { error: mocks.error, warn: mocks.warn },
}));

function fakeReq(url: string): NextRequest {
  return {
    url,
    nextUrl: new URL(url),
    headers: new Headers(),
  } as unknown as NextRequest;
}

const URL_ = "http://localhost/api/internal/retest-due";
const DAY_MS = 86_400_000;
const CST_OFFSET_MS = 8 * 60 * 60 * 1000;

function cstNoon(offsetDays: number): Date {
  const nowCst = new Date(Date.now() + CST_OFFSET_MS);
  const todayStartUtc = Date.UTC(
    nowCst.getUTCFullYear(),
    nowCst.getUTCMonth(),
    nowCst.getUTCDate()
  ) - CST_OFFSET_MS;
  return new Date(todayStartUtc + offsetDays * DAY_MS + 12 * 60 * 60 * 1000);
}

describe("GET /api/internal/retest-due", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizeInternalRequest.mockResolvedValue({ ok: true, mode: "signed" });
    mocks.rateLimit.mockResolvedValue({ success: true, limit: 30, remaining: 29, reset: Date.now() + 60_000 });
    mocks.getClientIP.mockReturnValue("1.2.3.4");
    mocks.queryRaw.mockResolvedValue([]);
  });

  it("鉴权失败返回 401，且不做限流", async () => {
    mocks.authorizeInternalRequest.mockResolvedValue({ ok: false, mode: "signed", status: 401 });
    const res = await GET(fakeReq(URL_));
    expect(res.status).toBe(401);
    expect(mocks.rateLimit).not.toHaveBeenCalled();
  });

  it("限流触发返回 429", async () => {
    mocks.rateLimit.mockResolvedValue({ success: false, limit: 30, remaining: 0, reset: Date.now() });
    expect((await GET(fakeReq(URL_))).status).toBe(429);
  });

  it("默认返回共享复测周期窗口内的用户且不禁用缓存", async () => {
    const inWindow = cstNoon(-RETEST_INTERVAL_DAYS);
    mocks.queryRaw.mockResolvedValue([{ userId: "u1", lastTestAt: inWindow }]);
    const res = await GET(fakeReq(URL_));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    await expect(res.json()).resolves.toEqual({
      users: [{ userId: "u1", lastTestAt: inWindow.toISOString() }],
      page: { limit: null, lookbackDays: 1, hasMore: false, nextCursor: null },
    });
  });

  it("默认不截断超过旧上限的候选", async () => {
    const rows = Array.from({ length: 501 }, (_, index) => ({
      userId: `u${index}`,
      lastTestAt: cstNoon(-RETEST_INTERVAL_DAYS),
    }));
    mocks.queryRaw.mockResolvedValue(rows);
    const res = await GET(fakeReq(URL_));
    const body = await res.json();
    expect(body.users).toHaveLength(501);
    expect(body.page.hasMore).toBe(false);
  });

  it("可选分页返回稳定游标", async () => {
    const rows = [
      { userId: "u2", lastTestAt: cstNoon(-RETEST_INTERVAL_DAYS) },
      { userId: "u1", lastTestAt: cstNoon(-RETEST_INTERVAL_DAYS) },
    ];
    mocks.queryRaw.mockResolvedValue(rows);
    const res = await GET(fakeReq(`${URL_}?limit=1`));
    const body = await res.json();
    expect(body.users).toHaveLength(1);
    expect(body.page).toEqual({ limit: 1, lookbackDays: 1, hasMore: true, nextCursor: expect.any(String) });
    const cursor = JSON.parse(Buffer.from(body.page.nextCursor, "base64url").toString("utf8"));
    expect(cursor).toEqual({ userId: "u2", lastTestAt: rows[0].lastTestAt.toISOString() });
  });

  it("无效 limit 或 cursor 返回 400 且不查询", async () => {
    expect((await GET(fakeReq(`${URL_}?limit=0`))).status).toBe(400);
    expect((await GET(fakeReq(`${URL_}?limit=501`))).status).toBe(400);
    expect((await GET(fakeReq(`${URL_}?cursor=not-a-cursor`))).status).toBe(400);
    expect((await GET(fakeReq(`${URL_}?lookbackDays=31`))).status).toBe(400);
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it("无命中返回空名单", async () => {
    const res = await GET(fakeReq(URL_));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.users).toEqual([]);
    expect(body.page.hasMore).toBe(false);
  });
});
