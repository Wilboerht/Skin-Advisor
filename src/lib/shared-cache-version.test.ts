import { describe, expect, it } from "vitest";
import { bumpSharedCacheVersion, getSharedCacheVersion } from "./shared-cache";

describe("shared cache invalidation version", () => {
    it("bump 后版本号递增，不同 namespace 相互隔离", async () => {
        const base = await getSharedCacheVersion("test-ns");
        await bumpSharedCacheVersion("test-ns");
        expect(await getSharedCacheVersion("test-ns")).toBe(base + 1);
        expect(await getSharedCacheVersion("test-ns-other")).toBe(0);
    });
});
