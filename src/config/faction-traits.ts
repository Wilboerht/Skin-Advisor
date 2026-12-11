/**
 * 8 大派系画像数据（设计稿 1.5 派系速览卡片）
 *
 * stability：肌肤稳定程度（0-100）
 * anxiety：护肤焦虑程度（0-100）
 *
 * 数值为编辑口径的静态画像，仅用于派系速览卡的对比展示；
 * 不参与测肤评分、报告结论或产品推荐计算。
 */
export interface FactionTrait {
    stability: number;
    anxiety: number;
}

export const FACTION_TRAITS: Record<string, FactionTrait> = {
    guardian: { stability: 78, anxiety: 24 },
    sensitive: { stability: 32, anxiety: 82 },
    minimalist: { stability: 88, anxiety: 18 },
    luxury: { stability: 70, anxiety: 40 },
    ageless: { stability: 74, anxiety: 48 },
    desert: { stability: 38, anxiety: 72 },
    oily: { stability: 45, anxiety: 66 },
    combination: { stability: 55, anxiety: 60 },
};

/** 派系速览轮播顺序：设计稿首屏为守护派 */
export const FACTION_SHOWCASE_ORDER = [
    "guardian",
    "sensitive",
    "minimalist",
    "luxury",
    "ageless",
    "desert",
    "oily",
    "combination",
] as const;

export function getFactionTrait(ipKey: string): FactionTrait {
    return FACTION_TRAITS[ipKey] ?? { stability: 50, anxiety: 50 };
}
