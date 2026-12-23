// 会员中心（AccountModal 系）共享样式：弹层壳、卡片、标题、说明文字统一收敛于此，
// 与全站弹层规范（GiftModal/SkinTypesModal：#FBF8F1 底、40px 圆角、暖调阴影）对齐

/** 弹层壳：背景/圆角/暖调阴影 */
export const ACCOUNT_SHELL =
  "bg-card rounded-t-[28px] sm:rounded-[2.5rem] shadow-dialog";

/** 内容卡：暖白底 + 暖色轻阴影 + 细描边（与弹层米底拉开层次差） */
export const ACCOUNT_CARD =
  "rounded-2xl border border-brand-charcoal/[0.08] bg-card shadow-[0_2px_12px_rgba(23,62,85,0.05)]";

/** 可点入口行（护肤档案/会员中心/安全中心）：卡片底 + hover 加深 + 焦点环 */
export const ACCOUNT_ENTRY_ROW =
  `${ACCOUNT_CARD} group w-full flex items-center justify-between px-4 py-3 text-[13px] tracking-[0.05em] ` +
  "text-brand-ink-soft hover:text-foreground hover:border-brand-charcoal/20 transition-colors cursor-pointer " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/30";

/** 面板标题（用户面板顶部） */
export const ACCOUNT_PANEL_TITLE =
  "text-[18px] md:text-[22px] font-medium leading-none tracking-wide text-foreground";

/** 区块标题（与全站弹层统一：16–17px medium） */
export const ACCOUNT_SECTION_TITLE =
  "text-[16px] pc:text-[17px] font-medium leading-[1.6] text-[var(--color-brand-charcoal)]";

/** 卡片/子区块标题 */
export const ACCOUNT_CARD_TITLE =
  "text-[15px] font-medium leading-[1.6] text-foreground";

/** 正文说明（与全站弹层统一：14px / 1.9） */
export const ACCOUNT_BODY_TEXT =
  "text-[14px] leading-[1.9] text-brand-charcoal-light";

/** 正文次要说明 */
export const ACCOUNT_BODY_MUTED =
  "text-[14px] font-light leading-[1.8] text-muted-foreground";

/** 次要说明文字（会员号/用量/进度等） */
export const ACCOUNT_MUTED_TEXT =
  "text-[12px] font-light text-muted-foreground tracking-[0.05em]";

/** 头像暖调阴影（替代冷灰 shadow-md） */
export const ACCOUNT_AVATAR_SHADOW = "shadow-[0_6px_16px_rgba(23,62,85,0.15)]";

/** 账户子页面表单：标签 / 提示 / 输入框 / 按钮统一规范 */
export const ACCOUNT_FORM_LABEL_CLASS =
  "mb-1.5 block text-[12.5px] font-normal tracking-[0.01em] text-brand-ink-soft";
export const ACCOUNT_FORM_HINT_CLASS =
  "text-[12.5px] font-light leading-[1.8] text-brand-ink-soft";
export const ACCOUNT_FORM_INPUT_CLASS =
  "h-11 rounded-[14px] border-brand-border/70 bg-brand-surface-warm/45 px-3.5 text-[14px] font-medium text-brand-charcoal shadow-none placeholder:font-light placeholder:text-brand-ink-soft/60 focus-visible:border-brand-charcoal/35 focus-visible:ring-2 focus-visible:ring-brand-charcoal/10 md:text-[14px]";
export const ACCOUNT_FORM_CODE_BUTTON_CLASS =
  "inline-flex h-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-brand-border/70 bg-card/60 px-4 text-[12.5px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 disabled:cursor-not-allowed disabled:opacity-50";
export const ACCOUNT_FORM_PRIMARY_BUTTON_CLASS =
  "inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-brand-selected px-5 text-[13.5px] font-medium tracking-[0.02em] text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
export const ACCOUNT_FORM_SECONDARY_BUTTON_CLASS =
  "inline-flex h-11 cursor-pointer items-center justify-center rounded-full border border-brand-border/70 bg-card/60 px-5 text-[13px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 disabled:cursor-not-allowed disabled:opacity-50";
