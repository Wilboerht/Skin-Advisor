import { PageLoadingScreen } from "@/components/ui/PageLoader";

/**
 * 结果页路由级加载态
 *
 * 使用方：/result 与 /reports/:id 的 loading.tsx。
 * 与全站其它路由 loading.tsx 保持一致：统一使用品牌色旋转圆环 + 加载文案，
 * 不再展示与结果页版式耦合的骨架占位，避免加载态与真实页面之间产生割裂感。
 */
export function ResultRouteLoading() {
    return (
        <div className="result-system-font-scope">
            <PageLoadingScreen />
        </div>
    );
}
