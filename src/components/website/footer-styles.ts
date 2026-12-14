/**
 * 全站页脚排版规范：统一 11px / font-light / 0.12em 字距 / muted 色系。
 * 首页、FAQ、测肤流程、结果页、后台登录等页面页脚共用本文件类名，避免样式漂移。
 * 证书面因深色底仅覆盖文字颜色（text-[#173E59]/75），字号/字重/字距保持一致。
 */
export const FOOTER_TEXT_CLASS =
    "text-[11px] font-light tracking-[0.12em] text-muted-foreground";

export const FOOTER_TYPE_CLASS = "text-[11px] font-light tracking-[0.12em]";

export const FOOTER_LINK_CLASS = "transition-colors hover:text-foreground";
