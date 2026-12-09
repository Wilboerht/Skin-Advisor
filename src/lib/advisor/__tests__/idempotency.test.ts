import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAdvisorChatCache,
  getAdvisorChatResponse,
  setAdvisorChatResponse,
} from "../idempotency";

describe("advisor chat idempotency cache", () => {
  beforeEach(() => {
    clearAdvisorChatCache();
  });

  it("returns a cached response for the same user and request", () => {
    setAdvisorChatResponse("user-1", "request-1", { reply: "hello", profilePatch: {} });
    expect(getAdvisorChatResponse("user-1", "request-1")).toMatchObject({ reply: "hello" });
  });

  it("does not leak responses across users", () => {
    setAdvisorChatResponse("user-1", "request-1", { reply: "hello" });
    expect(getAdvisorChatResponse("user-2", "request-1")).toBeNull();
  });

  it("ignores empty request ids", () => {
    setAdvisorChatResponse("user-1", null, { reply: "hello" });
    expect(getAdvisorChatResponse("user-1", null)).toBeNull();
  });
});
