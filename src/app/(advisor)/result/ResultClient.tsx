"use client";

import { useCallback, useEffect, useState, useRef, useMemo, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { ArrowUp, House, AlertCircle, X, ScanFace, Info } from "lucide-react";
import { useAsyncAnalysis } from "@/hooks/useAsyncAnalysis";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { useAdvisorAnalytics } from "@/hooks/useAdvisorAnalytics";
import { useAuth } from "@/hooks/useAuth";
import { useNavPush } from "@/hooks/use-nav-push";
import { useToast } from "@/components/ui/Toast";
import type { FaceAnalysisResult } from "@/lib/advisor-utils";
import { normalizeAnalysisResult, type ComprehensiveResult, type PreviousTestSummary } from "@/lib/analysis-result";
import { matchCharacterIP } from "@/lib/result-utils";
import { certImageUrl } from "@/lib/cert-image";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { fetchWithCsrf } from "@/lib/fetch-client";
import type { SessionUser } from "@/lib/auth";
import ShareCardPage from "@/components/advisor/ShareCardPage";
import UserBadge from "@/components/advisor/UserBadge";
import type { AccountTab } from "@/components/website/AccountModal";
import { GenderMismatchModal, PosterSaveModal } from "@/components/advisor/result-modals";
import type { ProductCardData } from "@/components/advisor/ProductCard";
import { AnalyzingOverlay } from "@/components/advisor/AnalyzingOverlay";
import { useAuthModal } from "@/components/auth/AuthModalContext";
import { ResultErrorBoundary } from "@/components/advisor/ResultErrorBoundary";
import { isMakeupState } from "@/lib/skin-state";
import { ResultFooter, ResultHeader } from "@/components/advisor/result-chrome";
import { useLazyOpen } from "@/hooks/use-lazy-open";
import { useCertPoster } from "@/hooks/use-cert-poster";

// 首屏包体优化：完整报告 / 产品推荐只在"翻到报告页"后才需要，改为动态加载。
// loading 骨架：分包下载期间先占位，避免翻页/首屏出现空白。
function ReportPanelSkeleton() {
    return (
        <div className="w-full space-y-5" aria-busy="true" aria-label="完整报告加载中">
            <div className="h-6 w-40 rounded-lg bg-brand-charcoal/[0.06] animate-pulse" />
            <div className="h-52 rounded-2xl bg-brand-charcoal/[0.05] animate-pulse" />
            <div className="h-36 rounded-2xl bg-brand-charcoal/[0.04] animate-pulse" />
            <div className="h-36 rounded-2xl bg-brand-charcoal/[0.04] animate-pulse" />
        </div>
    );
}

function ExpiredReportBanner() {
    return (
        <div className="w-full bg-brand-surface-warm px-4 py-2.5">
            <div className="mx-auto flex max-w-[900px] flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center">
                <p className="text-[12px] text-brand-bronze-dark">
                    该报告已超过 90 天有效期，皮肤状态可能已变化，建议重新测试更新档案。
                </p>
                <Link
                    href="/questions?edit=true"
                    className="inline-flex h-7 items-center justify-center rounded-full bg-brand-charcoal-light px-3 text-[11px] font-medium text-white"
                >
                    重新测试
                </Link>
            </div>
        </div>
    );
}

function ProductSectionSkeleton() {
    return (
        <div className="w-full pt-6 lg:pt-10" aria-busy="true" aria-label="产品推荐加载中">
            <div className="mx-auto mb-6 h-6 w-44 rounded-lg bg-brand-charcoal/[0.05] animate-pulse" />
            <div className="flex flex-col lg:flex-row lg:justify-center gap-3">
                {[0, 1, 2].map((i) => (
                    <div
                        key={i}
                        className="w-full lg:flex-1 lg:min-w-[220px] lg:max-w-[290px] h-[380px] rounded-xl border border-border/80 bg-brand-charcoal/[0.06] animate-pulse"
                    />
                ))}
            </div>
        </div>
    );
}

const ReportPage = dynamic(() => import("@/components/advisor/ReportPage"), {
    ssr: false,
    loading: () => <ReportPanelSkeleton />,
});
const ProductRecommendationSection = dynamic(
    () => import("@/components/advisor/ProductRecommendationSection").then((mod) => mod.ProductRecommendationSection),
    { ssr: false, loading: () => <ProductSectionSkeleton /> }
);
const AdvisorServiceSection = dynamic(
    () => import("@/components/advisor/AdvisorServiceSection").then((mod) => mod.AdvisorServiceSection),
    { ssr: false, loading: () => null }
);
const GiftModal = dynamic(() => import("@/components/website/GiftModal").then((mod) => mod.GiftModal), { ssr: false });
// 证书版式选择：点「保存测肤证书」才需要（懒加载）
const CertVariantPicker = dynamic(
    () => import("@/components/advisor/CertVariantPicker").then((mod) => mod.CertVariantPicker),
    { ssr: false }
);
// 派系介绍弹层：分析等待期的消遣内容（纯静态 JSON），点击才加载分包
const SkinTypesModal = dynamic(() => import("@/components/website/SkinTypesModal").then((mod) => mod.SkinTypesModal), { ssr: false });

// Re-export for backward compatibility with existing imports
export { normalizeAnalysisResult, type ComprehensiveResult } from "@/lib/analysis-result";

// Import the CSS Module
import styles from "./result.module.css";

interface ResultClientProps {
    id?: string;
    initialData?: {
        result: ComprehensiveResult;
        faceAnalysis: FaceAnalysisResult | null;
        /** 该次测肤的问卷答案（历史报告页从 DB 传入；优先于 localStorage，避免与最新一次测肤串数据） */
        answers?: Record<string, unknown> | null;
    } | null;
    user?: SessionUser | null;
    /** 本次报告之前最近一次已完成测肤的摘要（登录用户由 /reports/:id 服务端传入；null = 确认为首次测肤）。
     *  undefined = 游客路径（ResultClient 从 localStorage 恢复）。 */
    previousSummary?: PreviousTestSummary | null;
    /** 历史报告超过有效期：在页面内部展示提示，避免与 100dvh 容器形成双层滚动 */
    expired?: boolean;
}

// Wrapper component with Suspense for useSearchParams
export default function ResultClient(props: ResultClientProps) {
    return (
        <Suspense fallback={
            <div className="flex min-h-screen items-center justify-center bg-brand-canvas">
                <ScanFace className="w-12 h-12 text-brand-bronze animate-pulse" />
            </div>
        }>
            <ResultClientContent {...props} />
        </Suspense>
    );
}

function ResultClientContent({ id, initialData, user: serverUser, previousSummary: serverPreviousSummary, expired = false }: ResultClientProps) {
    const router = useRouter();
    const toast = useToast();
    // 预取首页/问卷路由，避免点击导航按钮时冷导航"点了没反应"；isNavigating 提供即时反馈
    const { push: navPush, isPending: isNavigating } = useNavPush(["/", "/questions?edit=true"]);
    // 登录态需在入口守卫之前声明：缓存报告归属校验依赖 user?.id
    const { user, isInitialized: authInitialized } = useAuth();
    // serverUser 是 SSR 已确认的登录态；useAuth() 在客户端异步初始化。
    // 登录/登出均为整页导航，页面存续期间 serverUser 不会失效；
    // 优先用它可避免等待 /api/auth/me，也避免其临时 5xx/超时（UserProvider 会保留原状态）
    // 被误判为未登录而清掉本页已校验通过的报告。
    const effectiveUser = serverUser ?? user;
    const effectiveUserId = effectiveUser?.id;

    // 入口守卫：必须通过首页引导弹窗后才能查看结果
    // 历史报告页面（/reports/:id）会传入 id 与 initialData，跳过此守卫
    // SSR 水合安全：初始值 null 表示未判定（服务端无 localStorage），挂载后再判定，
    // 未判定期间渲染加载态而非"未授权访问"（同 ackedSessionId / storedSkinState 模式）
    const [accessDenied, setAccessDenied] = useState<boolean | null>((id || initialData) ? false : null);
    useEffect(() => {
        if (id || initialData) return;
        // 登录态未就绪且没有 SSR 用户时保持"判定中"，不要先放行缓存再等 user 到达。
        if (!effectiveUserId && !authInitialized) {
            setAccessDenied(null);
            return;
        }
        try {
            // 仅当本地存在报告数据或未完成的问卷答案时才放行；
            // 只有隐私授权（hasConsent）不等于有数据——放行后也会被 loadClientData 踢回问卷页，
            // 不如直接在守卫层给出明确的引导页
            const resultRaw = localStorage.getItem(STORAGE_KEYS.ADVISOR_RESULT);
            const hasAnswers = localStorage.getItem(STORAGE_KEYS.ADVISOR_ANSWERS);

            // 共享设备换账号：缓存报告必须属于当前用户；没有 userId 的历史缓存无法证明归属，一律清掉。
            if (resultRaw && effectiveUserId) {
                try {
                    const cached = JSON.parse(resultRaw) as { userId?: unknown };
                    if (cached.userId !== effectiveUserId) {
                        localStorage.removeItem(STORAGE_KEYS.ADVISOR_RESULT);
                        setAccessDenied(true);
                        return;
                    }
                } catch { /* 缓存损坏按无报告处理 */ }
            }

            setAccessDenied(!resultRaw && !hasAnswers);
        } catch {
            setAccessDenied(true);
        }
    }, [id, initialData, effectiveUserId, authInitialized]);
    const { trackResultView, trackResultShare, trackResultFlip, trackProductClick } = useAdvisorAnalytics();
    const { openAuthModal } = useAuthModal();
    const searchParams = useSearchParams();
    const { runAnalysis, analysisState, recoverSession, reset, startMock, cancelAnalysis } = useAsyncAnalysis();

    // Mock 预览仅本地开发可用（与 face-scan 入口的门控一致），生产环境忽略 mock 参数走正常流程；
    // mock=done 是 mock 数据注入后的 URL 标记，同样按 mock 会话处理（不写趋势快照/不上报埋点/不发起 session claim）
    const isMock = process.env.NODE_ENV !== "production" &&
        (searchParams.get('mock') === 'true' || searchParams.get('mock') === 'done');

    // Session ID state
    const [sessionId, setSessionId] = useState<string | undefined>(id);

    // Refs for latest auth state to avoid adding them to effect dependency arrays
    const userRef = useRef(effectiveUser);
    const authInitializedRef = useRef(!!serverUser || authInitialized);
    useEffect(() => { userRef.current = effectiveUser; }, [effectiveUser]);
    useEffect(() => { authInitializedRef.current = !!serverUser || authInitialized; }, [serverUser, authInitialized]);

    // Data State
    const normalizedResult = useMemo(() => normalizeAnalysisResult(initialData?.result || null), [initialData]);
    const [result, setResult] = useState<ComprehensiveResult | null>(normalizedResult);

    // 错误态重试按钮文案：异步检查真实存储（照片存 IndexedDB 时 localStorage 键已被删除，
    // 只看 localStorage 会在照片完好时误显示"重新填写问卷"）
    const [errorRetryLabel, setErrorRetryLabel] = useState("重新测试");
    // 错误态重试目标：有照片缓存时直接回扫脸页重拍（如距离过远被拒），否则回问卷页
    const [errorRetryTarget, setErrorRetryTarget] = useState("/questions?edit=true");
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const { advisorStorage } = await import("@/lib/advisor-storage");
                const images = await advisorStorage.getFaceImages();
                if (!cancelled) {
                    if (images) {
                        setErrorRetryLabel("重新拍摄");
                        setErrorRetryTarget("/face-scan");
                    } else {
                        setErrorRetryLabel("重新填写问卷");
                        setErrorRetryTarget("/questions?edit=true");
                    }
                }
            } catch {
                if (!cancelled) setErrorRetryLabel("重新填写问卷");
            }
        })();
        return () => { cancelled = true; };
    }, []);
    const resultRef = useRef(result);
    useEffect(() => {
        resultRef.current = result;
    }, [result]);
    const [faceAnalysis, setFaceAnalysis] = useState<FaceAnalysisResult | null>(initialData?.faceAnalysis || null);

    // 结果归属守卫：客户端缓存的报告必须属于当前用户。
    // loadClientData 可能已在 auth 就绪前把缓存写入 state；这里在 user/serverUser 变化时兜底清空，
    // 避免共享设备切换账号后短暂看到上一账号的报告。
    useEffect(() => {
        // 历史报告由服务端校验归属；这里只处理 /result 的本地缓存
        if (id || initialData) return;
        if (!result) return;
        // 登录态未就绪时先不判定，避免把刚渲染的有效结果误清掉
        if (!effectiveUserId && !authInitialized) return;
        const ownerValue = (result as unknown as { userId?: unknown }).userId;
        const owner = typeof ownerValue === "string" ? ownerValue : null;
        if (!owner) {
            // 无归属信息的旧缓存：已登录时不可信，清掉
            if (!isMock && effectiveUserId) {
                setResult(null);
                setFaceAnalysis(null);
                setSessionId(undefined);
                setAccessDenied(true);
                try { localStorage.removeItem(STORAGE_KEYS.ADVISOR_RESULT); } catch { /* ignore */ }
            }
            return;
        }
        if (owner !== effectiveUserId) {
            setResult(null);
            setFaceAnalysis(null);
            setSessionId(undefined);
            try { localStorage.removeItem(STORAGE_KEYS.ADVISOR_RESULT); } catch { /* ignore */ }
            // 已登出（无当前用户）时交给 privacyGate 显示"登录后查看报告"，
            // 只有已登录但账号不匹配才显示"未授权访问"
            if (effectiveUserId) setAccessDenied(true);
        }
    }, [result, effectiveUserId, authInitialized, id, initialData, isMock]);

    const [userNickname, setUserNickname] = useState<string>(() => {
        const stored = initialData?.result?.nickname;
        if (typeof stored === "string" && stored.trim() && stored !== "护肤达人") return stored;
        return user?.name || "您";
    });

    // 昵称兜底同步：UserProvider 异步返回（user 后到达）或报告落库昵称存在时，替换占位"您"
    useEffect(() => {
        setUserNickname((prev) => {
            if (prev !== "您" && prev !== "") return prev;
            if (user?.name) return user.name;
            const stored = result?.nickname;
            if (typeof stored === "string" && stored && stored !== "您" && stored !== "护肤达人") return stored;
            return prev;
        });
    }, [user, result]);
    const [socialGender, setSocialGender] = useState<string>(''); // Initialize empty to avoid flash mismatch

    // 历史报告页（/reports/:id）：性别以该次测肤快照为准，而非 localStorage 里的当前偏好，
    // 避免用户测后改性别再打开旧报告时误弹性别不一致弹窗
    const isHistoricalReport = !!(id || initialData);
    const snapshotGender = initialData?.answers?.gender;

    // 性别恢复：独立执行，保证 initialData（历史报告）提前 return 的路径也能恢复性别。
    // 缺失时回退到面部分析检测的性别，避免 IP 形象/海报头像长期为默认值。
    useEffect(() => {
        if (socialGender === 'male' || socialGender === 'female') return;
        if (isHistoricalReport) {
            // 历史报告：优先取该次测肤问卷快照里的性别；快照没有性别记录时不读当前偏好
            if (snapshotGender === 'male' || snapshotGender === 'female') {
                setSocialGender(snapshotGender);
                return;
            }
        } else {
            try {
                const storedGender = localStorage.getItem(STORAGE_KEYS.ADVISOR_GENDER);
                if (storedGender === 'male' || storedGender === 'female') {
                    setSocialGender(storedGender);
                    return;
                }
            } catch { /* ignore */ }
        }
        const faGender = faceAnalysis?.gender?.value;
        if (faGender === 'male' || faGender === 'female') {
            setSocialGender(faGender);
        }
    }, [socialGender, faceAnalysis, isHistoricalReport, snapshotGender]);

    // IP 匹配所需数据
    const [ipBudget, setIpBudget] = useState<string | undefined>(undefined);
    const [ipSkincareFrequency, setIpSkincareFrequency] = useState<string | undefined>(undefined);

    // UI State
    const [loading, setLoading] = useState(!initialData);
    // 首次客户端数据恢复是否完成：analysis effect 据此等待 loadClientData，
    // 避免 ?status=analyzing 挂载时在缓存结果读出前就启动新分析（竞态重复扣费）
    const [clientDataLoaded, setClientDataLoaded] = useState(false);
    const hasTrackedView = useRef(false);

    // Gender Mismatch State：存储已确认过的 sessionId，换 session 后自动重新提示
    // 注意：初始值必须是 SSR 安全的 null，挂载后再从 localStorage 同步，
    // 否则服务端（null）与客户端（已存值）渲染不一致会触发 React #418 水合错误
    const [ackedSessionId, setAckedSessionId] = useState<string | null>(null);
    useEffect(() => {
        try { setAckedSessionId(localStorage.getItem(STORAGE_KEYS.ADVISOR_GENDER_MISMATCH_ACK)); } catch { /* ignore */ }
    }, []);

    // New State for interactivity

    // 肌智派送好礼弹窗：结果页原地打开，避免跳首页丢失当前报告上下文
    const [showGiftModal, setShowGiftModal] = useState(false);
    const shouldRenderGiftModal = useLazyOpen(showGiftModal);
    // 分析等待期的派系介绍弹层：入口在 AnalyzingOverlay 内，但 state 必须挂在本层——
    // overlay 在分析完成时卸载退出，放在它内部会把弹层一起带走；
    // 不接 useModalBackClose：完成时的 router.replace 会和返回键哨兵的 history.back() 竞争
    const [showSkinTypesModal, setShowSkinTypesModal] = useState(false);
    const shouldRenderSkinTypesModal = useLazyOpen(showSkinTypesModal);
    // 重新测试入口额度预检：无额度/需登录时改展示原因，避免点进去到问卷页才发现走不通
    const [reTestBlockedReason, setReTestBlockedReason] = useState<"login" | "daily" | "lifetime" | null>(null);
    // 「护肤档案」入口（趋势对比卡）：递增请求序号，触发 UserBadge 内的账户弹层打开到档案 tab
    const [accountOpenSeq, setAccountOpenSeq] = useState(0);
    const [accountOpenTab, setAccountOpenTab] = useState<AccountTab>("diary");
    const userId = user?.id;
    useEffect(() => {
        if (isMock) return;
        let cancelled = false;
        (async () => {
            try {
                const res = await fetch("/api/advisor/test-limit");
                if (!res.ok) return;
                const data = await res.json();
                if (cancelled) return;
                setReTestBlockedReason(data.canTest ? null : data.requireLogin ? "login" : data.quotaPeriod === "lifetime" ? "lifetime" : "daily");
            } catch {
                // 预检失败不阻塞：照常展示入口，进入问卷时还有一次预检兜底
            }
        })();
        return () => { cancelled = true; };
    }, [isMock, userId]);
    // 综合评分百分位（后端真实聚合）：样本不足时后端返回 null，前端不展示具体排名。
    // 该请求不阻塞保存证书（排名是附加信息，不是报告生成前提）。
    const [scorePercentile, setScorePercentile] = useState<number | null>(null);
    const [percentileSampleSize, setPercentileSampleSize] = useState<number>(0);
    const [percentileLoading, setPercentileLoading] = useState(
        typeof faceAnalysis?.overallScore === "number" && !isMock
    );
    const overallScore = faceAnalysis?.overallScore;
    useEffect(() => {
        if (typeof overallScore !== "number") {
            // 分数变为 undefined 时清空旧百分位，避免封面/证书展示与当前报告不符的副标
            setScorePercentile(null);
            setPercentileSampleSize(0);
            setPercentileLoading(false);
            return;
        }
        // mock 预览（本地 UI 走查，无真实聚合）：给演示百分位，保证「超过 X% 用户」徽章可见
        if (isMock) {
            setScorePercentile(86);
            setPercentileSampleSize(320);
            setPercentileLoading(false);
            return;
        }
        let cancelled = false;
        // 评分变化（如重新分析）先清掉旧百分位，避免展示与当前分数不符的副标
        setScorePercentile(null);
        setPercentileSampleSize(0);
        setPercentileLoading(true);
        (async () => {
            try {
                const res = await fetch(
                    `/api/advisor/score-percentile?score=${Math.round(overallScore)}`,
                    { signal: AbortSignal.timeout(8000) }
                );
                if (!res.ok) return;
                const data = await res.json();
                if (cancelled) return;
                setScorePercentile(typeof data.percentile === "number" ? data.percentile : null);
                setPercentileSampleSize(typeof data.sampleSize === "number" ? data.sampleSize : 0);
            } catch {
                // 静默降级：不展示百分比副标
            } finally {
                if (!cancelled) setPercentileLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [isMock, overallScore]);
    const [dismissValidationWarning, setDismissValidationWarning] = useState(false);
    // SSR 水合安全：初始值固定 false，挂载后再从 sessionStorage 同步（同 ackedSessionId）
    useEffect(() => {
        try { setDismissValidationWarning(sessionStorage.getItem('advisor_dismiss_validation') === 'true'); } catch { /* ignore */ }
    }, []);
    // 原"超越全国 X% 用户"固定公式伪统计已下线（v2 报告与分享海报不再使用）；
    // 封面证书卡改为展示 /api/advisor/score-percentile 的真实聚合百分位（见 scorePercentile）

    // 证书日期：分析完成时间（游客"上一次摘要"快照用）。缺失时不记录，避免把"查看时间"伪造成"测肤时间"
    const certDate = result?.analyzedAt;

    // 证书底图派系 key：优先落库 persona，老数据缺失时按评分/肤质重新匹配（与封面卡口径一致）。
    // 纯问卷场景无评分：传中性分 80；matchCharacterIP 按 skinType 匹配派系（评分不再影响肤质派系命中）
    const certPersonaKey = result?.persona || matchCharacterIP({
        score: faceAnalysis?.overallScore ?? 80,
        skinType: result?.skinProfile?.type || 'combination',
        budget: ipBudget,
        skincareFrequency: ipSkincareFrequency,
    }).key;

    const certPoster = useCertPoster({
        sessionId,
        isMock,
        nickname: userNickname,
        persona: certPersonaKey,
        gender: socialGender,
        overallScore: faceAnalysis?.overallScore,
        percentile: scorePercentile,
        percentileSampleSize,
        analyzedAt: certDate,
        onShared: () => trackResultShare("image"),
    });

    // ===== 两页版式（证书封面 + 报告正文）与趋势对比 =====

    // "上一次测肤摘要"：登录用户由服务端 previousSummary 提供（null=确认为首次）；
    // 游客挂载后从 localStorage 恢复（undefined = 恢复中）
    const [guestPrevSnapshot, setGuestPrevSnapshot] = useState<PreviousTestSummary | null | undefined>(undefined);
    useEffect(() => {
        if (serverPreviousSummary !== undefined) return;
        try {
            const rawSnap = localStorage.getItem(STORAGE_KEYS.ADVISOR_LAST_SUMMARY);
            if (rawSnap) {
                const parsed = JSON.parse(rawSnap) as PreviousTestSummary;
                setGuestPrevSnapshot(
                    parsed && (parsed.persona != null || parsed.score != null || parsed.skinAge != null)
                        ? { persona: parsed.persona ?? null, score: parsed.score ?? null, skinAge: parsed.skinAge ?? null, at: parsed.at ?? null, sessionId: parsed.sessionId ?? null }
                        : null
                );
            } else {
                // 兼容旧键（上版本仅存派系字符串）
                const old = localStorage.getItem(STORAGE_KEYS.ADVISOR_LAST_PERSONA);
                setGuestPrevSnapshot(old ? { persona: old } : null);
            }
        } catch {
            setGuestPrevSnapshot(null);
        }
    }, [serverPreviousSummary]);

    // 游客：查看本次报告后记录结构化快照（当前派系/评分/肌肤年龄），作为下次测肤的对比基准
    // mock 会话不写快照，避免假数据污染下次真实测肤的趋势对比基准
    useEffect(() => {
        if (isMock || serverPreviousSummary !== undefined || guestPrevSnapshot === undefined || !result) return;
        const snap: PreviousTestSummary = {
            persona: result.persona || null,
            score: faceAnalysis?.overallScore ?? null,
            skinAge: result?.skinProfile?.skinAge ?? null,
            at: certDate || null,
            sessionId: sessionId ?? null,
        };
        try { localStorage.setItem(STORAGE_KEYS.ADVISOR_LAST_SUMMARY, JSON.stringify(snap)); } catch { /* ignore */ }
    }, [isMock, serverPreviousSummary, guestPrevSnapshot, result, faceAnalysis, certDate, sessionId]);

    /** 生效的"上一次摘要"：服务端优先；游客无快照时为 null（首次）。
     *  快照与当前会话相同 → 视为首次（快照就是当前报告自己，不做自对比）。
     *  快照携带 sessionId 但当前 session 尚未恢复 → pending（undefined，不渲染对比卡，
     *  避免先渲染"与上次对比"再因 sessionId 恢复而消失的闪烁）。
     *  仅用于趋势对比板块与 cohort 埋点；封面页每次测肤都先展示，不受本判定影响 */
    const prevSum =
        serverPreviousSummary !== undefined
            ? serverPreviousSummary
            : guestPrevSnapshot == null
                ? guestPrevSnapshot // null = 确认为首次
                : guestPrevSnapshot.sessionId
                    ? sessionId
                        ? guestPrevSnapshot.sessionId === sessionId ? null : guestPrevSnapshot
                        : undefined // sessionId 未就绪：pending
                    : guestPrevSnapshot; // 旧快照无 sessionId：无法区分，直接使用

    /** cohort 指标（统计用）：是否首测 / 派系是否变化 */
    const coverMeta = useMemo(() => {
        if (prevSum === undefined) return undefined;
        const prevPersona = prevSum?.persona ?? null;
        const current = result?.persona || null;
        return {
            firstTest: prevPersona == null,
            personaChanged: prevPersona != null && prevPersona !== current,
        };
    }, [prevSum, result?.persona]);

    // 页面切换：0 = 封面（IP 证书页，每次测肤都先展示），1 = 报告。
    // 初始为封面页；翻页后如返回报告页路径？不会——用户可随时点指示器/「我的证书」回看封面
    // 初始页：默认封面（第一面）；URL 带 skipCover=1（历史详情入口）时直达报告页。
    // 注意 searchParams 在 useState 之前已解构，初始化器可直接读取（SSR 安全）
    const [pageIndex, setPageIndex] = useState<0 | 1>(() =>
        searchParams.get("view") === "report" || searchParams.get("skipCover") === "1" ? 1 : 0
    );
    // 页面状态写入 URL：刷新/分享后保持证书或报告视图；保留 skipCover 兼容历史链接
    useEffect(() => {
        if (typeof window === "undefined") return;
        const url = new URL(window.location.href);
        url.searchParams.delete("skipCover");
        if (pageIndex === 1) url.searchParams.set("view", "report");
        else url.searchParams.delete("view");
        // 保留 Next.js 写入的 history.state，避免前进/后退时丢失路由内部状态
        window.history.replaceState(window.history.state, "", url.toString());
    }, [pageIndex]);
    const flippedToReportRef = useRef(false);
    const reportLayerRef = useRef<HTMLDivElement>(null);
    // 尊重系统"减弱动效"偏好：翻页交叉淡入淡出降级为瞬时切换
    const reduceMotion = useReducedMotion();

    // 报告层滚动位置记忆：翻回封面时报告层在 AnimatePresence 退出动画结束后被卸载，
    // scrollTop 随之丢失；ref 回调在报告层重新挂载时恢复阅读位置
    const reportScrollTopRef = useRef(0);
    const setReportLayerRef = useCallback((node: HTMLDivElement | null) => {
        reportLayerRef.current = node;
        if (node && reportScrollTopRef.current > 0) {
            node.scrollTop = reportScrollTopRef.current;
        }
    }, []);

    // 封面 → 报告（翻页）：翻页动作恒有效；"封面→报告"转化埋点每会话只记一次
    // （flippedToReportRef 一旦置位不再复位，来回切换封面不重复计入转化）
    const handleFlipToReport = useCallback(() => {
        if (!flippedToReportRef.current) {
            flippedToReportRef.current = true;
            if (!isMock) trackResultFlip("report", coverMeta);
        }
        setPageIndex(1);
    }, [coverMeta, trackResultFlip, isMock]);

    // 报告 → 封面（底部 tab 切换；封面即便 skipCover 直达报告也可随时回看）
    const handleOpenCover = useCallback(() => {
        setPageIndex(0);
        if (!isMock) trackResultFlip("cover", coverMeta);
    }, [coverMeta, trackResultFlip, isMock]);

    // 翻页仅接受明确操作（底部 tab / 封面 CTA），不监听滚轮与手势，
    // 避免用户查看封面时误滑动直接翻页丢失当前阅读位置
    // 注意：flippedToReportRef 一旦置位不再复位——"封面→报告"转化每会话只上报一次，
    // 来回切换封面不重复计入转化（cover 打开事件单独上报）

    // 报告页长滚动时显示「回到顶部」悬浮按钮（滚动超过 300px 出现，回顶后消失）
    const [showBackTop, setShowBackTop] = useState(false);
    useEffect(() => {
        if (pageIndex !== 1) return;
        const layer = reportLayerRef.current;
        if (!layer) return;
        const onScroll = () => setShowBackTop(layer.scrollTop > 300);
        onScroll();
        layer.addEventListener("scroll", onScroll, { passive: true });
        return () => layer.removeEventListener("scroll", onScroll);
    }, [pageIndex]);

    // result_view 埋点附带 cohort 标记（判定未就绪时仅上报 base 事件）；mock 会话不上报埋点
    const trackView = useCallback(() => {
        if (isMock) return;
        trackResultView(coverMeta);
    }, [coverMeta, trackResultView, isMock]);

    // 拍摄时肌肤状态：优先取分析结果落库值（历史报告），缺失时回退本地存储（当前会话）
    // 本地存储部分挂载后再读，避免 SSR（null）与客户端水合（已存值）不一致触发 React #418
    const [storedSkinState, setStoredSkinState] = useState<string | null>(null);
    useEffect(() => {
        try { setStoredSkinState(localStorage.getItem(STORAGE_KEYS.ADVISOR_SKIN_STATE) || null); } catch { /* ignore */ }
    }, []);
    // 历史报告不要把当前 localStorage 的肌肤状态回填进去：旧报告可能没记录该字段，
    // 用当前会话的"带妆"状态会让用户误以为旧报告也是带妆拍摄。
    const skinStateValue = result?.skinState ?? (isHistoricalReport ? null : storedSkinState);
    // 带妆拍摄提示：不依赖 AI 是否按提示词写入"仅供参考"，报告顶部固定展示
    const isMakeupCapture = isMakeupState(skinStateValue);

    const isGenderMismatch = useMemo(() => {
        if (!faceAnalysis || !socialGender) return false;
        const faGender = faceAnalysis.gender;
        const faGenderVal = faGender?.value;
        const faGenderConf = faGender?.confidence || 0;

        // Normalize confidence (handle both 0-1 and 0-100)
        const normalizedConf = faGenderConf > 1 ? faGenderConf / 100 : faGenderConf;

        // Mismatch = questionnaire gender differs from detected gender with high confidence
        return faGenderVal && normalizedConf > 0.85 && faGenderVal !== socialGender;
    }, [faceAnalysis, socialGender]);

    // 历史报告页仅在快照本身记录了问卷性别时才可能提示（此时 socialGender 已以快照为准）；
    // 快照无性别记录时不弹窗——性别不一致提示只属于当前测肤流程的 /result
    const showGenderMismatchModal = useMemo(
        () => !loading && !!result && !!faceAnalysis && isGenderMismatch && !!sessionId && ackedSessionId !== sessionId
            && (!isHistoricalReport || snapshotGender === 'male' || snapshotGender === 'female'),
        [loading, result, faceAnalysis, isGenderMismatch, ackedSessionId, sessionId, isHistoricalReport, snapshotGender]
    );

    // 性别不一致提示上报：复用 result_view 事件 + data.genderMismatch（后端记入 interactions），
    // 无需新增事件类型；每会话仅记一次（弹窗按 sessionId ack，本身也只会弹一次）
    const hasTrackedGenderMismatch = useRef(false);
    useEffect(() => {
        if (isMock || !showGenderMismatchModal || hasTrackedGenderMismatch.current) return;
        hasTrackedGenderMismatch.current = true;
        trackResultView({ genderMismatch: true });
    }, [isMock, showGenderMismatchModal, trackResultView]);

    // SSR 水合安全：初始值固定 false，挂载后再同步。
    // 优先使用服务端落库的 freeRetryUsed（跨设备可靠）；localStorage 仅作当前会话兜底。
    const [hasUsedFreeRetry, setHasUsedFreeRetry] = useState(false);
    useEffect(() => {
        if (result?.freeRetryUsed) {
            setHasUsedFreeRetry(true);
            return;
        }
        if (!sessionId) return;
        try {
            const freeRetry = localStorage.getItem(STORAGE_KEYS.ADVISOR_FREE_RETRY) === "true";
            const freeRetrySessionId = localStorage.getItem(STORAGE_KEYS.ADVISOR_FREE_RETRY_SESSION_ID);
            setHasUsedFreeRetry(freeRetry && freeRetrySessionId === sessionId);
        } catch { /* ignore */ }
    }, [sessionId, result?.freeRetryUsed]);

    // 进页后空闲时预载当前派系×性别的两版证书底图（各 ~120KB），点保存时无需等网络
    useEffect(() => {
        if (!result || !socialGender) return;
        const run = () => {
            for (const variant of ["qr", "noqr"] as const) {
                const img = new globalThis.Image();
                img.src = certImageUrl(certPersonaKey, socialGender, variant);
            }
        };
        if (typeof window.requestIdleCallback === "function") {
            const idleId = window.requestIdleCallback(run, { timeout: 3000 });
            return () => {
                if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idleId);
            };
        }
        const timer = window.setTimeout(run, 1500);
        return () => window.clearTimeout(timer);
    }, [result, socialGender, certPersonaKey]);

    const handleMismatchRetry = () => {
        // Clear previous answers to force a fresh start
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_ANSWERS);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_FACE_IMAGES);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_RESULT);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_STEP);
        // 问卷性别正是本次不匹配的根源：一并清除，避免重试时又被"之前的测肤记录"预选回错误性别
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_GENDER);
        // 一并清除拍摄时肌肤状态，避免上一次的状态（如"带妆"）透传给免费重试的新分析
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_SKIN_STATE);

        // 保留原 sessionId，供免费重试流程复用（后端需校验该 session 已完成过分析且未使用过重试）
        const currentSessionId = sessionId;
        if (currentSessionId) {
            localStorage.setItem(STORAGE_KEYS.ADVISOR_FREE_RETRY_SESSION_ID, currentSessionId);
        }

        // Set a flag for "Free Retry" bypass - recognized by the question/analyze flow
        localStorage.setItem(STORAGE_KEYS.ADVISOR_FREE_RETRY, "true");

        // Mark current session as acknowledged so we don't loop if they come back
        setAckedSessionId(currentSessionId ?? null);
        try { if (currentSessionId) localStorage.setItem(STORAGE_KEYS.ADVISOR_GENDER_MISMATCH_ACK, currentSessionId); } catch { /* ignore */ }

        navPush("/questions");
    };

    const handleMismatchContinue = () => {
        const currentSessionId = sessionId ?? null;
        setAckedSessionId(currentSessionId);
        try { if (currentSessionId) localStorage.setItem(STORAGE_KEYS.ADVISOR_GENDER_MISMATCH_ACK, currentSessionId); } catch { /* ignore */ }
        // 用户选择继续（不重试），清除免费重试相关标记，避免后续普通测试复用旧 sessionId
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_FREE_RETRY);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_FREE_RETRY_SESSION_ID);
    };

    // 封面页"重新测试"：正常消耗次数的全新测试（区别于性别不一致弹窗的免费重试）。
    // 清理本次会话链路（问答/照片/结果/分析中状态），保留昵称与性别等用户偏好；
    // 免费重试标记一并清除，避免新流程误复用旧 sessionId 命中缓存结果。
    // ref 防重：清理+导航是破坏性操作，双击/连点只执行一次（state 更新有异步窗口）
    const reTestLockRef = useRef(false);
    const handleReTest = () => {
        if (reTestLockRef.current) return;
        reTestLockRef.current = true;
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_ANSWERS);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_FACE_IMAGES);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_RESULT);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_STEP);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_LOCAL);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_ID);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_SKIN_STATE);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_FREE_RETRY);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_FREE_RETRY_SESSION_ID);
        localStorage.removeItem(STORAGE_KEYS.ADVISOR_FAILED_ANALYSIS);
        try {
            sessionStorage.removeItem(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_ID);
            sessionStorage.removeItem(STORAGE_KEYS.ADVISOR_ANALYZING_STARTED_AT);
        } catch { /* ignore */ }
        navPush("/questions");
    };

    // 历史报告页（/reports/:id）：initialData.answers 为 DB 传入的该次测肤问卷答案。
    // loadClientData 对已有结果会短路，localStorage 恢复不会执行，因此这里单独恢复
    // IP 匹配数据（预算/护肤频率）。
    useEffect(() => {
        const answers = initialData?.answers;
        if (!answers) return;
        if (typeof answers.skincareFrequency === "string") {
            setIpSkincareFrequency(answers.skincareFrequency as string);
        }
        if (typeof answers.budget === "string") {
            setIpBudget(answers.budget as string);
        }
    }, [initialData]);

    // Initialize & Restore Data
    useEffect(() => {
        const loadClientData = async () => {
            // 已有结果且非分析中时直接短路，避免 user 变化导致重复加载/闪烁
            if (resultRef.current && searchParams.get('status') !== 'analyzing') {
                return;
            }

            // 1. Recover Images & Location using hybrid storage
            try {
                // Dynamically import to avoid SSR issues
                const { advisorStorage } = await import("@/lib/advisor-storage");
                // 人脸图片仅用于 IndexedDB 恢复，不渲染到页面
                // 保留恢复逻辑但不设置不再使用的 state
                await advisorStorage.getFaceImages();

                // Restore Nickname：历史报告必须使用该次测肤快照昵称，
                // 不能读 localStorage（那是当前账号/最近一次测肤的昵称）。
                if (!isHistoricalReport) {
                    const storedNickname = localStorage.getItem(STORAGE_KEYS.ADVISOR_NICKNAME);
                    if (storedNickname) {
                        setUserNickname(storedNickname);
                    } else if (user?.name) {
                        // 未填写过昵称的已登录用户，回退到官网昵称
                        setUserNickname(user.name);
                    }
                }

                // Restore Gender（独立 effect 已负责恢复，这里不再重复设置）
                // Restore budget & skincare frequency for IP matching
                const answersStr = localStorage.getItem(STORAGE_KEYS.ADVISOR_ANSWERS);
                if (answersStr) {
                    try {
                        const answers = JSON.parse(answersStr);
                        if (answers.budget) setIpBudget(answers.budget);
                        if (answers.skincareFrequency) setIpSkincareFrequency(answers.skincareFrequency);
                    } catch { /* ignore parse errors */ }
                }
            } catch (e) {
                console.error("Storage load error:", e);
            }

            // 2. If no initialData (Client-side nav), recover from LS
            if (!initialData) {
                try {
                    setLoading(true);
                    const advisorResultStr = localStorage.getItem(STORAGE_KEYS.ADVISOR_RESULT);

                    if (advisorResultStr) {
                        try {
                            const advisorResult = JSON.parse(advisorResultStr);

                            // 归属校验：缓存报告必须属于当前登录用户。
                            // auth 尚未就绪（无 SSR 用户且 /api/auth/me 未返回）时先等待，避免误删有效缓存。
                            const currentUserId = userRef.current?.id;
                            if (!currentUserId && !authInitializedRef.current) {
                                return;
                            }
                            const cachedUserId = typeof advisorResult.userId === "string"
                                ? advisorResult.userId
                                : null;
                            if (!currentUserId) {
                                // 登出/游客：不展示本机缓存报告（privacyGate 会提示登录）
                                localStorage.removeItem(STORAGE_KEYS.ADVISOR_RESULT);
                                setLoading(false);
                                return;
                            }
                            if (cachedUserId !== currentUserId) {
                                localStorage.removeItem(STORAGE_KEYS.ADVISOR_RESULT);
                                setAccessDenied(true);
                                setLoading(false);
                                return;
                            }

                            // Validate if the result is "fresh" (optional, but good for UX)
                            const urlSessionId = searchParams.get('id');
                            if (urlSessionId && advisorResult.sessionId && advisorResult.sessionId !== urlSessionId) {
                                // Session ID mismatch in storage, ignoring cached result
                            } else {
                                // Reconstruct ComprehensiveResult via normalized helper
                                const normalized = normalizeAnalysisResult(advisorResult);
                                const recoveredSessionId = advisorResult.sessionId as string | undefined;

                                // 昵称兜底：localStorage 的 ADVISOR_NICKNAME 可能已被首页清空，从缓存结果中提取
                                const cachedNickname = advisorResult.nickname;
                                if (typeof cachedNickname === 'string' && cachedNickname) {
                                    setUserNickname(prev => (prev === '您' || prev === userRef.current?.name ? cachedNickname : prev));
                                }

                                // If we successfully recovered data, remove 'analyzing' status from URL to stop re-analysis
                                if (searchParams.get('status') === 'analyzing') {
                                    if (authInitializedRef.current) {
                                        if (userRef.current && recoveredSessionId) {
                                            // 登录用户直接跳转到 /reports/:id，避免先渲染 /result 再跳转的闪烁
                                            router.replace(`/reports/${recoveredSessionId}`, { scroll: false });
                                        } else {
                                            // 游客留在 /result，清掉 analyzing 参数并渲染结果
                                            if (normalized) setResult(normalized);
                                            if (advisorResult.faceAnalysis) setFaceAnalysis(advisorResult.faceAnalysis);
                                            if (recoveredSessionId) setSessionId(recoveredSessionId);
                                            router.replace('/result', { scroll: false });
                                        }
                                    } else if (normalized && recoveredSessionId) {
                                        pendingResultRef.current = {
                                            result: normalized,
                                            faceAnalysis: advisorResult.faceAnalysis || null,
                                            sessionId: recoveredSessionId,
                                        };
                                    }
                                } else {
                                    // 非分析中状态，直接渲染缓存结果
                                    if (normalized) setResult(normalized);
                                    if (advisorResult.faceAnalysis) setFaceAnalysis(advisorResult.faceAnalysis);
                                    if (recoveredSessionId) setSessionId(recoveredSessionId);
                                }
                                setLoading(false);
                                // 埋点由独立 effect 在 cohort 判定就绪后统一上报
                                return; // Successfully recovered
                            }
                        } catch (e) {
                            console.warn("Failed to parse cached result", e);
                        }
                    }

                    // If no cached result and not in analyzing mode, redirect back
                    if (searchParams.get('status') !== 'analyzing') {
                        toast.warning("没有找到您的报告数据，请重新完成测评");
                        router.replace("/questions");
                        return;
                    }

                } catch (e) {
                    console.error("Failed to restore result:", e);
                } finally {
                    setLoading(false);
                }
            } else {
                setLoading(false);
            }
        };

        loadClientData().finally(() => setClientDataLoaded(true));
    }, [initialData, router, searchParams, user, toast, isHistoricalReport]);

    // result_view 埋点：等首次数据恢复（clientDataLoaded）且游客端"上一次摘要"恢复完成后
    // 再上报，保证 cohort 标记（首测/派系变化）不因时序竞争而缺失；mock 会话不上报
    useEffect(() => {
        // 必须等结果真正可见再上报：分析中提前上报会污染 result_view 漏斗，
        // 且后续真实浏览因 hasTrackedView 不再上报。
        if (!result || hasTrackedView.current || !clientDataLoaded) return;
        if (serverPreviousSummary === undefined && guestPrevSnapshot === undefined) return;
        trackView();
        hasTrackedView.current = true;
    }, [clientDataLoaded, result, serverPreviousSummary, guestPrevSnapshot, trackView]);

    // --- Environment Data Integration ---
    // REMOVED: Weather component has been disabled per user request


    // --- Auto-Claim Session ---
    // Automatically link guest-initiated session to user account once logged in
    // mock 会话不发起 claim（mock-session 不是真实会话）
    useEffect(() => {
        if (!user || !sessionId || isMock) return;

        const abortController = new AbortController();

        const claimSession = async () => {
            try {
                const claimedKey = STORAGE_KEYS.claimedSession(sessionId);
                if (localStorage.getItem(claimedKey)) return;

                const res = await fetchWithCsrf("/api/advisor/session/claim", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ sessionId }),
                    signal: abortController.signal,
                });

                if (!abortController.signal.aborted && res.ok) {
                    localStorage.setItem(claimedKey, 'true');
                    const reportPath = `/reports/${sessionId}`;
                    if (typeof window !== 'undefined' && window.location.pathname !== reportPath && !window.location.pathname.startsWith('/result')) {
                        router.replace(reportPath);
                    }
                }
            } catch (err: unknown) {
                if (err instanceof DOMException && err.name === 'AbortError') return;
                console.error("Failed to claim session:", err);
            }
        };

        claimSession();

        return () => {
            abortController.abort();
        };
    }, [user, sessionId, router, isMock]);


    // --- Async Analysis Integration ---
    // searchParams and useAsyncAnalysis are declared at the top of the component

    // 免费重试标记失效后清理，避免用户从浏览器后退回问卷时继续复用同一个无效 session
    useEffect(() => {
        if (analysisState.status !== 'error') return;
        if (analysisState.errorCode !== 'FREE_RETRY_INVALID' && analysisState.errorCode !== 'FREE_RETRY_USED') return;
        try {
            localStorage.removeItem(STORAGE_KEYS.ADVISOR_FREE_RETRY);
            localStorage.removeItem(STORAGE_KEYS.ADVISOR_FREE_RETRY_SESSION_ID);
        } catch { /* ignore */ }
    }, [analysisState.status, analysisState.errorCode]);

    // Trigger Async Analysis
    const analysisStartedRef = useRef(false);
    const analysisAbortRef = useRef<AbortController | null>(null);
    // 恢复轮询的中止只应发生在组件卸载时；analysis effect 因依赖变化重跑由
    // analysisStartedRef 去重，cleanup 里 abort 会把正在进行的恢复打断（导致回退重复扣费）
    useEffect(() => () => {
        analysisAbortRef.current?.abort();
        cancelAnalysis();
    }, [cancelAnalysis]);
    const pendingResultRef = useRef<{
        result: ComprehensiveResult;
        faceAnalysis: FaceAnalysisResult | null;
        sessionId: string;
    } | null>(null);

    // 等 auth 初始化后再决定渲染还是跳转，避免登录用户先看到 /result 再闪到 /reports/:id
    useEffect(() => {
        const pending = pendingResultRef.current;
        if (!pending || !authInitializedRef.current) return;
        // eslint-disable-next-line react-hooks/immutability -- 一次性暂存的"读取即消费"清空是有意为之；ref 在 effect 中写读合法
        pendingResultRef.current = null;
        if (userRef.current) {
            router.replace(`/reports/${pending.sessionId}`, { scroll: false });
        } else {
            setResult(pending.result);
            if (pending.faceAnalysis) setFaceAnalysis(pending.faceAnalysis);
            setSessionId(pending.sessionId);
            router.replace('/result', { scroll: false });
        }
    }, [authInitialized, user, router]);

    useEffect(() => {
        const status = searchParams.get('status');
        // Only trigger if we are in 'analyzing' mode, no result yet, and not already running/error
        // Crucial: check 'result' state which might have been populated by loadClientData recovery
        // clientDataLoaded：等待首次数据恢复完成，避免 loadClientData 尚未读出缓存结果就启动新分析；
        // pendingResultRef：缓存结果在等待 auth 初始化时同样不启动新分析
        if (status !== 'analyzing' || !clientDataLoaded || result || pendingResultRef.current) return;
        if (analysisState.status !== 'idle') return;
        if (analysisStartedRef.current) return;
        analysisStartedRef.current = true;

        // Mock 模式：纯前端预览 AnalyzingOverlay，不调用后端；仅开发环境生效，生产环境忽略 mock 参数
        if (isMock && searchParams.get('mock') === 'true') {
            startMock();
            return;
        }
        const abortController = new AbortController();
        analysisAbortRef.current = abortController;

        const execute = async () => {
            try {
                // 1. Try to recover an in-progress session from this browser tab (e.g. page refresh)
                let existingSessionId: string | null = null;
                try {
                    existingSessionId = sessionStorage.getItem(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_ID);
                } catch (e) {
                    console.warn('sessionStorage access failed', e);
                }
                // 只要本地存在分析中 sessionId，就先以服务端状态为准尝试恢复。
                // 不再用 90s 本地 TTL 直接判死：服务端可能仍在跑（face 100s + analyze 90s + 排队），
                // 本地先判死会新建 session 并重复预占额度。只有服务端明确 not_found 才回退新分析。
                const shouldRecover = Boolean(existingSessionId);

                if (shouldRecover) {
                    const recovered = await recoverSession(existingSessionId!, abortController.signal);
                    if (recovered.status === 'error') {
                        // 恢复失败（超时/429/5xx/登录失效）：hook 已写入错误态。
                        // 绝不能在这里回退到全新分析，否则会重复预占额度/重复调用 AI。
                        return;
                    }
                    if (recovered.status === 'completed') {
                        const { result: rawResult, sessionId: recoveredSessionId } = recovered;

                        // Save to localStorage for normal recovery
                        try {
                            // DB 快照不含 sessionId，补齐后再写入（与正常分析路径 useAsyncAnalysis 保存前补 sessionId 一致），
                            // 否则后续无 ?status=analyzing 的 /result 恢复会丢失 sessionId（海报二维码退化为 ?gift=1、
                            // 证书编号缺失、性别弹窗被抑制、auto-claim 不执行）
                            localStorage.setItem(STORAGE_KEYS.ADVISOR_RESULT, JSON.stringify({
                                ...rawResult,
                                sessionId: recoveredSessionId,
                                // 恢复缓存也必须带归属，否则换账号后守卫无法识别
                                userId: userRef.current?.id ?? null,
                            }));
                        } catch (e) {
                            console.warn('localStorage save failed', e);
                        }

                        const normalized = normalizeAnalysisResult(rawResult);

                        // 昵称兜底：localStorage 可能已被首页清空，从会话结果中提取
                        const recoveredNickname = (rawResult as Record<string, unknown>).nickname;
                        if (typeof recoveredNickname === 'string' && recoveredNickname) {
                            setUserNickname(prev => (prev === '您' || prev === userRef.current?.name ? recoveredNickname : prev));
                        }

                        if (authInitializedRef.current) {
                            if (userRef.current) {
                                router.replace(`/reports/${recoveredSessionId}`, { scroll: false });
                            } else {
                                if (normalized) setResult(normalized);
                                if (rawResult.faceAnalysis) {
                                    setFaceAnalysis(rawResult.faceAnalysis as FaceAnalysisResult);
                                }
                                setSessionId(recoveredSessionId);
                                router.replace('/result', { scroll: false });
                            }
                        } else if (normalized) {
                            pendingResultRef.current = {
                                result: normalized,
                                faceAnalysis: (rawResult.faceAnalysis as FaceAnalysisResult) || null,
                                sessionId: recoveredSessionId,
                            };
                        }
                        return;
                    }
                    // 服务端明确 not_found：才允许回退到全新分析（会复用同一 sessionId 以保持幂等）
                }

                // 组件已卸载（卸载时中止了恢复轮询）则不再回退到全新分析，避免重复扣费
                if (abortController.signal.aborted) return;

                // 2. Normal fresh analysis flow
                const analysisResult = await runAnalysis();
                if (!analysisResult) return; // Already running, skip
                const { result: newResult, faceAnalysis: newFace, sessionId: newSessionId } = analysisResult;

                // 昵称兜底：localStorage 可能已被首页清空，从分析结果中提取
                const freshNickname = (newResult as Record<string, unknown>).nickname;
                if (typeof freshNickname === 'string' && freshNickname) {
                    setUserNickname(prev => (prev === '您' || prev === userRef.current?.name ? freshNickname : prev));
                }

                // Save sessionId for sharing
                if (newSessionId) {
                    setSessionId(newSessionId);
                }

                if (!newSessionId) {
                    throw new Error("会话 ID 丢失，请重新测试");
                }

                // 先跳转/暂存，登录用户不在 /result 渲染结果，避免闪烁
                if (authInitializedRef.current) {
                    if (userRef.current) {
                        router.replace(`/reports/${newSessionId}`, { scroll: false });
                    } else {
                        setResult(newResult as unknown as ComprehensiveResult);
                        if (newFace) setFaceAnalysis(newFace);
                        setSessionId(newSessionId);
                        router.replace('/result', { scroll: false });
                    }
                } else {
                    pendingResultRef.current = {
                        result: newResult as unknown as ComprehensiveResult,
                        faceAnalysis: newFace || null,
                        sessionId: newSessionId,
                    };
                }

            } catch (e: unknown) {
                console.error("Async analysis error caught in component:", e);
                // Reset ref so user can retry if they want
                analysisStartedRef.current = false;
            }
        };
        execute();
    }, [searchParams, result, analysisState.status, clientDataLoaded, runAnalysis, recoverSession, router, startMock, isMock]);

    // 分析完成/失败、或结果已就绪：加载层退出、页面即将跳转结果页，
    // 主动关闭等待期的派系介绍弹层，避免其以更高 z 层级浮在结果页/错误页上
    useEffect(() => {
        if (result || analysisState.status === 'completed' || analysisState.status === 'error') {
            setShowSkinTypesModal(false);
        }
    }, [result, analysisState.status]);

    // Mock 完成后注入假数据，渲染结果页（动态加载 mock 数据，不影响生产包体积）；仅开发环境生效
    useEffect(() => {
        if (!isMock || searchParams.get('mock') !== 'true') return;
        if (analysisState.status !== 'completed') return;
        import("./mock-result").then(({ MOCK_RESULT, MOCK_FACE_ANALYSIS }) => {
            setResult(MOCK_RESULT);
            setFaceAnalysis(MOCK_FACE_ANALYSIS);
            setUserNickname("测试用户");
            setSocialGender("female");
            setSessionId("mock-session");
            router.replace('/result?mock=done', { scroll: false });
        });
    }, [analysisState.status, searchParams, router, isMock]);

    // Enhanced Loading State（防抖）：本地缓存恢复通常在数十毫秒内完成，
    // 延迟 250ms 再显示全屏分析遮罩，避免"闪现一下全屏 loading"；期间已出结果则完全不显示
    const isAsyncAnalyzing = (searchParams.get('status') === 'analyzing' && searchParams.get('mock') !== 'true') || !['idle', 'completed', 'error'].includes(analysisState.status);
    const showLoading = loading || (!result && isAsyncAnalyzing);
    const [showLoadingOverlay, setShowLoadingOverlay] = useState(false);
    useEffect(() => {
        if (!showLoading) {
            setShowLoadingOverlay(false);
            return;
        }
        const timer = setTimeout(() => setShowLoadingOverlay(true), 250);
        return () => clearTimeout(timer);
    }, [showLoading]);

    // 入口守卫判定未就绪（SSR 或挂载前）：渲染加载态，避免水合不一致（React #418）
    if (accessDenied === null) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-brand-canvas">
                <ScanFace className="w-12 h-12 text-brand-bronze animate-pulse" />
            </div>
        );
    }

    // 入口守卫：拒绝访问时显示友好提示，而非静默跳转
    if (accessDenied) {
        return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-brand-canvas-warm/80 backdrop-blur-sm" />
                <div className="relative w-full max-w-lg bg-card/95 backdrop-blur-sm rounded-2xl p-8 border border-brand-charcoal/[0.08] shadow-sm">
                    <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
                        <div className="sm:w-[60%] text-center sm:text-left">
                            <h3 className="text-lg font-bold text-[var(--color-brand-charcoal)] mb-3 sm:mb-2">未授权访问</h3>
                            <p className="text-[13px] text-foreground/75 font-light leading-[1.8] tracking-[0.06em]">请从首页开始皮肤测评，完成问卷后即可查看您的分析报告。</p>
                        </div>
                        <div className="flex flex-col gap-3 sm:gap-2 shrink-0 w-full sm:w-[40%]">
                            <button
                                onClick={() => navPush("/")}
                                className="px-6 h-10 border border-brand-charcoal/60 text-foreground hover:bg-brand-charcoal/[0.07] hover:border-brand-charcoal text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                            >
                                返回首页
                            </button>
                        </div>
                    </div>
                </div>
                <Image src="/images/watermark.webp" alt="" width={200} height={200} className="absolute bottom-4 left-1/2 -translate-x-1/2 w-32 h-auto object-contain opacity-15 pointer-events-none" unoptimized />
            </div>
        );
    }

    // 隐私守卫：游客测肤已下线，登出后不应再展示本机缓存的分析报告。
    // 仅对非历史报告生效（/reports/:id 由中间件保护）；本地 dev mock 预览放行；
    // 未初始化（authInitialized=false）或存在服务端会话（serverUser）时先放行，避免误伤。
    const privacyGate = !isHistoricalReport && !isMock && authInitialized && !effectiveUser;
    if (privacyGate) {
        return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-brand-canvas-warm/80 backdrop-blur-sm" />
                <div className="relative w-full max-w-lg bg-card/95 backdrop-blur-sm rounded-2xl p-8 border border-brand-charcoal/[0.08] shadow-sm">
                    <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
                        <div className="sm:w-[60%] text-center sm:text-left">
                            <h3 className="text-lg font-bold text-[var(--color-brand-charcoal)] mb-3 sm:mb-2">登录后查看报告</h3>
                            <p className="text-[13px] text-foreground/75 font-light leading-[1.8] tracking-[0.06em]">测肤报告与您的账户绑定，请登录后查看属于您的分析结果。</p>
                        </div>
                        <div className="flex flex-col gap-3 sm:gap-2 shrink-0 w-full sm:w-[40%]">
                            <button
                                onClick={() => openAuthModal("login")}
                                className="px-6 h-10 bg-brand-charcoal text-white hover:bg-brand-charcoal/90 text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                            >
                                登录 / 注册
                            </button>
                            <button
                                onClick={() => navPush("/")}
                                className="px-6 h-10 border border-brand-charcoal/60 text-foreground hover:bg-brand-charcoal/[0.07] hover:border-brand-charcoal text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                            >
                                返回首页
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // Error State
    if (analysisState.status === 'error') {
        const errorMessage = analysisState.error || "";
        const errorCode = analysisState.errorCode;
        const isRequireLogin = errorCode === 'UNAUTHORIZED';
        const isConsentRequired = errorCode === 'CONSENT_REQUIRED';
        const isImageValidation = errorCode === 'IMAGE_VALIDATION';
        const isFaceRequired = errorCode === 'FACE_REQUIRED';
        const isFreeRetryUsed = errorCode === 'FREE_RETRY_USED';
        const isFreeRetryInvalid = errorCode === 'FREE_RETRY_INVALID';
        const isQuotaError = errorCode === 'QUOTA';
        const isRateLimited = errorCode === 'RATE_LIMITED';
        const isAiUnavailable = errorCode === 'AI_UNAVAILABLE';
        const isAnswersMissing = errorCode === 'ANSWERS_MISSING';
        const isAccountDisabled = errorCode === 'ACCOUNT_DISABLED';
        const isAnalysisCompleted = errorCode === 'ANALYSIS_COMPLETED';
        const isNotFound = errorCode === 'NOT_FOUND' || errorCode === 'FORBIDDEN';
        // 普通/银卡是终身额度，金卡/钻石是每日额度；服务端文案已明确“今日/明天”。
        const isDailyQuota = errorMessage.includes('今日') || errorMessage.includes('明天');
        const errorTitle = isRequireLogin
            ? "测肤需登录后使用"
            : isConsentRequired
                ? "需要重新授权"
                : isImageValidation
                    ? "照片未通过校验"
                    : isFaceRequired
                        ? "请先完成扫脸拍摄"
                        : isFreeRetryUsed
                            ? "免费重试机会已用完"
                            : isFreeRetryInvalid
                                ? "免费重试已失效"
                                : isAccountDisabled
                                    ? "账号暂时无法测肤"
                                    : isAnalysisCompleted
                                        ? "该结果已完成分析"
                                        : isNotFound
                                            ? "报告不存在或无权查看"
                                            : isQuotaError
                                                ? (isDailyQuota ? "今日测试次数已用完" : "测肤次数已用完")
                                                : isRateLimited
                                                    ? "当前访问人数较多"
                                                    : isAiUnavailable
                                                        ? "AI 服务暂时繁忙"
                                                        : isAnswersMissing
                                                            ? "答题数据缺失"
                                                            : "分析遇到了一些问题";
        return (
            <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" />

                <div className="relative w-full max-w-lg bg-card/95 backdrop-blur-sm rounded-2xl p-8 border border-brand-charcoal/[0.08] shadow-sm">
                    <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
                        <div className="sm:w-[60%] text-center sm:text-left">
                            <h3 className="text-lg font-bold text-[var(--color-brand-charcoal)] mb-3 sm:mb-2">
                                {errorTitle}
                            </h3>
                            <p className="text-[13px] text-foreground/75 font-light leading-[1.8] tracking-[0.06em]">
                                {analysisState.error || "服务器暂时无法响应，请稍后再试。"}
                            </p>
                        </div>
                        <div className="flex flex-col gap-3 sm:gap-2 shrink-0 w-full sm:w-[40%]">
                            {isRequireLogin ? (
                                <>
                                    <button
                                        onClick={() => openAuthModal("login")}
                                        className="px-6 h-10 bg-brand-charcoal text-white hover:bg-brand-charcoal/90 text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                    >
                                        登录 / 注册
                                    </button>
                                    <button
                                        onClick={() => navPush("/")}
                                        className="px-6 h-10 border border-brand-charcoal/60 text-foreground hover:bg-brand-charcoal/[0.07] hover:border-brand-charcoal text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                    >
                                        返回首页
                                    </button>
                                </>
                            ) : isConsentRequired ? (
                                <button
                                    onClick={() => navPush("/")}
                                    className="px-6 h-10 bg-brand-charcoal text-white hover:bg-brand-charcoal/90 text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                >
                                    返回首页重新授权
                                </button>
                            ) : isImageValidation || isFaceRequired ? (
                                <>
                                    <button
                                        onClick={() => {
                                            try {
                                                sessionStorage.setItem(
                                                    STORAGE_KEYS.ADVISOR_FACE_ERROR,
                                                    analysisState.errorDetails || errorMessage
                                                );
                                            } catch { /* ignore */ }
                                            navPush("/face-scan");
                                        }}
                                        className="px-6 h-10 bg-brand-charcoal text-white hover:bg-brand-charcoal/90 text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                    >
                                        重新拍摄
                                    </button>
                                    <button
                                        onClick={() => navPush("/")}
                                        className="px-6 h-10 border border-brand-charcoal/60 text-foreground hover:bg-brand-charcoal/[0.07] hover:border-brand-charcoal text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                    >
                                        返回首页
                                    </button>
                                </>
                            ) : isFreeRetryUsed ? (
                                <button
                                    onClick={() => navPush("/")}
                                    className="px-6 h-10 bg-brand-charcoal text-white hover:bg-brand-charcoal/90 text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                >
                                    返回首页
                                </button>
                            ) : isFreeRetryInvalid ? (
                                <button
                                    onClick={() => navPush("/questions?edit=true")}
                                    className="px-6 h-10 bg-brand-charcoal text-white hover:bg-brand-charcoal/90 text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                >
                                    重新填写问卷
                                </button>
                            ) : isAccountDisabled || isNotFound ? (
                                <button
                                    onClick={() => navPush("/")}
                                    className="px-6 h-10 border border-brand-charcoal/60 text-foreground hover:bg-brand-charcoal/[0.07] hover:border-brand-charcoal text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                >
                                    返回首页
                                </button>
                            ) : isAnalysisCompleted ? (
                                <button
                                    onClick={() => navPush("/account?tab=diary")}
                                    className="px-6 h-10 bg-brand-charcoal text-white hover:bg-brand-charcoal/90 text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                >
                                    查看测肤记录
                                </button>
                            ) : isAnswersMissing ? (
                                <button
                                    onClick={() => navPush("/questions?edit=true")}
                                    className="px-6 h-10 bg-brand-charcoal text-white hover:bg-brand-charcoal/90 text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                >
                                    重新填写问卷
                                </button>
                            ) : isQuotaError ? (
                                <button
                                    onClick={() => navPush("/")}
                                    className="px-6 h-10 border border-brand-charcoal/60 text-foreground hover:bg-brand-charcoal/[0.07] hover:border-brand-charcoal text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                >
                                    返回首页
                                </button>
                            ) : (
                                <>
                                    <button
                                        onClick={() => {
                                            // 失败会话已暂存 sessionId：服务端幂等，重试不会额外扣次。
                                            // 清掉“分析中”恢复标记，避免 effect 先去 recover 已失败的 pending 会话；
                                            // 保留 ADVISOR_FAILED_ANALYSIS，让 runAnalysis 复用同一 session。
                                            try {
                                                sessionStorage.removeItem(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_ID);
                                                sessionStorage.removeItem(STORAGE_KEYS.ADVISOR_ANALYZING_STARTED_AT);
                                                localStorage.removeItem(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_LOCAL);
                                            } catch { /* ignore */ }
                                            analysisStartedRef.current = false;
                                            reset();
                                        }}
                                        className="px-6 h-10 bg-brand-charcoal text-white hover:bg-brand-charcoal/90 text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                    >
                                        重试分析
                                    </button>
                                    <button
                                        onClick={() => navPush(errorRetryTarget)}
                                        className="px-6 h-10 border border-brand-charcoal/60 text-foreground hover:bg-brand-charcoal/[0.07] hover:border-brand-charcoal text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                                    >
                                        {errorRetryLabel}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
                <Image src="/images/watermark.webp" alt="" width={200} height={200} className="absolute bottom-4 left-1/2 -translate-x-1/2 w-32 h-auto object-contain opacity-15 pointer-events-none" unoptimized />
            </div>
        );
    }

    // Fallback if truly nothing to show (not loading, no result)
    if (!result && !showLoading) {
        return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-brand-canvas-warm/80 backdrop-blur-sm" />
                <div className="relative w-full max-w-lg bg-card/95 backdrop-blur-sm rounded-2xl p-8 border border-brand-charcoal/[0.08] shadow-sm">
                    <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
                        <div className="sm:w-[60%] text-center sm:text-left">
                            <h3 className="text-lg font-bold text-[var(--color-brand-charcoal)] mb-3 sm:mb-2">报告暂时无法加载</h3>
                            <p className="text-[13px] text-foreground/75 font-light leading-[1.8] tracking-[0.06em]">请重新开始一次肌肤检测，获取您的专属分析报告。</p>
                        </div>
                        <div className="flex flex-col gap-3 sm:gap-2 shrink-0 w-full sm:w-[40%]">
                            <button
                                onClick={() => navPush(errorRetryTarget)}
                                className="px-6 h-10 border border-brand-charcoal/60 text-foreground hover:bg-brand-charcoal/[0.07] hover:border-brand-charcoal text-[13px] font-light tracking-[0.1em] transition-all duration-300 whitespace-nowrap w-full"
                            >
                                {errorRetryLabel === "重新填写问卷" ? "重新测试" : errorRetryLabel}
                            </button>
                        </div>
                    </div>
                </div>
                <Image src="/images/watermark.webp" alt="" width={200} height={200} className="absolute bottom-4 left-1/2 -translate-x-1/2 w-32 h-auto object-contain opacity-15 pointer-events-none" unoptimized />
            </div>
        );
    }

    return (
        <ResultErrorBoundary resetKeys={[id, sessionId]}>
            <>
            <AnimatePresence mode="wait">
                {showLoadingOverlay && (
                    <AnalyzingOverlay
                        key="analyzing-overlay"
                        progress={analysisState.progress}
                        status={analysisState.status}
                        onCancel={() => {
                            cancelAnalysis();
                            navPush('/');
                        }}
                        queuePosition={analysisState.queuePosition}
                        queueWaitSeconds={analysisState.queueWaitSeconds}
                        onShowSkinTypes={() => setShowSkinTypesModal(true)}
                    />
                )}
            </AnimatePresence>

            {/* 等待期派系介绍弹层：挂在 overlay 外层，overlay 完成卸载时不受影响；
                hideTestCTA 隐藏"测一测"入口，防止用户被导离进行中的分析 */}
            {shouldRenderSkinTypesModal && (
                <SkinTypesModal
                    isOpen={showSkinTypesModal}
                    onClose={() => setShowSkinTypesModal(false)}
                    hideTestCTA
                />
            )}

            {/* --- GENDER MISMATCH MODAL --- */}
            <AnimatePresence>
                {showGenderMismatchModal && (
                    <GenderMismatchModal
                        key="gender-mismatch"
                        faceAnalysis={faceAnalysis}
                        socialGender={socialGender}
                        hasUsedFreeRetry={hasUsedFreeRetry}
                        onRetry={handleMismatchRetry}
                        onContinue={handleMismatchContinue}
                    />
                )}
            </AnimatePresence>


            {result && (
                <div className={styles.container}>
                    {/* 顶部栏：全局固定，三段式（回首页 / logo / 用户身份区），跨两页共享（不随页面层滚动）。
                        底色随页面切换：证书面与封面层米色一致（topBarCover），报告面用默认毛玻璃底 */}
                    <header className={`${styles.topBar} ${pageIndex === 0 ? styles.topBarCover : ""}`}>
                        <div className={styles.topBarInner}>
                            <button
                                onClick={() => navPush('/')}
                                disabled={isNavigating}
                                className="justify-self-start inline-flex items-center gap-1.5 min-w-[44px] min-h-[44px] p-2 sm:px-3 sm:py-2 text-muted-foreground hover:text-foreground transition-colors rounded-md hover:bg-olive/5 touch-manipulation active:scale-95 disabled:opacity-40"
                                aria-label="回到首页"
                            >
                                <House className="w-6 h-6 sm:w-5 sm:h-5" strokeWidth={1.5} />
                                <span className="hidden sm:inline text-[14px] font-medium tracking-[0.1em]">回到首页</span>
                            </button>

                            <Image
                                src="/NIHPLOD-logo.svg"
                                alt="NIHPLOD"
                                width={120}
                                height={30}
                                className="h-7 md:h-9 w-auto object-contain justify-self-center"
                                priority
                            />

                            <div className="justify-self-end flex items-center gap-3 md:gap-4">
                                <UserBadge accountOpenSeq={accountOpenSeq} accountOpenTab={accountOpenTab} />
                            </div>
                        </div>
                    </header>

                    {/* ===== 两页切换：封面（第一面）/ 报告（第二面），交叉淡入淡出 ===== */}
                    <AnimatePresence initial={false}>
                        {pageIndex === 0 && (
                            <m.div
                                key="cover-layer"
                                id="result-panel-0"
                                role="tabpanel"
                                aria-labelledby="result-tab-0"
                                className={`${styles.pageLayer} ${styles.coverLayer} flex flex-col`}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeInOut" }}
                            >
                                {/* 标题固定顶部；证书卡紧跟页头，tab 到标题/卡片的间距一致。
                                    证书面整面铺丝绸纹理（silk-texture.png，米色兜底）；页脚仅桌面端展示
                                    （mt-auto 沉底，simple 变体：版权 + AI 声明单行），移动端保持沉浸式不展示 */}
                                <ResultHeader nickname={userNickname} skinStateValue={skinStateValue} pageIndex={pageIndex} onSwitchPage={(idx) => { if (idx === 0) handleOpenCover(); else handleFlipToReport(); }} />
                                {expired && <ExpiredReportBanner />}
                                <div className="w-full">
                                    <div className="max-w-[900px] mx-auto px-6 md:px-8">
                                        <section aria-label="肌智派证书（第一面）">
                                        <ShareCardPage
                                            nickname={userNickname}
                                            score={faceAnalysis?.overallScore ?? undefined}
                                            percentile={scorePercentile}
                                            percentileSampleSize={percentileSampleSize}
                                            testDate={certDate}
                                            reportId={sessionId}
                                            skinType={result?.skinProfile?.type || 'combination'}
                                            budget={ipBudget}
                                            skincareFrequency={ipSkincareFrequency}
                                            persona={certPersonaKey}
                                            gender={socialGender}
                                            summary={result?.analysis?.summary}
                                            concerns={result?.skinProfile?.concerns}
                                            onDownloadPoster={certPoster.handleRequestSavePoster}
                                            isPosterLoading={certPoster.isGeneratingPoster}
                                            isPercentileLoading={percentileLoading}
                                            onOpenReport={handleFlipToReport}
                                            onReTest={handleReTest}
                                            reTestBlockedReason={reTestBlockedReason}
                                            onGift={() => setShowGiftModal(true)}
                                            isReturning={!!prevSum}
                                        />
                                    </section>
                                </div>
                                </div>
                                {/* 桌面端页脚：版权 + AI 声明单行（simple 变体，不含备案链接） */}
                                <footer className="hidden lg:block w-full mt-auto pb-6 pt-8">
                                    <ResultFooter simple />
                                </footer>
                            </m.div>
                        )}

                        {pageIndex === 1 && (
                            <m.div
                                key="report-layer"
                                ref={setReportLayerRef}
                                id="result-panel-1"
                                role="tabpanel"
                                aria-labelledby="result-tab-1"
                                className={styles.pageLayer}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: reduceMotion ? 0 : 0.3, ease: "easeInOut" }}
                                onScroll={(e) => { reportScrollTopRef.current = e.currentTarget.scrollTop; }}
                            >
                                {/* 游客测肤已下线：原「注册保存报告」横幅已移除（游客无法产生新报告，登录态未就绪时的闪现也是误伤） */}
                                <ResultHeader nickname={userNickname} skinStateValue={skinStateValue} pageIndex={pageIndex} onSwitchPage={(idx) => { if (idx === 0) handleOpenCover(); else handleFlipToReport(); }} />
                                {expired && <ExpiredReportBanner />}

                                {/* 带妆拍摄提示条：固定兜底，不依赖 AI 是否在正文写入"仅供参考" */}
                                {isMakeupCapture && (
                                    <div className="w-full bg-brand-warning/10 border-b border-brand-warning/30 relative z-10">
                                        <div className="max-w-[1440px] mx-auto px-4 py-2.5 flex items-start gap-2">
                                            <Info className="w-4 h-4 text-brand-warning shrink-0 mt-0.5" strokeWidth={2} />
                                            <p className="text-[12px] sm:text-[13px] leading-relaxed text-brand-bronze-dark">
                                                本次为带妆拍摄，色斑、泛红、肤色类结论仅供参考；如需更准确的判断，建议素颜自然光下复测。
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {/* Validation Warning Banner */}
                                {faceAnalysis?.validation && !faceAnalysis.validation.isValid && !dismissValidationWarning && (
                                    <div className="w-full bg-brand-danger/10 border-b border-brand-danger/30 relative z-10">
                                        <div className="max-w-[1440px] mx-auto px-4 py-3 pr-10 flex items-start gap-3">
                                            <AlertCircle className="w-5 h-5 text-brand-danger shrink-0 mt-0.5" />
                                            <div className="flex-1">
                                                <h4 className="text-sm font-semibold text-brand-danger-strong mb-0.5">照片质量提示</h4>
                                                <p className="text-sm text-brand-danger-strong leading-relaxed">
                                                    {faceAnalysis.validation.message}
                                                </p>
                                            </div>
                                            <button
                                                onClick={() => {
                                                    setDismissValidationWarning(true);
                                                    try { sessionStorage.setItem('advisor_dismiss_validation', 'true'); } catch { /* ignore */ }
                                                }}
                                                className="absolute right-4 top-3 p-1 rounded-full hover:bg-brand-danger/15 text-brand-danger transition-colors"
                                                aria-label="关闭提示"
                                            >
                                                <X className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Main Content（layout 已提供唯一 <main> 地标，这里用 div 避免嵌套）。
                                    所有板块统一在 styles.main 容器内，由 gap（24/32px）规范间距、滚动同宽对齐 */}
                                <div className={`${styles.main} lg:gap-8`}>
                                    <section aria-label="测肤报告（第二面）">
                                        <ReportPage
                                            result={result}
                                            faceAnalysis={faceAnalysis}
                                            nickname={userNickname}
                                            previousSummary={prevSum || null}
                                            sessionId={sessionId}
                                            reTestBlockedReason={reTestBlockedReason}
                                            onOpenDiary={() => {
                                                setAccountOpenTab("diary");
                                                setAccountOpenSeq((n) => n + 1);
                                            }}
                                        />
                                    </section>

                                    {/* 行动区：把报告建议落到执行层（产品 + 顾问） */}
                                    <section id="action-plan" aria-labelledby="action-plan-title" className="scroll-mt-32 pt-2 lg:pt-4">
                                        <div className="text-center">
                                            <h2 id="action-plan-title" className="text-lg lg:text-2xl font-bold text-brand-charcoal tracking-wide">
                                                下一步行动
                                            </h2>
                                            <p className="mt-2 text-xs lg:text-sm text-brand-ink-soft">
                                                把报告里的建议落到每天：选对产品，或让顾问帮你执行
                                            </p>
                                        </div>

                                    {/* 产品推荐 - 与报告卡同一容器宽度（不再各自控制 padding） */}
                                    <ProductRecommendationSection
                                        products={(result.products || []).map(p => ({
                                            id: p.id,
                                            name: p.name,
                                            category: p.category,
                                            image: p.image,
                                            images: p.images || null,
                                            price: p.price ?? '',
                                            reason: p.reason,
                                            description: p.description || null,
                                            ingredients: p.ingredients || null,
                                            keyIngredients: p.keyIngredients || [],
                                            benefits: p.benefits || [],
                        affiliateLinks: p.affiliateLinks || null,
                        purchaseLinks: p.purchaseLinks || [],
                        origin: p.origin || null,
                        capacity: p.capacity || null,
                        howToUse: p.howToUse || null,
                                            source: p.source,
                                        } satisfies ProductCardData))}
                                        isLoading={loading}
                                        faceAnalysis={faceAnalysis}
                                        onProductClick={(productId) => {
                                            const product = result.products?.find(p => p.id === productId);
                                            if (product && !isMock) {
                                                trackProductClick(productId, product.name);
                                            }
                                        }}
                                        centered
                                        sessionId={sessionId}
                                    />

                                    {/* 专属护肤顾问服务：按会员等级展示对应内容（未登录/普通会员/银卡及以上） */}
                                    <AdvisorServiceSection
                                        onLogin={() => openAuthModal("login")}
                                        onOpenMembership={() => {
                                            setAccountOpenTab("vip");
                                            setAccountOpenSeq((n) => n + 1);
                                        }}
                                    />
                                    </section>

                                    {/* Global Footer（与证书面共用） */}
                                    <footer className="w-full bg-transparent mt-0">
                                        <ResultFooter />
                                    </footer>
                                </div>
                            </m.div>
                        )}
                    </AnimatePresence>

                    {/* 两页切换 tab 已上移至标题下方（ResultHeader 内），底部悬浮 tab 移除 */}

                    {/* 右下角浮动：行动区直达 + 回到顶部 */}
                    <AnimatePresence>
                        {pageIndex === 1 && showBackTop && (
                            <m.button
                                key="go-action-plan"
                                initial={{ opacity: 0, scale: 0.8, y: 8 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.8, y: 8 }}
                                transition={{ duration: 0.18, ease: "easeOut" }}
                                onClick={() => {
                                    const el = document.getElementById("action-plan");
                                    el?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
                                }}
                                className="fixed right-4 bottom-[calc(max(1.5rem,env(safe-area-inset-bottom))+3.5rem)] z-40 inline-flex h-10 items-center justify-center rounded-full border border-brand-charcoal/10 bg-card/85 px-4 text-[12px] font-medium text-[var(--color-brand-charcoal-light)] backdrop-blur-md shadow-[0_6px_20px_rgba(23,62,85,0.14)] transition-all duration-200 hover:bg-[var(--color-brand-charcoal-light)] hover:text-white"
                            >
                                下一步行动
                            </m.button>
                        )}
                    </AnimatePresence>
                    <AnimatePresence>
                        {pageIndex === 1 && showBackTop && (
                            <m.button
                                key="back-to-top"
                                initial={{ opacity: 0, scale: 0.8, y: 8 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.8, y: 8 }}
                                transition={{ duration: 0.18, ease: "easeOut" }}
                                onClick={() => reportLayerRef.current?.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" })}
                                className="fixed right-4 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-40 w-11 h-11 inline-flex items-center justify-center rounded-full border border-brand-charcoal/10 bg-card/85 backdrop-blur-md text-[var(--color-brand-charcoal-light)] shadow-[0_6px_20px_rgba(23,62,85,0.14)] hover:bg-[var(--color-brand-charcoal-light)] hover:text-white hover:border-transparent hover:shadow-[0_8px_24px_rgba(23,62,85,0.22)] active:scale-95 transition-all duration-200"
                                aria-label="回到顶部"
                            >
                                <ArrowUp className="w-5 h-5" strokeWidth={2.25} />
                            </m.button>
                        )}
                    </AnimatePresence>

                    {certPoster.posterError && (
                        <div
                            role="alert"
                            className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-brand-danger/10 border border-brand-danger/30 text-brand-danger-strong text-sm shadow-lg"
                        >
                            <span>{certPoster.posterError}</span>
                            <button
                                type="button"
                                onClick={certPoster.clearPosterError}
                                aria-label="关闭提示"
                                className="shrink-0 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" strokeWidth={2} />
                            </button>
                        </div>
                    )}
                    {/* 证书版式选择：标准版（含二维码）/ 分享版（无二维码），点选即生成 */}
                    {certPoster.shouldRenderCertVariantPicker && (
                        <CertVariantPicker
                            isOpen={certPoster.showCertVariantPicker}
                            persona={certPersonaKey}
                            gender={socialGender}
                            selectedId={certPoster.certVariant}
                            onSelect={certPoster.handlePickCertVariant}
                            onClose={certPoster.closeCertVariantPicker}
                        />
                    )}

                    {/* 微信内嵌浏览器海报保存兜底：移动端长按 / 桌面端右键另存；点「已保存，关闭」才计分享埋点 */}
                    <PosterSaveModal
                        imageUrl={certPoster.savedPosterForSave}
                        variant={certPoster.posterSaveIsDesktop ? "desktop" : "mobile"}
                        onClose={certPoster.closePosterSaveModal}
                        onSaved={certPoster.markPosterSaved}
                    />

                    {/* 肌智派送好礼活动弹窗：结果页原地打开（懒挂载，首次点开才加载分包） */}
                    {shouldRenderGiftModal && (
                        <GiftModal isOpen={showGiftModal} onClose={() => setShowGiftModal(false)} />
                    )}
                </div>)}
        </>
        </ResultErrorBoundary>
    );
}
