/**
 * 全站模态框圆角规范：
 * - 移动端 28px
 * - 桌面端 40px（2.5rem）
 * 与登录模态框 / 账户弹层保持一致。
 */
export const MODAL_RADIUS = "rounded-[28px] sm:rounded-[40px]";

/** 移动端底部弹层：只保留上圆角，桌面端恢复四角 */
export const MODAL_BOTTOM_SHEET_RADIUS = "max-sm:rounded-b-none";

export const SHEET_SIDE_RADIUS = {
    right: "rounded-l-[28px] sm:rounded-l-[40px]",
    left: "rounded-r-[28px] sm:rounded-r-[40px]",
    top: "rounded-b-[28px] sm:rounded-b-[40px]",
    bottom: "rounded-t-[28px] sm:rounded-t-[40px]",
} as const;

/**
 * 全站模态框关闭按钮统一规范：
 * - 统一 36px 圆形热区 + 20px 线性 X（strokeWidth 1.5），aria-label 统一「关闭」
 * - 沉浸式弹层（ShowcaseDialog）：放在卡片外、视口右上角，深色遮罩上用浅色半透明圆底
 * - 面板/对话框（AccountModal / ResponsiveDialog / Sheet）：放在面板内右上角，柔和 hover 圆底
 */
export const MODAL_CLOSE_OUTSIDE_CLASS =
    "fixed right-8 top-8 z-20 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60";

export const MODAL_CLOSE_INSIDE_CLASS =
    "flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-brand-ink-soft transition-colors hover:bg-brand-charcoal/[0.06] hover:text-brand-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/30 disabled:pointer-events-none";

export const MODAL_CLOSE_ICON_CLASS = "h-5 w-5";

/**
 * 弹层正文排版规范（PC 沉浸式弹层统一以「常见问题」为基准）：
 * - 标题/问题：17px / 1.6 / brand-charcoal
 * - 正文/答案：14px / 1.9 / brand-charcoal-light
 * - 辅助说明：12px / 1.7 / muted-foreground
 */
export const MODAL_HEADING_TEXT_CLASS =
    "text-[17px] font-normal leading-[1.6] text-brand-charcoal";
export const MODAL_BODY_TEXT_CLASS =
    "text-[14px] leading-[1.9] text-brand-charcoal-light";
export const MODAL_META_TEXT_CLASS =
    "text-[12px] leading-[1.7] text-muted-foreground";

/**
 * 问卷页 / 扫脸页二次确认底部抽屉统一排版：
 * - 头尾去掉分割线，标题与正文紧凑衔接
 * - 底部按钮栏预留 iOS 安全区，避免被浏览器底栏遮挡
 */
export const FLOW_CONFIRM_SHEET_HEADER_CLASS = "border-b-0 pb-1 pt-5";
export const FLOW_CONFIRM_SHEET_BODY_CLASS = "px-6 pb-4 pt-1.5";
export const FLOW_CONFIRM_SHEET_FOOTER_CLASS =
    "grid grid-cols-2 gap-3 border-t-0 px-6 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-2";
export const FLOW_CONFIRM_SHEET_TEXT_CLASS =
    "text-[13.5px] leading-[1.75] text-brand-charcoal-light";
