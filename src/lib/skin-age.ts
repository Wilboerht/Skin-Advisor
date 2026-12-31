/**
 * 肌肤年龄（skinAge）年龄段锚定与钳制
 *
 * 视觉模型只凭照片估算肌龄时容易系统性偏低（尤其东亚人脸/正面光线），
 * 因此用问卷年龄段做先验锚点：允许比实际年龄段年轻/年长一定幅度，但不允许离谱偏离。
 */

export interface AgeRangeBounds {
    min: number;
    max: number;
}

const AGE_RANGE_BOUNDS: Record<string, AgeRangeBounds> = {
    under20: { min: 16, max: 20 },
    "20-25": { min: 20, max: 25 },
    "26-30": { min: 26, max: 30 },
    "31-40": { min: 31, max: 40 },
    "41-50": { min: 41, max: 50 },
    // 50+ 为开放式区间，上限放宽到 75，避免把 60+ 用户肌龄压得过低
    above50: { min: 50, max: 75 },
};

/** 肌肤年龄允许相对实际年龄段上下浮动的最大年数 */
export const SKIN_AGE_TOLERANCE_YEARS = 5;

const GLOBAL_SKIN_AGE_MIN = 10;
const GLOBAL_SKIN_AGE_MAX = 80;

export function getAgeRangeBounds(ageRange?: string): AgeRangeBounds | null {
    if (!ageRange) return null;
    return AGE_RANGE_BOUNDS[ageRange] ?? null;
}

/** 结合问卷年龄段得到允许的肌肤年龄范围（未提供年龄段时返回 null，仅做全局 10-80 钳制） */
export function getSkinAgeAllowedRange(ageRange?: string): AgeRangeBounds | null {
    const bounds = getAgeRangeBounds(ageRange);
    if (!bounds) return null;
    return {
        min: Math.max(GLOBAL_SKIN_AGE_MIN, bounds.min - SKIN_AGE_TOLERANCE_YEARS),
        max: Math.min(GLOBAL_SKIN_AGE_MAX, bounds.max + SKIN_AGE_TOLERANCE_YEARS),
    };
}

export function clampSkinAgeToAgeRange(estimated: number, ageRange?: string): number {
    const rounded = Math.round(estimated);
    const globalClamped = Math.min(GLOBAL_SKIN_AGE_MAX, Math.max(GLOBAL_SKIN_AGE_MIN, rounded));
    const allowed = getSkinAgeAllowedRange(ageRange);
    if (!allowed) return globalClamped;
    return Math.min(allowed.max, Math.max(allowed.min, globalClamped));
}

/**
 * 就地钳制视觉/报告结果里的 skinAge（对象结构：{ estimated, range?, factors? }）
 * 同时把 ±2 的参考区间重算到钳制后的年龄上，避免 estimated 与 range 不一致。
 */
export function clampSkinAgeInAnalysis(analysis: unknown, ageRange?: string): void {
    if (!analysis || typeof analysis !== "object") return;
    const record = analysis as Record<string, unknown>;
    const skinAge = record.skinAge as { estimated?: unknown; range?: unknown } | undefined;
    if (!skinAge || typeof skinAge !== "object") return;
    const raw = typeof skinAge.estimated === "number" && Number.isFinite(skinAge.estimated)
        ? skinAge.estimated
        : undefined;
    if (raw === undefined) return;
    const estimated = clampSkinAgeToAgeRange(raw, ageRange);
    skinAge.estimated = estimated;
    skinAge.range = [Math.max(GLOBAL_SKIN_AGE_MIN, estimated - 2), Math.min(GLOBAL_SKIN_AGE_MAX, estimated + 2)];
}

/** 直接从分析结果对象读取并返回钳制后的肌肤年龄（不修改原对象） */
export function resolveClampedSkinAge(estimated: unknown, ageRange?: string): number | undefined {
    if (typeof estimated !== "number" || !Number.isFinite(estimated)) return undefined;
    return clampSkinAgeToAgeRange(estimated, ageRange);
}
