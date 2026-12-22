/**
 * 会员等级卡面背景图（普通 / 银 / 金 / 钻石），供会员中心、等级权益对比、
 * 积分商城余额卡等场景共用，保证等级视觉一致。
 */
export const MEMBERSHIP_CARD_BG_IMAGES: Record<string, string> = {
  REGULAR: "/images/membership-card-regular.png",
  SILVER: "/images/membership-card-silver.jpg",
  GOLD: "/images/membership-card-gold.png",
  ADVANCED: "/images/membership-card-gold.png",
  DIAMOND: "/images/membership-card-diamond.png",
};

export function getMembershipCardBgImage(level?: string | null): string | undefined {
  if (!level) return undefined;
  return MEMBERSHIP_CARD_BG_IMAGES[level.toUpperCase()];
}
