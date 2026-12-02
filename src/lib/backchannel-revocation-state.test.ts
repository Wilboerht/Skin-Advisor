import type { VerifiedTokenPayload } from "@nihplod/sso-verify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    store: new Map<string, unknown>(),
    available: true,
}));

vi.mock("@/lib/distributed-state", () => ({
    readSharedJson: vi.fn(async (namespace: string, id: string) => ({
        available: mocks.available,
        value: mocks.store.get(`${namespace}:${id}`),
    })),
    readSharedJsonMany: vi.fn(async (entries: { namespace: string; id: string }[]) => ({
        available: mocks.available,
        values: entries.map(({ namespace, id }) => mocks.store.get(`${namespace}:${id}`)),
    })),
    writeSharedJson: vi.fn(async (namespace: string, id: string, value: unknown) => {
        mocks.store.set(`${namespace}:${id}`, value);
        return true;
    }),
}));

import { isBackchannelRevoked, markBackchannelRevoked } from "./backchannel-revocation-state";

function payload(authTime?: number, sid?: string): VerifiedTokenPayload {
    return {
        sub: "user-1",
        aud: "client-1",
        iss: "https://nihplod.cn",
        auth_time: authTime,
        sid,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    mocks.store.clear();
    mocks.available = true;
});

afterEach(() => {
    vi.useRealTimers();
});

describe("backchannel revocation watermarks", () => {
    it("旧 auth_time 被拒绝，重新认证的新 auth_time 放行", async () => {
        await expect(markBackchannelRevoked("user-1")).resolves.toBe(true);
        const nowSeconds = Math.floor(Date.now() / 1000);
        await expect(isBackchannelRevoked(payload(nowSeconds - 10))).resolves.toBe(true);
        await expect(isBackchannelRevoked(payload(nowSeconds + 10))).resolves.toBe(false);
        await expect(isBackchannelRevoked(payload())).resolves.toBe(true);
    });

    it("重试保留最早水位，sid 独立撤销", async () => {
        await markBackchannelRevoked("user-1");
        const first = mocks.store.get("sso-backchannel-sub:user-1");
        vi.setSystemTime(new Date("2026-12-01T12:05:00Z"));
        await markBackchannelRevoked("user-1");
        expect(mocks.store.get("sso-backchannel-sub:user-1")).toBe(first);

        mocks.store.clear();
        await markBackchannelRevoked("user-1", "sid-old");
        await expect(isBackchannelRevoked(payload(undefined, "sid-old"))).resolves.toBe(true);
        await expect(isBackchannelRevoked(payload(undefined, "sid-new"))).resolves.toBe(false);
    });

    it("状态存储不可用时 fail-closed", async () => {
        mocks.available = false;
        await expect(isBackchannelRevoked(payload())).resolves.toBe(true);
    });
});
