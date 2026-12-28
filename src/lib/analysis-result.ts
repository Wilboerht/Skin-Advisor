/**
 * 分析结果共享类型与工具函数
 * 同时被客户端组件和 API Route 使用，避免从 "use client" 组件导入服务端代码。
 */

import type { ConsultantReport } from "@/lib/advisor-utils";
import type { ProductPurchaseLink } from "@/lib/product-links";
import type { SafetyNotes } from "@/lib/report-safety";
import type { ReportV3 } from "@/lib/report/types";

/**
 * 上一次测肤摘要（趋势对比板块数据源）。
 * 登录用户由 /reports/:id 服务端从最近一次已完成会话解析（热层/归档冷层字段兼容）；
 * 游客由前端 localStorage 快照提供。
 */
export interface PreviousTestSummary {
    /** 上一次测肤的派系 key（8 个 IP），无则 null */
    persona?: string | null;
    /** 上一次综合评分（面部影像） */
    score?: number | null;
    /** 上一次肌肤年龄 */
    skinAge?: number | null;
    /** 上一次完成时间（ISO） */
    at?: string | null;
    /** 快照来源会话 ID：游客本地快照用于识别“快照是否就是当前报告自己”（同 session 视为首次） */
    sessionId?: string | null;
    /** 上一次关键维度分数：用于报告趋势对比（旧快照可能缺失） */
    dimensions?: {
        waterOil?: number | null;
        sensitivity?: number | null;
        skinTone?: number | null;
    } | null;
}

export interface ComprehensiveResult {
    skinProfile: {
        type: string;
        typeLabel: string;
        concerns: string[];
        skinAge?: number;
    };
    analysis: {
        summary: string;
        details: string[];
        lifestyleTips?: string[];
    };
    products?: Array<{
        id: string;
        name: string;
        category: string;
        reason: string;
        image: string;
        images?: string[] | null;
        price?: string;
        description?: string | null;
        ingredients?: string | null;
        keyIngredients?: string[];
        benefits?: string[];
        affiliateLinks?: Record<string, string> | null;
        purchaseLinks?: ProductPurchaseLink[] | null;
        origin?: string | null;
        capacity?: string | null;
        howToUse?: string | null;
        source?: "persona" | "algorithm" | "ai";
    }>;
    dataSource: "comprehensive" | "questionnaire" | "hybrid";
    persona?: string;
    expiresAt?: string;
    /** 分析完成时间（ISO），证书/报告展示用；缺省时前端不展示日期（避免把"查看时间"伪造成"测肤时间"） */
    analyzedAt?: string;
    /** 拍摄时肌肤状态（bare/sunscreen/washed/light_makeup/heavy_makeup），结果页提示用 */
    skinState?: string;
    /** 测肤时使用的昵称（analyze 落库；结果页/海报展示用） */
    nickname?: string;
    /** 本次分析会话 ID（本地缓存恢复/海报分享用） */
    sessionId?: string | null;
    /** 报告归属用户 ID（本地缓存跨账号隔离用；服务端记录不落库此字段） */
    userId?: string | null;
    /** 报告版本：2 = 顾问叙事报告（新结果恒为 2）；历史 v1 记录缺省，前端展示升级提示 */
    reportVersion?: number;
    /** 该会话是否已使用过性别不一致免费重试（服务端落库，跨设备可靠） */
    freeRetryUsed?: boolean;
    /** 顾问叙事报告数据（v2-only；历史 v1 记录无此字段） */
    consultantReport?: ConsultantReport;
    /** 安全与成分摘要（v2 起确定性生成；历史记录缺省） */
    safetyNotes?: SafetyNotes;
    /** ReportV3 领域模型（v3 起写入；历史 v1/v2 记录缺省） */
    reportV3?: ReportV3;
}

function normalizeDataSource(
    dataSource: unknown,
    source: unknown
): ComprehensiveResult["dataSource"] {
    const allowed = ["comprehensive", "questionnaire", "hybrid"] as const;
    if (typeof dataSource === "string" && allowed.includes(dataSource as typeof allowed[number])) {
        return dataSource as ComprehensiveResult["dataSource"];
    }

    const effective = typeof source === "string" ? source : dataSource;
    if (effective === "ai" || effective === "hybrid" || effective === "comprehensive") {
        return "comprehensive";
    }
    if (effective === "fallback") {
        return "questionnaire";
    }
    return "questionnaire";
}

function toFiniteNumber(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * 数组字段防御：旧脏数据可能是字符串/对象（如 details 存成整段文本），
 * 直接强转会让消费端 .map/.slice 抛错或把首字符当首条渲染；
 * 非数组一律归空，数组内非字符串元素剔除（同 normalizeConsultantReport 的 strengths 处理）。
 */
function toStringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((s): s is string => typeof s === "string") : [];
}

/**
 * 防御性归一化历史脏数据：旧记录可能缺 issues/strengths 数组或字段类型异常，
 * 强转前补齐安全默认，保证组件渲染假设成立。
 */
function normalizeSafetyNotes(raw: unknown): SafetyNotes | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const record = raw as Record<string, unknown>;
    const notes: SafetyNotes = {
        excluded: toStringArray(record.excluded),
        actives: toStringArray(record.actives),
        conflicts: toStringArray(record.conflicts),
        patchTest: typeof record.patchTest === "string" ? record.patchTest : "",
        sunProtection: typeof record.sunProtection === "string" ? record.sunProtection : "",
        whenToSeeDoctor: toStringArray(record.whenToSeeDoctor),
    };
    const hasContent = notes.excluded.length > 0
        || notes.actives.length > 0
        || notes.conflicts.length > 0
        || notes.patchTest.length > 0
        || notes.sunProtection.length > 0
        || notes.whenToSeeDoctor.length > 0;
    return hasContent ? notes : undefined;
}

function normalizeReportV3(raw: unknown): ReportV3 | undefined {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const record = raw as Record<string, unknown>;
    // 只接受明确 v3 schema 的对象；旧字段/脏数据不误判
    if (record.schemaVersion !== 3) return undefined;
    return record as unknown as ReportV3;
}

function normalizeConsultantReport(raw: unknown): ConsultantReport | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const record = raw as Record<string, unknown>;
    const issues = (Array.isArray(record.issues) ? record.issues : [])
        .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
        .map((i) => ({
            ...i,
            // ConsultantReport 会直接 .trim()：历史 v2 报告缺该字段时整页会崩
            medicalBoundary: typeof i.medicalBoundary === "string" ? i.medicalBoundary : "",
            relatedDimensions: Array.isArray(i.relatedDimensions) ? i.relatedDimensions : [],
        }));
    return {
        ...(record as unknown as ConsultantReport),
        overview: typeof record.overview === "string" ? record.overview : "",
        issues,
        strengths: Array.isArray(record.strengths)
            ? record.strengths.filter((s): s is string => typeof s === "string")
            : [],
        routineNote: typeof record.routineNote === "string" ? record.routineNote : undefined,
    } as ConsultantReport;
}

/**
 * 标准化 analysisResult 数据结构，兼容新旧两种格式：
 * - 新格式: { skinProfile, analysis, products, dataSource }
 * - 旧格式: { skinAnalysis, faceAnalysis, products, ... }
 */
/**
 * 是否为“可展示的完整报告”，用于区分 face-analyze 写入的中间态
 * （analysisResult 只有 faceAnalysis）与 v2/旧 v1 完整报告。
 */
export function isCompletedAnalysisResult(raw: unknown): boolean {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    const record = raw as Record<string, unknown>;
    // v2/v3：reportVersion 为数字时统一按 >=2 兼容，避免未来版本再次被误判为未完成
    if (typeof record.reportVersion === "number" && record.reportVersion >= 2) return true;
    if (record.reportV3 != null && typeof record.reportV3 === "object") return true;
    if (record.consultantReport != null && typeof record.consultantReport === "object") return true;
    // 旧 v1 报告：没有 reportVersion，但有肤质/分析主体
    return record.skinProfile != null || record.skinAnalysis != null || record.analysis != null;
}

export function normalizeAnalysisResult(raw: unknown): ComprehensiveResult | null {
    if (!raw || typeof raw !== 'object') return null;
    const record = raw as Record<string, unknown>;

    const skinProfile = (record.skinProfile as Record<string, unknown> | undefined) || (record.skinAnalysis as Record<string, unknown> | undefined);
    const analysis = (record.analysis as Record<string, unknown> | undefined) || (record.skinAnalysis as Record<string, unknown> | undefined);

    return {
        skinProfile: {
            // 历史脏数据里 type/typeLabel 可能是数字/对象，直接 || 会把非字符串传给
            // matchCharacterIP、ShareCard 等消费端并触发 .trim 崩溃。
            type: typeof skinProfile?.type === "string"
                ? skinProfile.type
                : typeof skinProfile?.skinType === "string"
                    ? skinProfile.skinType
                    : "combination",
            typeLabel: typeof skinProfile?.typeLabel === "string"
                ? skinProfile.typeLabel
                : typeof skinProfile?.skinTypeLabel === "string"
                    ? skinProfile.skinTypeLabel
                    : "混合性肌肤",
            concerns: toStringArray(skinProfile?.concerns),
            skinAge: toFiniteNumber(skinProfile?.skinAge),
        },
        analysis: {
            summary: (analysis?.summary as string | undefined) || "分析完成。",
            details: toStringArray(analysis?.details),
            lifestyleTips: toStringArray(analysis?.lifestyleTips),
        },
        dataSource: normalizeDataSource(record.dataSource, record.source),
        products: Array.isArray(record.products)
            ? record.products.filter((p): p is NonNullable<ComprehensiveResult["products"]>[number] =>
                !!p && typeof p === "object")
            : [],
        persona: typeof record.persona === "string" ? record.persona : undefined,
        expiresAt: record.expiresAt as string | undefined,
        analyzedAt: record.analyzedAt as string | undefined,
        skinState: typeof record.skinState === "string" ? record.skinState : undefined,
        nickname: typeof record.nickname === "string" ? record.nickname : undefined,
        sessionId: typeof record.sessionId === "string"
            ? record.sessionId
            : record.sessionId === null
                ? null
                : undefined,
        userId: typeof record.userId === "string"
            ? record.userId
            : record.userId === null
                ? null
                : undefined,
        reportVersion: typeof record.reportVersion === "number" ? record.reportVersion : undefined,
        freeRetryUsed: record.freeRetryUsed === true ? true : undefined,
        consultantReport: normalizeConsultantReport(record.consultantReport),
        safetyNotes: normalizeSafetyNotes(record.safetyNotes),
        reportV3: normalizeReportV3(record.reportV3),
    };
}
