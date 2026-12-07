import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  rateLimit: vi.fn(),
  getClientIP: vi.fn(),
  getFunnelSummary: vi.fn(),
  getReportQualitySummary: vi.fn(),
  getRecentFallbacks: vi.fn(),
  getAICostSummaryWindow: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/lib/internal-api", () => ({
  authorizeInternalRequest: mocks.authorize,
}));
vi.mock("@/lib/ratelimit", () => ({
  rateLimit: mocks.rateLimit,
  getClientIP: mocks.getClientIP,
}));
vi.mock("@/lib/admin-funnel", () => ({
  getAdminFunnelSummary: mocks.getFunnelSummary,
}));
vi.mock("@/lib/admin-report-quality", () => ({
  getAdminReportQualitySummary: mocks.getReportQualitySummary,
  getAdminRecentFallbacks: mocks.getRecentFallbacks,
}));
vi.mock("@/lib/admin-ai-costs", () => ({
  getAdminAICostSummaryWindow: mocks.getAICostSummaryWindow,
}));
vi.mock("@/lib/logger", () => ({
  logger: { warn: mocks.warn, error: vi.fn(), info: vi.fn() },
}));

import { GET } from "../admin/analytics/route";

const ENDPOINT_URL = "http://localhost/api/internal/admin/analytics";

function fakeReq(url = ENDPOINT_URL): NextRequest {
  return {
    url,
    nextUrl: new URL(url),
    headers: new Headers(),
  } as unknown as NextRequest;
}

const funnel = {
  days: 30,
  totalSessions: 10,
  reportCompleted: 8,
  resultViewed: 6,
  reportCompletionRate: 80,
};

const previousFunnel = {
  days: 30,
  totalSessions: 8,
  reportCompleted: 6,
  resultViewed: 5,
  reportCompletionRate: 75,
};

const reportQuality = {
  days: 30,
  totalReports: 8,
  aiNarrative: 7,
  fallback: 1,
  fallbackRate: 12.5,
  avgDurationMs: 1000,
  avgQueueWaitMs: 100,
  avgTextGenerationMs: 600,
  avgProductSelectionMs: 200,
  avgPersistMs: 100,
  avgDiagnosisFindingCount: 3,
  avgIssueCount: 2,
  avgCoverageScored: 4,
  bySource: [],
};

const previousReportQuality = {
  ...reportQuality,
  totalReports: 6,
  aiNarrative: 6,
  fallback: 0,
  fallbackRate: 0,
};

const recentFallbacks = [
  {
    sessionId: "session-1",
    userId: "user-1",
    model: "qwen-plus",
    fallbackReason: "timeout",
    diagnosisFindingCount: 2,
    issueCount: 1,
    durationMs: 900,
    createdAt: new Date("2026-12-06T08:00:00.000Z"),
  },
];

const aiCosts = {
  period: "30d",
  days: 30,
  totalCost: 1.23,
  totalCalls: 10,
  failedCalls: 1,
  successRate: 90,
  avgDurationMs: 800,
};

const previousAiCosts = {
  ...aiCosts,
  totalCost: 1.0,
  totalCalls: 8,
  failedCalls: 0,
  successRate: 100,
};

describe("GET /api/internal/admin/analytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorize.mockResolvedValue({ ok: true, mode: "signed" });
    mocks.rateLimit.mockResolvedValue({
      success: true,
      limit: 60,
      remaining: 59,
      reset: Date.now() + 60_000,
    });
    mocks.getClientIP.mockReturnValue("1.2.3.4");
    mocks.getFunnelSummary.mockImplementation((_days: number, offsetDays = 0) =>
      Promise.resolve(offsetDays > 0 ? previousFunnel : funnel),
    );
    mocks.getReportQualitySummary.mockImplementation(
      (_days: number, offsetDays = 0) =>
        Promise.resolve(offsetDays > 0 ? previousReportQuality : reportQuality),
    );
    mocks.getRecentFallbacks.mockResolvedValue(recentFallbacks);
    mocks.getAICostSummaryWindow.mockImplementation(
      (_days: number, offsetDays = 0) =>
        Promise.resolve(offsetDays > 0 ? previousAiCosts : aiCosts),
    );
  });

  it("鉴权失败返回 401，且不做限流", async () => {
    mocks.authorize.mockResolvedValue({
      ok: false,
      mode: "signed",
      reason: "signature_mismatch",
      status: 401,
    });
    const res = await GET(fakeReq());
    expect(res.status).toBe(401);
    expect(mocks.rateLimit).not.toHaveBeenCalled();
  });

  it("非法 days 返回 400，且不做限流", async () => {
    const res = await GET(fakeReq(`${ENDPOINT_URL}?days=14`));
    expect(res.status).toBe(400);
    expect(mocks.rateLimit).not.toHaveBeenCalled();
  });

  it("限流触发返回 429", async () => {
    mocks.rateLimit.mockResolvedValue({
      success: false,
      limit: 60,
      remaining: 0,
      reset: Date.now(),
    });
    const res = await GET(fakeReq());
    expect(res.status).toBe(429);
  });

  it("默认返回 30 天摘要、环比与阈值", async () => {
    const res = await GET(fakeReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.periodDays).toBe(30);
    expect(body.data.funnel).toEqual({ ...funnel, previous: previousFunnel });
    expect(body.data.reportQuality).toEqual({
      ...reportQuality,
      previous: previousReportQuality,
      recentFallbacks: recentFallbacks.map((item) => ({
        ...item,
        createdAt: item.createdAt.toISOString(),
      })),
    });
    expect(body.data.aiCosts).toEqual({
      ...aiCosts,
      previous: previousAiCosts,
    });
    expect(body.data.thresholds).toEqual({
      fallbackRatePercent: 10,
      aiSuccessRatePercent: 95,
    });
    expect(mocks.getFunnelSummary).toHaveBeenCalledWith(30);
    expect(mocks.getFunnelSummary).toHaveBeenCalledWith(30, 30);
    expect(mocks.getAICostSummaryWindow).toHaveBeenCalledWith(30);
    expect(mocks.getAICostSummaryWindow).toHaveBeenCalledWith(30, 30);
  });

  it("按 days=7 查询当前与上一周期", async () => {
    const res = await GET(fakeReq(`${ENDPOINT_URL}?days=7`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.periodDays).toBe(7);
    expect(mocks.getFunnelSummary).toHaveBeenCalledWith(7);
    expect(mocks.getFunnelSummary).toHaveBeenCalledWith(7, 7);
    expect(mocks.getReportQualitySummary).toHaveBeenCalledWith(7);
    expect(mocks.getReportQualitySummary).toHaveBeenCalledWith(7, 7);
  });

  it("单块失败时降级为 null，其余仍返回", async () => {
    mocks.getReportQualitySummary.mockImplementation(
      (_days: number, offsetDays = 0) =>
        offsetDays > 0
          ? Promise.resolve(previousReportQuality)
          : Promise.reject(new Error("quality down")),
    );
    const res = await GET(fakeReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.funnel).toEqual({ ...funnel, previous: previousFunnel });
    expect(body.data.reportQuality).toBeNull();
    expect(body.data.aiCosts).toEqual({
      ...aiCosts,
      previous: previousAiCosts,
    });
    expect(body.data.failed).toEqual(["reportQuality"]);
    expect(mocks.warn).toHaveBeenCalled();
  });

  it("上一周期失败时当前周期仍展示，只是不带 previous", async () => {
    mocks.getFunnelSummary.mockImplementation(
      (_days: number, offsetDays = 0) =>
        offsetDays > 0
          ? Promise.reject(new Error("prev funnel down"))
          : Promise.resolve(funnel),
    );
    const res = await GET(fakeReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.funnel).toEqual(funnel);
    expect(body.data.funnel.previous).toBeUndefined();
    expect(body.data.failed).toEqual([]);
    expect(mocks.warn).toHaveBeenCalled();
  });

  it("全部失败仍返回 200，供主站逐卡降级", async () => {
    mocks.getFunnelSummary.mockRejectedValue(new Error("funnel down"));
    mocks.getReportQualitySummary.mockRejectedValue(new Error("quality down"));
    mocks.getAICostSummaryWindow.mockRejectedValue(new Error("cost down"));
    const res = await GET(fakeReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({
      funnel: null,
      reportQuality: null,
      aiCosts: null,
      failed: ["funnel", "reportQuality", "aiCosts"],
    });
  });
});
