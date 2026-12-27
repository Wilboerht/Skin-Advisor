// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useResendCountdown } from "./use-resend-countdown";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let latest!: ReturnType<typeof useResendCountdown>;
let root: Root;
let container: HTMLDivElement;

function Probe() {
    const value = useResendCountdown();
    useEffect(() => {
        latest = value;
    }, [value]);
    return null;
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T00:00:00Z"));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Probe />));
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
});

describe("useResendCountdown", () => {
    it("按目标时间计算剩余秒数", async () => {
        act(() => latest.start(60));
        expect(latest.countdown).toBe(60);
        for (let second = 0; second < 30; second++) {
            act(() => vi.advanceTimersByTime(1000));
        }
        expect(latest.countdown).toBe(30);
        for (let second = 0; second < 31; second++) {
            act(() => vi.advanceTimersByTime(1000));
        }
        expect(latest.countdown).toBe(0);
    });

    it("支持重新开始和手动重置", async () => {
        act(() => latest.start(60));
        for (let second = 0; second < 10; second++) {
            act(() => vi.advanceTimersByTime(1000));
        }
        act(() => latest.start(60));
        expect(latest.countdown).toBe(60);
        act(() => latest.reset());
        expect(latest.countdown).toBe(0);
    });
});
