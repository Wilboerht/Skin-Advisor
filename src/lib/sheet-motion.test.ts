import { describe, expect, it } from "vitest";
import { releaseVelocity } from "./sheet-motion";

describe("releaseVelocity", () => {
  it("uses the last two samples to compute px/s", () => {
    expect(
      releaseVelocity(
        [
          { time: 0, y: 0 },
          { time: 10, y: 50 },
        ],
        12,
      ),
    ).toBe(5000);
  });

  it("returns 0 when the pointer was held before release", () => {
    expect(
      releaseVelocity(
        [
          { time: 0, y: 0 },
          { time: 10, y: 50 },
        ],
        100,
      ),
    ).toBe(0);
  });

  it("returns 0 without two usable samples", () => {
    expect(releaseVelocity([], 0)).toBe(0);
    expect(releaseVelocity([{ time: 0, y: 0 }], 0)).toBe(0);
    expect(
      releaseVelocity(
        [
          { time: 0, y: 0 },
          { time: 0, y: 50 },
        ],
        5,
      ),
    ).toBe(0);
  });
});
