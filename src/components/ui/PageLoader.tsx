/**
 * 全站统一加载动画：品牌色旋转圆环 + 加载文案。
 * 供路由级 loading.tsx 与区块级加载态复用，避免各处使用骨架或不同 spinner 样式。
 */
interface PageLoadingProps {
    /** 加载文案，默认「加载中...」 */
    label?: string;
}

export function PageLoadingIndicator({ label = "加载中..." }: PageLoadingProps) {
    return (
        <div className="text-center">
            <div
                aria-hidden="true"
                className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-2 border-brand-bronze border-t-transparent"
            />
            <p className="text-[13px] font-light tracking-wide text-brand-ink-soft">{label}</p>
        </div>
    );
}

export function PageLoadingScreen({ label = "加载中..." }: PageLoadingProps) {
    return (
        <div
            role="status"
            aria-live="polite"
            className="flex min-h-dvh items-center justify-center bg-brand-canvas"
        >
            <PageLoadingIndicator label={label} />
        </div>
    );
}
