/**
 * 会员等级卡面背景图（普通 / 银 / 金 / 钻石），供会员中心、等级权益对比、
 * 积分商城余额卡等场景共用，保证等级视觉一致。
 */
export const MEMBERSHIP_CARD_BG_IMAGES: Record<string, string> = {
  REGULAR: "/images/membership-card-regular.webp",
  SILVER: "/images/membership-card-silver.webp",
  GOLD: "/images/membership-card-gold.webp",
  ADVANCED: "/images/membership-card-gold.webp",
  DIAMOND: "/images/membership-card-diamond.webp",
};

export function getMembershipCardBgImage(level?: string | null): string | undefined {
  if (!level) return undefined;
  return MEMBERSHIP_CARD_BG_IMAGES[level.toUpperCase()];
}

/** 会员卡边缘线框：会员中心与积分商城顶部卡共用，保证等级色与边框一致 */
export const MEMBERSHIP_CARD_BORDER_CLASSES: Record<string, string> = {
  REGULAR: "border-border/60",
  SILVER: "border-border/70",
  GOLD: "border-brand-warning/30",
  ADVANCED: "border-brand-warning/30",
  DIAMOND: "border-brand-azure/30",
};

export function getMembershipCardBorderClass(level?: string | null): string {
  const key = (level ?? "REGULAR").toUpperCase();
  return MEMBERSHIP_CARD_BORDER_CLASSES[key] ?? MEMBERSHIP_CARD_BORDER_CLASSES.REGULAR;
}
