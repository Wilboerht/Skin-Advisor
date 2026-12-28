// @vitest-environment jsdom
/**
 * 开测引导弹层步骤反馈回归测试：
 * 地区选择/跳过推进时必须立即展示加载态，失败后可重试，不再静默停在原屏。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

const mocks = vi.hoisted(() => ({
    warning: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
}));

vi.mock("@/components/ui/Toast", () => ({
    useToast: () => ({
        warning: mocks.warning,
        error: mocks.error,
        success: mocks.success,
        info: vi.fn(),
    }),
}));

vi.mock("@/components/website/LegalDocModalContext", () => ({
    useLegalDocModal: () => ({ openLegalDoc: vi.fn() }),
}));

vi.mock("@/hooks/use-body-scroll-lock", () => ({
    useBodyScrollLock: () => undefined,
}));

vi.mock("@/hooks/use-focus-trap", () => ({
    useFocusTrap: () => ({ current: null }),
}));

vi.mock("next/image", () => ({
    default: "img",
}));

// framer-motion 透传标签 + 固定 reducedMotion=true（缩短推进锁时长，便于测试）
vi.mock("framer-motion", async () => {
    const React = await import("react");
    const motionProps = new Set(["initial", "animate", "exit", "transition", "variants", "custom"]);
    const passthrough = (tag: string) =>
        function MotionMock(props: Record<string, unknown>) {
            const rest: Record<string, unknown> = {};
            for (const key of Object.keys(props)) {
                if (!motionProps.has(key)) rest[key] = props[key];
            }
            return React.createElement(tag, rest, props.children as React.ReactNode);
        };
    return {
        AnimatePresence: ({ children }: { children?: ReactNode }) =>
            React.createElement(React.Fragment, null, children),
        m: { div: passthrough("div"), span: passthrough("span") },
        useReducedMotion: () => true,
    };
});

import { OnboardingFlowModal } from "@/components/advisor/OnboardingFlowModal";

let container: HTMLDivElement;
let root: Root;

function buttonByText(text: string): HTMLButtonElement {
    const el = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(text)
    );
    if (!el) throw new Error(`button not found: ${text}`);
    return el;
}

function selectEl(): HTMLSelectElement {
    const el = container.querySelector<HTMLSelectElement>("#onboarding-region");
    if (!el) throw new Error("region select not found");
    return el;
}

async function renderModal(overrides: Partial<React.ComponentProps<typeof OnboardingFlowModal>> = {}) {
    await act(async () => {
        root.render(
            <OnboardingFlowModal
                isOpen
                onClose={vi.fn()}
                nickname="测试"
                setNickname={vi.fn()}
                onNicknameSubmit={vi.fn()}
                isLocating={false}
                onLocationAccept={vi.fn().mockResolvedValue(true)}
                onLocationDecline={vi.fn()}
                onSkipLocation={vi.fn().mockResolvedValue(true)}
                onRegionSelect={vi.fn()}
                regionOptions={[{ group: "华北", regions: ["北京", "天津"] }]}
                isLoggedIn
                hasConsent
                {...overrides}
            />
        );
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom 未实现 matchMedia：引导弹层聚焦逻辑（rAF 内）会读取
    Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
            matches: false,
            media: query,
            onchange: null,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            addListener: vi.fn(),
            removeListener: vi.fn(),
            dispatchEvent: vi.fn(),
        })),
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("OnboardingFlowModal 加载反馈", () => {
    it("最后一屏点击跳过：立即显示加载态并禁用关闭，失败后可恢复重试", async () => {
        let resolveSkip: ((value: boolean) => void) | null = null;
        const pending = new Promise<boolean>((resolve) => {
            resolveSkip = resolve;
        });
        const onSkipLocation = vi.fn(() => pending);
        const onLocationDecline = vi.fn();

        await renderModal({ onSkipLocation, onLocationDecline });

        const skipButton = buttonByText("跳过，使用默认气候参数");
        await act(async () => {
            skipButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });

        expect(onLocationDecline).toHaveBeenCalledTimes(1);
        expect(onSkipLocation).toHaveBeenCalledTimes(1);
        expect(container.textContent).toContain("正在进入问卷...");
        expect(container.querySelector('[role="status"] .animate-spin')).not.toBeNull();
        expect(buttonByText("跳过，使用默认气候参数").disabled).toBe(true);
        expect(container.querySelector<HTMLButtonElement>('button[aria-label="退出测评"]')?.disabled).toBe(true);

        await act(async () => {
            resolveSkip?.(false);
            await pending;
        });

        // 失败后恢复：状态行消失、按钮与关闭恢复可用（可立即重试）
        expect(container.textContent).not.toContain("正在进入问卷...");
        expect(buttonByText("跳过，使用默认气候参数").disabled).toBe(false);
        expect(container.querySelector<HTMLButtonElement>('button[aria-label="退出测评"]')?.disabled).toBe(false);
        expect(mocks.error).toHaveBeenCalledWith("同意记录同步失败，请检查网络后重试");
    });

    it("定位失败切到地区选择后：选择地区立即展示加载态并禁用选择器", async () => {
        const onLocationAccept = vi.fn().mockRejectedValue(new Error("denied"));
        const onRegionSelect = vi.fn();
        const onSkipLocation = vi.fn().mockResolvedValue(true);

        await renderModal({
            isLoggedIn: true,
            hasConsent: false,
            onLocationAccept,
            onRegionSelect,
            onSkipLocation,
        });

        await act(async () => {
            buttonByText("允许定位").dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(mocks.warning).toHaveBeenCalledWith("无法获取位置信息，请手动选择所在地区");
        const select = selectEl();

        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
        await act(async () => {
            setter.call(select, "北京");
            select.dispatchEvent(new Event("change", { bubbles: true }));
        });

        // 当前屏推进（location -> legal）：立即出现"正在进入下一步..."并禁用选择
        expect(onRegionSelect).toHaveBeenCalledWith("北京");
        expect(container.textContent).toContain("正在进入下一步...");
        expect(select.disabled).toBe(true);
        expect(container.querySelector(".animate-spin")).not.toBeNull();

        // 推进锁到期后恢复可交互（reducedMotion 下 200ms），且当前屏已切到授权页
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 240));
        });
        expect(selectEl().disabled).toBe(false);
        expect(container.textContent).not.toContain("正在进入下一步...");
        const activeSlide = container.querySelector('[data-onboarding-slide="true"]');
        expect(activeSlide?.textContent).toContain("服务确认与授权");
    });
});
