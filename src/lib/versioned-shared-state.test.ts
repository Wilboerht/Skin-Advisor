import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { poisonVersionedValue, readVersionedValue, writeVersionedValue } from "./versioned-shared-state";

beforeEach(() => {
    vi.resetModules();
    delete process.env.REDIS_URL;
});

describe("versioned shared state", () => {
    it("CAS 拒绝过期版本写入，毒化后版本递增", async () => {
        const first = await writeVersionedValue(
            "test-state",
            "session-1",
            0,
            { poisoned: false, hasValue: true, value: "encrypted" },
            30_000
        );
        expect(first).toEqual({ success: true, version: 1 });

        const stale = await writeVersionedValue(
            "test-state",
            "session-1",
            0,
            { poisoned: false, hasValue: true, value: "stale" },
            30_000
        );
        expect(stale.success).toBe(false);

        const poisoned = await poisonVersionedValue("test-state", "session-1", 30_000);
        expect(poisoned.success).toBe(true);
        expect(poisoned.previous?.value).toBe("encrypted");
        expect(poisoned.version).toBe(2);

        const current = await readVersionedValue("test-state", "session-1");
        expect(current.state).toMatchObject({ version: 2, poisoned: true, found: true, value: null });
    });
});
