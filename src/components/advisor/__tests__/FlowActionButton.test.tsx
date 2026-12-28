// @vitest-environment jsdom
/**
 * FlowActionButton loading 态测试：点击后禁用 + aria-busy + 转圈 + 文案。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { FlowActionButton } from "@/components/advisor/FlowState";

let container: HTMLDivElement;
let root: Root;

async function render(node: ReactNode) {
    await act(async () => {
        root.render(node);
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("FlowActionButton", () => {
    it("loading 时禁用、展示转圈与处理中文案，不触发点击", async () => {
        const onClick = vi.fn();
        await render(
            <FlowActionButton
                label="返回首页"
                icon={<span data-icon="true" />}
                onClick={onClick}
                loading
            />
        );

        const button = container.querySelector("button");
        expect(button).not.toBeNull();
        expect(button?.disabled).toBe(true);
        expect(button?.getAttribute("aria-busy")).toBe("true");
        expect(container.textContent).toContain("处理中...");
        expect(container.querySelector(".animate-spin")).not.toBeNull();
        expect(container.querySelector("[data-icon]")).toBeNull();

        await act(async () => {
            button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(onClick).not.toHaveBeenCalled();
    });

    it("非 loading 时可点击并展示原图标", async () => {
        const onClick = vi.fn();
        await render(
            <FlowActionButton
                label="返回首页"
                icon={<span data-icon="true" />}
                onClick={onClick}
            />
        );

        const button = container.querySelector("button");
        expect(button?.disabled).toBe(false);
        expect(container.textContent).toContain("返回首页");
        expect(container.querySelector("[data-icon]")).not.toBeNull();

        await act(async () => {
            button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(onClick).toHaveBeenCalledTimes(1);
    });
});
