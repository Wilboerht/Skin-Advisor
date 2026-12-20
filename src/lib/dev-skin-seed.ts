/**
 * 本地开发预览：为 dev-preview 账号写入「测肤档案」演示数据
 * （完成态测肤会话 + SkinAssessment 汇总 + 完整报告快照）。
 *
 * 仅在 NODE_ENV !== "production" 时由 /api/dev/login 调用，
 * 使用固定 sessionId 幂等 upsert，每次登录刷新相对当前时间的历史日期。
 */
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { buildSkinAssessment } from "@/lib/report/assessment";
import {
    VISION_DIMENSION_KEYS,
    VISION_SCORING_VERSION,
    ZONE_NUMERIC_KEYS,
    gradeFromScore,
    type VisionDimensionKey,
} from "@/lib/vision-scoring";
import { MOCK_FACE_ANALYSIS, MOCK_RESULT } from "@/app/(advisor)/result/mock-result";
import type {
    DimensionScore,
    FaceAnalysisResult,
    ZoneAnalysis,
    ZoneData,
} from "@/lib/advisor-utils";
import type { ComprehensiveResult } from "@/lib/analysis-result";

type ZoneKey = keyof ZoneAnalysis;
type ZoneMetricKey = (typeof ZONE_NUMERIC_KEYS)[number];

interface DevSkinProfile {
    offsetDays: number;
    time: string;
    score: number;
    persona: string;
    typeLabel: string;
    skinAge: number;
    concerns: string[];
    primaryConcern: string;
}

const DEV_SKIN_PROFILES: DevSkinProfile[] = [
    { offsetDays: 0, time: "09:20", score: 84, persona: "combination", typeLabel: "混合派 · 混合偏干肌", skinAge: 26, concerns: ["外油内干", "T区出油"], primaryConcern: "hydration" },
    { offsetDays: 3, time: "21:15", score: 82, persona: "combination", typeLabel: "混合派 · 混合性肌肤", skinAge: 27, concerns: ["T区出油", "毛孔粗大"], primaryConcern: "oil_control" },
    { offsetDays: 7, time: "08:40", score: 79, persona: "combination", typeLabel: "混合派 · 混合性肌肤", skinAge: 27, concerns: ["暗沉提亮", "毛孔粗大"], primaryConcern: "dullness" },
    { offsetDays: 12, time: "22:05", score: 77, persona: "oily", typeLabel: "油条派 · 混合偏油肌", skinAge: 28, concerns: ["出油", "黑头闭口"], primaryConcern: "oil_control" },
    { offsetDays: 18, time: "10:10", score: 74, persona: "oily", typeLabel: "油条派 · 油性肌肤", skinAge: 28, concerns: ["出油", "毛孔粗大"], primaryConcern: "oil_control" },
    { offsetDays: 25, time: "20:30", score: 72, persona: "sensitive", typeLabel: "敏敏派 · 敏感型肌肤", skinAge: 29, concerns: ["泛红", "屏障薄弱"], primaryConcern: "sensitivity" },
    { offsetDays: 33, time: "09:05", score: 70, persona: "sensitive", typeLabel: "敏敏派 · 敏感型肌肤", skinAge: 29, concerns: ["泛红", "干燥缺水"], primaryConcern: "sensitivity" },
    { offsetDays: 42, time: "21:45", score: 68, persona: "oily", typeLabel: "油条派 · 混合偏油肌", skinAge: 30, concerns: ["出油", "暗沉"], primaryConcern: "dullness" },
];

const LATEST_SCORE = DEV_SKIN_PROFILES[0].score;

const DIMENSION_BASE: Record<VisionDimensionKey, number> = {
    waterOil: 76,
    skinTone: 80,
    spots: 85,
    wrinkles: 79,
    uvDamage: 86,
    sensitivity: 71,
    darkCircles: 74,
    firmness: 80,
    acne: 78,
    radiance: 82,
};

const DIMENSION_TREND_FACTOR: Record<VisionDimensionKey, number> = {
    waterOil: 1.1,
    skinTone: 0.8,
    spots: 0.5,
    wrinkles: 0.6,
    uvDamage: 0.4,
    sensitivity: 1.3,
    darkCircles: 1.0,
    firmness: 0.7,
    acne: 1.2,
    radiance: 0.9,
};

const DIMENSION_DETAILS: Record<VisionDimensionKey, string> = {
    waterOil: "T 区轻微出油，两颊水润度良好",
    skinTone: "整体肤色均匀，局部略暗",
    spots: "未见明显色斑，防晒到位",
    wrinkles: "无明显干纹细纹",
    uvDamage: "光老化程度较低",
    sensitivity: "两颊轻微泛红，屏障偏薄",
    darkCircles: "眼周轻度暗沉",
    firmness: "弹性良好，轮廓紧致",
    acne: "鼻翼轻微毛孔粗大，少见痘痘",
    radiance: "光泽度中等偏上",
};

const ZONE_KEYS: ZoneKey[] = ["forehead", "tZone", "leftCheek", "rightCheek", "eyeArea", "jawline"];

const ZONE_BASE: Record<ZoneKey, Record<ZoneMetricKey, number>> = {
    forehead: { oil: 72, texture: 80, wrinkles: 82, spots: 86, redness: 78, darkCircles: 70, firmness: 81, contour: 80 },
    tZone: { oil: 66, texture: 72, wrinkles: 79, spots: 82, redness: 72, darkCircles: 68, firmness: 80, contour: 78 },
    leftCheek: { oil: 74, texture: 76, wrinkles: 80, spots: 80, redness: 68, darkCircles: 72, firmness: 79, contour: 79 },
    rightCheek: { oil: 75, texture: 75, wrinkles: 80, spots: 79, redness: 67, darkCircles: 73, firmness: 78, contour: 78 },
    eyeArea: { oil: 78, texture: 73, wrinkles: 74, spots: 76, redness: 76, darkCircles: 64, firmness: 75, contour: 74 },
    jawline: { oil: 76, texture: 78, wrinkles: 81, spots: 83, redness: 78, darkCircles: 72, firmness: 80, contour: 82 },
};

const ZONE_TEXT: Record<ZoneKey, { condition: string; advice: string }> = {
    forehead: { condition: "状态稳定，无明显问题", advice: "维持当前护理节奏即可" },
    tZone: { condition: "毛孔轻微粗大", advice: "温和清洁，避免过度去脂" },
    leftCheek: { condition: "轻度泛红", advice: "加强保湿修护，减少刺激" },
    rightCheek: { condition: "轻度泛红，与左颊对称", advice: "同左颊，保持修护节奏" },
    eyeArea: { condition: "轻度暗沉", advice: "规律作息，配合眼周提亮" },
    jawline: { condition: "状态良好", advice: "注意卸妆彻底，避免残留" },
};

function clampScore(value: number): number {
    return Math.min(100, Math.max(0, Math.round(value)));
}

/** 按东八区日历日 + 指定时刻生成完成时间；当天记录若晚于当前时间则回退到当前时间前 20 分钟 */
function shanghaiCompletedAt(offsetDays: number, time: string, now: Date): Date {
    if (offsetDays === 0) {
        const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000);
        const dateStr = shifted.toISOString().slice(0, 10);
        const candidate = new Date(`${dateStr}T${time}:00+08:00`);
        const latestAllowed = now.getTime() - 20 * 60 * 1000;
        return candidate.getTime() > latestAllowed ? new Date(latestAllowed) : candidate;
    }
    const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000 - offsetDays * 24 * 60 * 60 * 1000);
    const dateStr = shifted.toISOString().slice(0, 10);
    return new Date(`${dateStr}T${time}:00+08:00`);
}

function buildDimensions(profile: DevSkinProfile, index: number): FaceAnalysisResult["dimensions"] {
    const scoreDelta = profile.score - LATEST_SCORE;
    const dimensions = {} as Record<VisionDimensionKey, DimensionScore>;
    VISION_DIMENSION_KEYS.forEach((key, keyIndex) => {
        const wobble = ((index * 7 + keyIndex * 3) % 5) - 2;
        const score = clampScore(DIMENSION_BASE[key] + scoreDelta * DIMENSION_TREND_FACTOR[key] + wobble);
        dimensions[key] = {
            score,
            percentile: Math.max(1, Math.min(99, score - 8)),
            grade: gradeFromScore(score),
            details: DIMENSION_DETAILS[key],
            confidence: 0.86,
            ...(key === "acne"
                ? { blackheads: clampScore(score + 3), pimples: clampScore(score + 8) }
                : {}),
        };
    });
    return dimensions as FaceAnalysisResult["dimensions"];
}

function buildZoneAnalysis(profile: DevSkinProfile, index: number): ZoneAnalysis {
    const scoreDelta = profile.score - LATEST_SCORE;
    const zones = {} as Record<ZoneKey, ZoneData>;
    ZONE_KEYS.forEach((zoneKey, zoneIndex) => {
        const metrics: Partial<Record<ZoneMetricKey, number>> = {};
        ZONE_NUMERIC_KEYS.forEach((metricKey, metricIndex) => {
            const wobble = ((index * 5 + zoneIndex * 3 + metricIndex * 4) % 5) - 2;
            metrics[metricKey] = clampScore(ZONE_BASE[zoneKey][metricKey] + scoreDelta * 0.9 + wobble);
        });
        zones[zoneKey] = {
            ...ZONE_TEXT[zoneKey],
            ...metrics,
            confidence: 0.85,
        };
    });
    return zones;
}

function buildFaceAnalysis(profile: DevSkinProfile, index: number): FaceAnalysisResult {
    const dimensions = buildDimensions(profile, index);
    return {
        skinType: {
            type: profile.persona,
            confidence: 0.88,
            description: profile.typeLabel,
        },
        skinAge: {
            estimated: profile.skinAge,
            range: [profile.skinAge - 2, profile.skinAge + 2],
            factors: ["光老化程度低", "弹性良好", "作息规律"],
        },
        scoring: {
            version: VISION_SCORING_VERSION,
            overallScore: profile.score,
            scoredDimensions: 10,
            totalDimensions: 10,
            lowConfidenceDimensions: [],
            notVisibleDimensions: [],
            insufficient: false,
        },
        gender: { value: "female", confidence: 0.92 },
        dimensions,
        overallScore: profile.score,
        summary: `您的肌肤综合评分 ${profile.score} 分，当前属于「${profile.typeLabel}」。整体状态${profile.score >= 80 ? "良好" : "平稳"}，建议以${profile.concerns[0]}为护理重点，持续观察复测。`,
        recommendations: MOCK_FACE_ANALYSIS.recommendations,
        skinConditions: MOCK_FACE_ANALYSIS.skinConditions,
        zoneAnalysis: buildZoneAnalysis(profile, index),
    };
}

function buildAnalysisResult(
    profile: DevSkinProfile,
    faceAnalysis: FaceAnalysisResult,
    completedAt: Date
): ComprehensiveResult & { faceAnalysis: FaceAnalysisResult } {
    return {
        ...MOCK_RESULT,
        skinProfile: {
            type: profile.persona,
            typeLabel: profile.typeLabel,
            concerns: profile.concerns,
            skinAge: profile.skinAge,
        },
        analysis: {
            summary: `本次测肤综合评分 ${profile.score} 分，肌肤类型为「${profile.typeLabel}」。${profile.score >= 80 ? "整体状态良好" : "状态整体平稳"}，近期护理重点：${profile.concerns.join("、")}。`,
            details: MOCK_RESULT.analysis.details,
            lifestyleTips: MOCK_RESULT.analysis.lifestyleTips,
        },
        dataSource: "comprehensive",
        persona: profile.persona,
        analyzedAt: completedAt.toISOString(),
        reportVersion: 2,
        consultantReport: MOCK_RESULT.consultantReport
            ? {
                ...MOCK_RESULT.consultantReport,
                overview: `整体看你的底子不错，本次综合评分 ${profile.score} 分。重点围绕${profile.concerns[0]}做针对性护理，先稳住基础修护节奏，再逐步叠加功效。`,
            }
            : undefined,
        faceAnalysis,
    };
}

export async function seedDevSkinRecords(userId: string): Promise<void> {
    const now = new Date();

    for (let index = 0; index < DEV_SKIN_PROFILES.length; index++) {
        const profile = DEV_SKIN_PROFILES[index];
        const sessionId = `dev-preview-skin-${index + 1}`;
        const completedAt = shanghaiCompletedAt(profile.offsetDays, profile.time, now);
        const startedAt = new Date(completedAt.getTime() - 8 * 60 * 1000);
        const expiresAt = new Date(completedAt.getTime() + 90 * 24 * 60 * 60 * 1000);
        const faceAnalysis = buildFaceAnalysis(profile, index);
        const analysisResult = buildAnalysisResult(profile, faceAnalysis, completedAt);
        const answers = {
            ageRange: "25-30",
            primaryConcern: profile.primaryConcern,
            medicalBeauty: "none",
            skincareLevel: "basic",
            skincareFrequency: "daily",
            budget: "300-600",
            gender: "female",
        };

        const sessionData = {
            userId,
            startedAt,
            questionnaireStartedAt: startedAt,
            questionnaireCompletedAt: new Date(completedAt.getTime() - 6 * 60 * 1000),
            faceScanStartedAt: new Date(completedAt.getTime() - 5 * 60 * 1000),
            faceScanCompletedAt: new Date(completedAt.getTime() - 2 * 60 * 1000),
            analysisStartedAt: new Date(completedAt.getTime() - 2 * 60 * 1000),
            analysisCompletedAt: completedAt,
            resultViewedAt: completedAt,
            completedAt,
            expiresAt,
            faceScanUsed: true,
            faceScanSkipped: false,
            analysisSource: "hybrid",
            analysisResult: analysisResult as unknown as Prisma.InputJsonValue,
            answers: answers as unknown as Prisma.InputJsonValue,
            archivedAt: null,
        };

        await prisma.advisorSession.upsert({
            where: { sessionId },
            update: sessionData,
            create: { sessionId, ...sessionData },
        });

        const assessment = buildSkinAssessment({
            sessionId,
            userId,
            completedAt,
            rawResult: analysisResult,
            faceAnalysis,
        });
        if (!assessment) continue;
        const assessmentData = {
            ...assessment,
            dimensions: assessment.dimensions as unknown as Prisma.InputJsonValue,
            zones: assessment.zones as unknown as Prisma.InputJsonValue,
            conditions: assessment.conditions as unknown as Prisma.InputJsonValue,
            findings: assessment.findings as unknown as Prisma.InputJsonValue,
            lowConfidence: assessment.lowConfidence as unknown as Prisma.InputJsonValue,
            notVisible: assessment.notVisible as unknown as Prisma.InputJsonValue,
        };
        await prisma.skinAssessment.upsert({
            where: { sessionId },
            update: assessmentData,
            create: assessmentData,
        });
    }
}
