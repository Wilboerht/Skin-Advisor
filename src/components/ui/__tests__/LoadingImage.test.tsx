// @vitest-environment jsdom
/**
 * 图片加载反馈测试：加载中显示骨架+转圈、load 后收起、error 走 fallback、src 变化重置。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef, type CSSProperties, type ReactNode, type SyntheticEvent } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/image", () => ({
    default: forwardRef<
        HTMLImageElement,
        {
            src?: string | { src?: string };
            alt?: string;
            className?: string;
            style?: CSSProperties;
            onLoad?: (event: SyntheticEvent<HTMLImageElement>) => void;
            onError?: (event: SyntheticEvent<HTMLImageElement>) => void;
        }
    >(function MockNextImage({ src, alt, className, style, onLoad, onError }, ref) {
        const resolved = typeof src === "string" ? src : (src?.src ?? "");
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                ref={ref}
                src={resolved}
                alt={alt}
                className={className}
                style={style}
                onLoad={onLoad}
                onError={onError}
            />
        );
    }),
}));

import {
    LoadingImage,
    LoadingImg,
} from "@/components/ui/LoadingImage";
import { ModalLoadingOverlay, Spinner } from "@/components/ui/Spinner";

let container: HTMLDivElement;
let root: Root;

async function render(node: ReactNode) {
    await act(async () => {
        root.render(node);
    });
}

function image(): HTMLImageElement {
    const el = container.querySelector("img");
    if (!el) throw new Error("img not found");
    return el;
}

beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom 不会真正加载图片：强制 complete=false，避免挂载检查直接判失败
    Object.defineProperty(HTMLImageElement.prototype, "complete", {
        configurable: true,
        get: () => false,
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("LoadingImg", () => {
    it("加载中显示转圈，load 后收起", async () => {
        await render(<LoadingImg src="https://example.com/a.jpg" alt="a" wrapperClassName="h-10 w-10" />);

        expect(container.querySelector(".animate-spin")).not.toBeNull();

        await act(async () => {
            image().dispatchEvent(new Event("load"));
        });

        expect(container.querySelector(".animate-spin")).toBeNull();
        expect(image().getAttribute("src")).toBe("https://example.com/a.jpg");
    });

    it("加载失败渲染 fallback", async () => {
        await render(
            <LoadingImg
                src="https://example.com/broken.jpg"
                alt="broken"
                wrapperClassName="h-10 w-10"
                fallback={<span data-fallback="true">暂无图片</span>}
            />
        );

        await act(async () => {
            image().dispatchEvent(new Event("error"));
        });

        expect(container.querySelector("[data-fallback]")).not.toBeNull();
        expect(container.querySelector("img")).toBeNull();
    });

    it("src 变化后重新进入加载态", async () => {
        await render(<LoadingImg src="https://example.com/a.jpg" alt="a" wrapperClassName="h-10 w-10" />);
        await act(async () => {
            image().dispatchEvent(new Event("load"));
        });
        expect(container.querySelector(".animate-spin")).toBeNull();

        await render(<LoadingImg src="https://example.com/b.jpg" alt="a" wrapperClassName="h-10 w-10" />);
        expect(container.querySelector(".animate-spin")).not.toBeNull();
    });

    it("src 为空时直接渲染 fallback", async () => {
        await render(
            <LoadingImg
                src={null}
                alt="a"
                wrapperClassName="h-10 w-10"
                fallback={<span data-fallback="true">无图</span>}
            />
        );
        expect(container.querySelector("[data-fallback]")).not.toBeNull();
        expect(container.querySelector("img")).toBeNull();
    });
});

describe("LoadingImage (next/image)", () => {
    it("fill 模式加载中显示转圈，load 后收起", async () => {
        await render(
            <div className="relative">
                <LoadingImage src="https://example.com/c.jpg" alt="c" fill />
            </div>
        );

        expect(container.querySelector(".animate-spin")).not.toBeNull();
        await act(async () => {
            image().dispatchEvent(new Event("load"));
        });
        expect(container.querySelector(".animate-spin")).toBeNull();
    });

    it("错误时渲染 fallback", async () => {
        await render(
            <div className="relative">
                <LoadingImage
                    src="https://example.com/d.jpg"
                    alt="d"
                    fill
                    fallback={<span data-fallback="true">加载失败占位</span>}
                />
            </div>
        );
        await act(async () => {
            image().dispatchEvent(new Event("error"));
        });
        expect(container.querySelector("[data-fallback]")).not.toBeNull();
    });
});

describe("LoadingOverlay", () => {
    it("延迟为 0 时立即渲染状态文案", async () => {
        await render(<ModalLoadingOverlay label="正在打开账户..." delayMs={0} />);
        const status = container.querySelector('[role="status"]');
        expect(status).not.toBeNull();
        expect(status?.textContent).toContain("正在打开账户...");
    });

    it("默认延迟期间不渲染，避免快加载闪烁", async () => {
        await render(<ModalLoadingOverlay label="加载中..." />);
        expect(container.querySelector('[role="status"]')).toBeNull();
    });

    it("Spinner 支持独立朗读", async () => {
        await render(<Spinner label="生成中" />);
        expect(container.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe("生成中");
    });
});
