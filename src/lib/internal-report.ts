/**
 * 内部接口：从会话 analysisResult 快照中提取报告摘要
 * 供企业微信 AI 客服（wecom-ai-bot）通过 x-internal-key 调用，
 * 仅返回护肤档案所需的少量字段，不暴露人脸图片等敏感数据。
 */
import { normalizeAnalysisResult } from "@/lib/analysis-result";
import {
    extractQuestionnaireProfile,
    getDimensionScores,
    getIssueList,
    type DimensionScoreItem,
    type QuestionnaireProfile,
    type ReportIssue,
} from "@/lib/advisor-report-text";
import { getSkinTypeLabel } from "@/lib/advisor-utils";

export interface ReportSummary {
    found: boolean;
    sessionId?: string;
    nickname?: string;
    gender?: "male" | "female" | null;
    skinType?: string;
    skinTypeLabel?: string;
    skinAge?: number | null;
    overallScore?: number | null;
    /** 真实聚合百分位（与前端证书同口径）；样本不足/聚合失败时为 null，不伪造 */
    percentile?: number | null;
    /** 重点问题（<70 分维度，最多 3 项） */
    issues?: ReportIssue[];
    /** 完整维度评分（全部十维，含正常项） */
    dimensions?: DimensionScoreItem[];
    /** AI 分析得出的肌肤问题标签（questionnaire 模式下 issues 为空时的兜底） */
    concerns?: string[];
    /** 问卷档案（过敏史/孕期/医美/生活方式/预算等，已标签化） */
    questionnaire?: QuestionnaireProfile;
    /** 数据来源：comprehensive（问卷+扫脸）/ questionnaire（纯问卷）/ hybrid */
    dataSource?: string;
    /** 测肤会话创建时间（ISO 8601，由 route 层从数据库补充，非 analysisResult 快照内容） */
    createdAt?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== "object") return null;
    return value as Record<string, unknown>;
}

function readGender(
    raw: Record<string, unknown>,
    answers: unknown
): "male" | "female" | null {
    const answersRecord = asRecord(answers);
    const qGender = answersRecord?.gender;
    if (qGender === "male" || qGender === "female") return qGender;

    const faceAnalysis = asRecord(raw.faceAnalysis);
    const aiGender = asRecord(faceAnalysis?.gender);
    const value = aiGender?.value;
    if (value === "male" || value === "female") return value;

    return null;
}

/**
 * 从会话快照提取报告摘要。
 * @param raw analysisResult JSON
 * @param sessionId 会话 ID
 * @param answers 问卷答案 JSON（可选，取问卷性别等）
 * @param percentile 真实聚合百分位（可选；由调用方用 getScoreDistribution 计算，缺省为 null 不展示）
 */
export function extractReportSummary(
    raw: unknown,
    sessionId: string,
    answers?: unknown,
    percentile?: number | null,
    options: { includeSensitiveQuestionnaire?: boolean } = {}
): ReportSummary {
    const record = asRecord(raw);
    const hasProfileData = !!record && !!(record.skinProfile || record.skinAnalysis);
    const result = hasProfileData ? normalizeAnalysisResult(raw) : null;
    const faceAnalysis = record ? asRecord(record.faceAnalysis) : null;

    if (!result && !faceAnalysis) {
        return { found: false };
    }

    const overallScore =
        typeof faceAnalysis?.overallScore === "number" ? faceAnalysis.overallScore : null;

    const faceSkinAge = asRecord(faceAnalysis?.skinAge);
    const skinAge =
        typeof result?.skinProfile.skinAge === "number"
            ? result.skinProfile.skinAge
            : typeof faceSkinAge?.estimated === "number"
              ? faceSkinAge.estimated
              : null;

    const dimensions = faceAnalysis?.dimensions as
        | Record<string, { score?: number } | undefined>
        | undefined;

    const concerns = result?.skinProfile.concerns;
    const questionnaire = extractQuestionnaireProfile(asRecord(answers));
    // 内部摘要会进入企业微信/商城侧，默认不透传健康敏感字段；
    // 如业务确需完整档案，应走单独授权与专用接口。
    if (!options.includeSensitiveQuestionnaire) {
        delete questionnaire.allergies;
        delete questionnaire.pregnancy;
        delete questionnaire.menstrualCycle;
        delete questionnaire.medicalBeauty;
    }
    const dataSource = result?.dataSource ??
        (typeof record?.dataSource === "string" ? record.dataSource : undefined);

    return {
        found: true,
        sessionId,
        nickname: typeof record?.nickname === "string" ? record.nickname : undefined,
        gender: readGender(record ?? {}, answers),
        skinType: result?.skinProfile.type,
        skinTypeLabel: result ? getSkinTypeLabel(result.skinProfile.type) : undefined,
        skinAge,
        overallScore,
        percentile:
            overallScore !== null && typeof percentile === "number"
                ? percentile
                : null,
        issues: getIssueList(dimensions),
        dimensions: getDimensionScores(dimensions),
        concerns: concerns && concerns.length > 0 ? concerns : undefined,
        questionnaire: Object.keys(questionnaire).length > 0 ? questionnaire : undefined,
        dataSource,
    };
}
