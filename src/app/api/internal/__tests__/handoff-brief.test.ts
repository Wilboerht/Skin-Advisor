import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse, type NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  generateText: vi.fn(),
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/internal-guard", () => ({
  guardInternalUserRequest: mocks.guard,
}));

vi.mock("@/lib/ai", () => ({
  generateText: mocks.generateText,
}));

vi.mock("@/lib/logger", () => ({
  logger: mocks.logger,
}));

import { POST } from "../advisor/handoff-brief/route";

const ENDPOINT_URL = "http://localhost/api/internal/advisor/handoff-brief?userId=user-1";

function fakeReq(body: unknown, url = ENDPOINT_URL): NextRequest {
  const bodyText = typeof body === "string" ? body : JSON.stringify(body);
  return {
    url,
    nextUrl: new URL(url),
    headers: new Headers(),
    text: async () => bodyText,
  } as unknown as NextRequest;
}

const validBody = {
  userId: "user-1",
  requestId: "req-12345678",
  messages: [
    { senderType: "USER", content: "我是干性皮肤，两颊泛红" },
    { senderType: "ADMIN", content: "建议先停用酸类，做好保湿" },
  ],
};

describe("POST /api/internal/advisor/handoff-brief", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.guard.mockResolvedValue({ userId: "user-1" });
    mocks.generateText.mockResolvedValue(
      JSON.stringify({
        overview: "人工建议精简护肤",
        confirmedFacts: ["客户是干性皮肤，两颊泛红"],
        humanAdvice: ["建议先停用酸类，做好保湿"],
        planAndProducts: [],
        followUps: [],
        imageNotes: [],
      })
    );
  });

  it("returns guard error directly", async () => {
    const response = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    mocks.guard.mockResolvedValue({ error: response });
    const res = await POST(fakeReq(validBody));
    expect(res.status).toBe(401);
    expect(mocks.generateText).not.toHaveBeenCalled();
  });

  it("rejects invalid params", async () => {
    const res = await POST(fakeReq({ ...validBody, messages: [] }));
    expect(res.status).toBe(400);
    expect(mocks.generateText).not.toHaveBeenCalled();
  });

  it("generates and sanitizes handoff brief", async () => {
    const res = await POST(fakeReq(validBody));
    expect(res.status).toBe(200);
    expect(mocks.generateText).toHaveBeenCalledWith(
      expect.stringContaining("交接摘要整理器"),
      expect.stringContaining("【人工沟通记录开始】"),
      undefined,
      undefined,
      "user-1",
      "req-12345678",
      expect.any(Number),
      undefined,
      expect.objectContaining({ jsonMode: true, maxTokens: 1400 })
    );
    const body = await res.json();
    expect(body).toMatchObject({
      version: 1,
      overview: "人工建议精简护肤",
      confirmedFacts: ["客户是干性皮肤，两颊泛红"],
      humanAdvice: ["建议先停用酸类，做好保湿"],
    });
  });

  it("returns 502 on invalid model output", async () => {
    mocks.generateText.mockResolvedValue("not-json");
    const res = await POST(fakeReq(validBody));
    expect(res.status).toBe(502);
  });

  it("maps timeout to 503", async () => {
    mocks.generateText.mockRejectedValue(new Error("[Timeout] timed out"));
    const res = await POST(fakeReq(validBody));
    expect(res.status).toBe(503);
  });
});
