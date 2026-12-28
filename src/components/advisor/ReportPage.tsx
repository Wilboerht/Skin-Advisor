"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { FaceAnalysisResult } from "@/lib/advisor-utils";
import type { ComprehensiveResult, PreviousTestSummary } from "@/lib/analysis-result";
import { DIMENSION_LABELS } from "@/lib/advisor-labels";
import { buildRoutinePlan } from "@/lib/routine-plan";
import { buildRetestReminderIcs } from "@/lib/retest-reminder";
import type { ProductCardData } from "./ProductCard";
import { ProductRecommendationSection } from "./ProductRecommendationSection";
import { AdvisorServiceSection } from "./AdvisorServiceSection";
import { ReportFeedback } from "./ReportFeedback";
import { LegacyReportDetails } from "./LegacyReportDetails";
import { ReportHeader, type ReportTabId, type ReportTabItem } from "./report/ReportHeader";
import { ReportPanel } from "./report/ReportPanel";
import { ConclusionTab } from "./report/tabs/ConclusionTab";
import { ConclusionSafety } from "./report/tabs/ConclusionSafety";
import { EvidenceTab } from "./report/tabs/EvidenceTab";
import { DiagnosisTab } from "./report/tabs/DiagnosisTab";
import { RoutineTab } from "./report/tabs/RoutineTab";
import { RoutineRetest } from "./report/tabs/RoutineRetest";

interface ReportPageProps {
    result: ComprehensiveResult;
    faceAnalysis: FaceAnalysisResult | null;
    nickname: string;
    previousSummary?: PreviousTestSummary | null;
    sessionId?: string;
    onOpenDiary?: () => void;
    onBackToCertificate: () => void;
    onProductClick?: (productId: string) => void;
    onLogin?: () => void;
    onOpenMembership?: () => void;
}

const TAB_LABELS: Record<ReportTabId, string> = {
    conclusion: "结论与评分",
    evidence: "检测数据",
    diagnosis: "问题诊断",
    routine: "每日方案",
    products: "产品推荐",
    advisor: "顾问服务",
};

const TAB_SHORT_LABELS: Record<ReportTabId, string> = {
    conclusion: "结论",
    evidence: "检测",
    diagnosis: "诊断",
    routine: "方案",
    products: "产品",
    advisor: "顾问",
};

export default function ReportPage({
    result,
    faceAnalysis,
    nickname,
    previousSummary,
    sessionId,
    onOpenDiary,
    onBackToCertificate,
    onProductClick,
    onLogin,
    onOpenMembership,
}: ReportPageProps) {
    const isV2Report = !!result.consultantReport?.overview?.trim();
    const routinePlan = buildRoutinePlan({ persona: result.persona, products: result.products });

    const productData = useMemo<ProductCardData[]>(() => (result.products ?? []).map((product) => ({
        id: product.id,
        name: product.name,
        category: product.category,
        image: product.image,
        images: product.images || null,
        price: product.price ?? "",
        reason: product.reason,
        description: product.description || null,
        ingredients: product.ingredients || null,
        keyIngredients: product.keyIngredients || [],
        benefits: product.benefits || [],
        affiliateLinks: product.affiliateLinks || null,
        purchaseLinks: product.purchaseLinks || [],
        origin: product.origin || null,
        capacity: product.capacity || null,
        howToUse: product.howToUse || null,
        source: product.source,
    } satisfies ProductCardData)), [result.products]);

    const tabs = useMemo<ReportTabItem[]>(() => {
        const available: ReportTabItem[] = [
            { id: "conclusion", label: TAB_LABELS.conclusion, shortLabel: TAB_SHORT_LABELS.conclusion },
            { id: "evidence", label: TAB_LABELS.evidence, shortLabel: TAB_SHORT_LABELS.evidence },
        ];
        if (isV2Report) {
            available.push({ id: "diagnosis", label: TAB_LABELS.diagnosis, shortLabel: TAB_SHORT_LABELS.diagnosis });
        }
        available.push({ id: "routine", label: TAB_LABELS.routine, shortLabel: TAB_SHORT_LABELS.routine });
        if (productData.length > 0) {
            available.push({ id: "products", label: TAB_LABELS.products, shortLabel: TAB_SHORT_LABELS.products });
        }
        available.push({ id: "advisor", label: TAB_LABELS.advisor, shortLabel: TAB_SHORT_LABELS.advisor });
        return available;
    }, [isV2Report, productData.length]);

    const storageKey = `report-active-tab:${sessionId ?? "current"}`;
    const [activeTab, setActiveTab] = useState<ReportTabId>(() => {
        if (typeof window === "undefined") return "conclusion";
        try {
            const stored = sessionStorage.getItem(storageKey);
            return stored && tabs.some((tab) => tab.id === stored) ? stored as ReportTabId : "conclusion";
        } catch {
            return "conclusion";
        }
    });

    // 已访问过的 Tab 保持挂载（隐藏而非卸载），保留手风琴展开/收起与雷达图开关状态
    const [visitedTabs, setVisitedTabs] = useState<ReportTabId[]>(() => [activeTab]);

    useEffect(() => {
        if (!tabs.some((tab) => tab.id === activeTab)) {
            setActiveTab("conclusion");
            setVisitedTabs((prev) => (prev.includes("conclusion") ? prev : [...prev, "conclusion"]));
        }
    }, [activeTab, tabs]);

    useEffect(() => {
        try { sessionStorage.setItem(storageKey, activeTab); } catch { /* ignore */ }
    }, [activeTab, storageKey]);

    const tabScrollFrameRef = useRef<number | null>(null);
    const tabScrollPositionsRef = useRef<Partial<Record<ReportTabId, number>>>({});
    const handleTabChange = useCallback((tab: ReportTabId) => {
        if (tab === activeTab) return;
        // 离开前记录当前 Tab 阅读位置，回来后恢复，不打断连续阅读
        const scroller = document.getElementById("result-panel-1");
        if (scroller) tabScrollPositionsRef.current[activeTab] = scroller.scrollTop;
        setVisitedTabs((prev) => (prev.includes(tab) ? prev : [...prev, tab]));
        setActiveTab(tab);
        if (tabScrollFrameRef.current !== null) {
            window.cancelAnimationFrame(tabScrollFrameRef.current);
        }
        tabScrollFrameRef.current = window.requestAnimationFrame(() => {
            tabScrollFrameRef.current = null;
            document.getElementById("result-panel-1")?.scrollTo({
                top: tabScrollPositionsRef.current[tab] ?? 0,
                behavior: "auto",
            });
        });
    }, [activeTab]);

    useEffect(() => () => {
        if (tabScrollFrameRef.current !== null) {
            window.cancelAnimationFrame(tabScrollFrameRef.current);
        }
    }, []);

    const retestFocus = Object.entries(faceAnalysis?.dimensions ?? {})
        .filter(([, dim]) => typeof dim?.score === "number" && dim.notVisible !== true)
        .sort((a, b) => (a[1]!.score as number) - (b[1]!.score as number))
        .slice(0, 2)
        .map(([key]) => DIMENSION_LABELS[key] || key);

    const handleAddRetestReminder = () => {
        const ics = buildRetestReminderIcs({
            analyzedAt: result.analyzedAt,
            sessionId,
            focus: retestFocus,
        });
        const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "肌智派复测提醒.ics";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const panelTitle = TAB_LABELS[activeTab];

    return (
        // 结论页末尾是紧贴页脚的反馈条，不再额外加底部留白；其他页由内容底部留白与页脚分隔
        <div className={activeTab === "conclusion" ? "w-full" : "w-full pb-6 md:pb-10"}>
            <ReportHeader
                nickname={nickname}
                skinStateValue={result.skinState}
                dataSource={result.dataSource}
                scoredDimensions={faceAnalysis?.scoring?.scoredDimensions}
                totalDimensions={faceAnalysis?.scoring?.totalDimensions}
                analyzedAt={result.analyzedAt}
                tabs={tabs}
                activeTab={activeTab}
                onTabChange={handleTabChange}
                onBackToCertificate={onBackToCertificate}
            />

            <ReportPanel id={activeTab} title={panelTitle}>
                {tabs
                    .filter((tab) => visitedTabs.includes(tab.id))
                    .map((tab) => (
                        <div
                            key={tab.id}
                            id={`report-panel-${tab.id}`}
                            role="tabpanel"
                            aria-labelledby={`report-tab-${tab.id}`}
                            hidden={tab.id !== activeTab}
                        >
                            {tab.id === "conclusion" && (
                                <div className="space-y-6 md:space-y-10">
                                    <ConclusionTab
                                        result={result}
                                        faceAnalysis={faceAnalysis}
                                        previousSummary={previousSummary}
                                        onOpenDiary={onOpenDiary}
                                        sessionId={sessionId}
                                        onProductClick={onProductClick}
                                        onViewAllProducts={productData.length > 0 ? () => handleTabChange("products") : undefined}
                                    />
                                    {!isV2Report && (
                                        <div className="space-y-6">
                                            <LegacyReportDetails result={result} />
                                            <div className="rounded-[20px] border border-dashed border-brand-gold/40 bg-brand-surface-warm p-6 text-center">
                                                <p className="text-[13px] leading-[1.8] text-brand-charcoal-light">
                                                    这份报告由旧版分析生成。重新测肤即可获得新版顾问报告：逐问题推理、每日护理方案与产品落点。
                                                </p>
                                                <Link
                                                    href="/questions?edit=true"
                                                    className="mt-4 inline-flex h-10 items-center justify-center rounded-full border border-brand-charcoal-light/25 bg-card px-6 text-[13px] font-medium text-brand-charcoal-light transition-colors hover:border-brand-charcoal-light/40 hover:bg-brand-charcoal-light/[0.08]"
                                                >
                                                    重新测肤
                                                </Link>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {tab.id === "evidence" && <EvidenceTab faceAnalysis={faceAnalysis} />}

                            {tab.id === "diagnosis" && isV2Report && result.consultantReport && (
                                <DiagnosisTab
                                    report={result.consultantReport}
                                    faceAnalysis={faceAnalysis}
                                    persona={result.persona}
                                />
                            )}

                            {tab.id === "routine" && (
                                <RoutineTab
                                    plan={routinePlan}
                                    routineNote={result.consultantReport?.routineNote}
                                    issues={result.consultantReport?.issues}
                                />
                            )}

                            {tab.id === "products" && (
                                <ProductRecommendationSection
                                    products={productData}
                                    faceAnalysis={faceAnalysis}
                                    sessionId={sessionId}
                                    onProductClick={onProductClick}
                                    layout="grid"
                                />
                            )}

                            {tab.id === "advisor" && (
                                <AdvisorServiceSection
                                    embedded
                                    onLogin={onLogin}
                                    onOpenMembership={onOpenMembership}
                                />
                            )}
                        </div>
                    ))}
            </ReportPanel>

            {activeTab === "conclusion" && (
                <ConclusionSafety notes={result.safetyNotes} />
            )}

            {activeTab === "routine" && (
                <RoutineRetest
                    retestFocus={retestFocus}
                    onAddRetestReminder={handleAddRetestReminder}
                />
            )}

            {/* 整份报告准确度反馈只在「结论与评分」页展示，避免在其他分区重复出现 */}
            {activeTab === "conclusion" && (
                <div className="mt-6 w-full bg-brand-canvas">
                    <div className="mx-auto flex min-h-[52px] w-full max-w-[1200px] items-center px-4 py-3 sm:px-6 md:px-10">
                        <ReportFeedback sessionId={sessionId} compact />
                    </div>
                </div>
            )}
        </div>
    );
}
