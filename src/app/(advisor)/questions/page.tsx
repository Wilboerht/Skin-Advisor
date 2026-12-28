"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { DEFAULT_QUESTIONS, type Question } from "@/config/questions";
import { QuestionStep } from "@/components/advisor/QuestionStep";
import { GenderSelection } from "@/components/advisor/GenderSelection";
import { FlowChrome } from "@/components/advisor/FlowChrome";
import { QuestionEntryLoadingScreen } from "@/components/advisor/QuestionEntryLoadingScreen";
import {
    FlowActionButton,
    FlowLoadingContent,
    FlowStateContent,
    flowActionIconClass,
} from "@/components/advisor/FlowState";
import { DialogActionButton } from "@/components/ui/DialogActionButton";

import { m, AnimatePresence, type Variants } from "framer-motion";
import { Loader2, ArrowRight, CircleAlert, ClipboardCheck, Clock, LogOut, RefreshCw, ShieldCheck, WifiOff } from "lucide-react";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import {
    FLOW_CONFIRM_SHEET_BODY_CLASS,
    FLOW_CONFIRM_SHEET_FOOTER_CLASS,
    FLOW_CONFIRM_SHEET_HEADER_CLASS,
    FLOW_CONFIRM_SHEET_TEXT_CLASS,
} from "@/components/ui/modal-styles";
import { useAdvisorAnalytics } from "@/hooks/useAdvisorAnalytics";
import { useAuthModal } from "@/components/auth/AuthModalContext";
import { useUser } from "@/components/auth/UserProvider";
import { scheduleFaceModelPreload } from "@/lib/face-models";
import { hasPrivacyConsent } from "@/lib/consent-storage";
import { ensureClientConsent } from "@/lib/consent-client";
import {
    getOrCreateAnalyticsSessionId,
    rotateAnalyticsSessionId,
    setAnalyticsSessionId,
} from "@/lib/analytics-session";
import { canReuseFailedAnalysis, fingerprintAnswers } from "@/lib/failed-analysis-retry";
import { clearFailedAnalysisRetry, readFailedAnalysisRetry } from "@/hooks/async-analysis/storage";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { usePendingNavigation } from "@/hooks/use-pending-navigation";
import { RoutePendingOverlay } from "@/components/ui/Spinner";

const safeStorage = {
    get: (key: string) => {
        try { return localStorage.getItem(key); } catch { return null; }
    },
    set: (key: string, value: string) => {
        try { localStorage.setItem(key, value); } catch (e) { console.warn("Failed to write to localStorage", e); }
    },
    remove: (key: string) => {
        try { localStorage.removeItem(key); } catch { /* ignore */ }
    },
};

const createStepVariants = (reduceMotion: boolean): Variants => ({
    enter: (direction: number) => ({
        opacity: 0,
        x: reduceMotion || direction === 0 ? 0 : direction > 0 ? 24 : -24,
    }),
    center: {
        opacity: 1,
        x: 0,
        transition: { duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] },
    },
    exit: (direction: number) => ({
        opacity: 0,
        x: reduceMotion ? 0 : direction > 0 ? -16 : 16,
        pointerEvents: "none",
        transition: { duration: reduceMotion ? 0 : 0.16, ease: "easeIn" as const },
    }),
});

export default function QuestionsPage() {
    // 预取首页与扫脸页路由，避免顶栏/提交后的入口冷导航"点了没反应"
    const { navigate, isPending, isPendingKey } = usePendingNavigation(["/", "/face-scan"]);
    // 登录用户的官网资料性别：作为性别页预选项（仍需用户点击确认，不再静默跳过）
    const { user, isInitialized: isUserInitialized } = useUser();
    const [gender, setGender] = useState<"female" | "male" | null>(null);
    // 预选性别来源：previous=之前的测肤记录（本地存储）/ profile=个人账号信息 / null=无预选
    const [genderSource, setGenderSource] = useState<"previous" | "profile" | null>(null);
    // 用户是否已在性别页确认（含直接点卡片）。未确认时始终停留在性别页：
    // 预选只是高亮 + 分情况文案，必须由用户显式点击才进入问卷
    const [genderConfirmed, setGenderConfirmed] = useState(false);
    // 资料性别默认值是否已决策（套用/不套用）。未决时性别页位置渲染加载态，
    // 避免先闪出"无预选"标题再切换为"个人账号信息"文案
    const [profileGenderResolved, setProfileGenderResolved] = useState(false);
    const [currentStepIndex, setCurrentStepIndex] = useState(0);
    const [answers, setAnswers] = useState<Record<string, unknown>>({});
    const [direction, setDirection] = useState(0);
    const [showExitConfirm, setShowExitConfirm] = useState(false);
    const { trackQuestionnaireStart, trackQuestionnaireComplete } = useAdvisorAnalytics();
    const hasTrackedStart = useRef(false);
    // 每个挂载周期最多轮换一次埋点会话，避免返回性别页重复确认时把同一份问卷拆到两个会话
    const analyticsRotatedRef = useRef(false);
    // 是否从本地恢复了真实进度（答案/性别）。恢复的用户点击确认不算"新开始"，避免重复上报
    const resumedProgressRef = useRef(false);

    // 追踪答题质量
    const sessionStartTime = useRef(0);
    const startStepIndex = useRef(0);
    const [showQualityWarning, setShowQualityWarning] = useState(false);
    const [pendingAnswers, setPendingAnswers] = useState<Record<string, unknown> | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    // 同步提交锁：setIsSubmitting 是异步的，双击/自动切题+手动继续仍可能重复提交
    const submitLockRef = useRef(false);
    // 路由跳转卡住时的兜底：超时后改走整页导航，避免一直停在“正在准备面部扫描”
    const submitNavFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const genderScrollRef = useRef<HTMLDivElement>(null);
    // 自动切题定时器（单选/互斥多选 300ms 后自动跳转），用于清理与防重入
    const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // 同步跟踪最新 answers，供自动切题定时器回调校验（闭包捕获的是旧 state）
    const answersRef = useRef(answers);
    // 清除未触发的自动切题定时器（手动继续/返回/提交/卸载时都要调用）
    const clearAutoAdvance = () => {
        if (autoAdvanceTimerRef.current) {
            clearTimeout(autoAdvanceTimerRef.current);
            autoAdvanceTimerRef.current = null;
        }
    };
    const [restoredStepIndex, setRestoredStepIndex] = useState<number | null>(null);

    // 锁定 body 滚动，防止 iPhone 上出现滚动条 / overscroll（与首页一致）
    useBodyScrollLock({ enabled: true });
    const reduceMotion = usePrefersReducedMotion();
    const stepVariants = createStepVariants(reduceMotion);
    const focusFrameRef = useRef<number | null>(null);

    // 步骤退场完成后聚焦新题目标题，避免自动推进后焦点掉到 <body>
    const focusCurrentQuestion = useCallback(() => {
        if (focusFrameRef.current !== null) {
            window.cancelAnimationFrame(focusFrameRef.current);
        }
        focusFrameRef.current = window.requestAnimationFrame(() => {
            focusFrameRef.current = null;
            const heading = scrollContainerRef.current?.querySelector<HTMLElement>("h2");
            if (!heading) return;
            heading.setAttribute("tabindex", "-1");
            heading.focus({ preventScroll: true });
        });
    }, []);

    useEffect(() => () => {
        if (focusFrameRef.current !== null) {
            window.cancelAnimationFrame(focusFrameRef.current);
        }
    }, []);

    // AI 配置校验
    const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
    const [configMessage, setConfigMessage] = useState("");
    // 区分"服务未配置"与"网络错误"，前者是运营态，后者需要提供重试
    const [configNetworkError, setConfigNetworkError] = useState(false);

    // 排队状态（防止高峰期用户无感知地长时间等待）
    const [queueBusy, setQueueBusy] = useState(false);
    const [queueWaitSeconds, setQueueWaitSeconds] = useState(0);
    const [queueDismissed, setQueueDismissed] = useState(false);

    const checkAiConfig = useCallback(() => {
        setAiConfigured(null);
        setConfigNetworkError(false);
        const controller = new AbortController();
        // 10s 超时兜底，避免请求挂起时性别选择页永远停在"正在检查服务状态"
        const timer = setTimeout(() => controller.abort(), 10000);
        fetch("/api/advisor/check-config", { signal: controller.signal })
            .then((r) => r.json())
            .then((data) => {
                setAiConfigured(data.configured);
                setConfigMessage(data.message || "");
                // 读取排队状态
                if (data.isBusy) {
                    setQueueBusy(true);
                    setQueueWaitSeconds(data.estimatedWaitSeconds || 0);
                }
            })
            .catch(() => {
                setAiConfigured(false);
                setConfigNetworkError(true);
                setConfigMessage("网络连接异常，无法检查服务状态。");
            })
            .finally(() => clearTimeout(timer));
    }, []);

    useEffect(() => {
        checkAiConfig();
    }, [checkAiConfig]);

    // 测试次数预检（避免用户完成全流程后才被拒绝）
    const [limitExceeded, setLimitExceeded] = useState(false);
    const [limitMessage, setLimitMessage] = useState("");
    // 游客预检返回 requireLogin：展示登录引导而非次数已用完
    const [limitRequireLogin, setLimitRequireLogin] = useState(false);
    // 限额口径：lifetime（终身次数耗尽）/ day（今日次数耗尽），用于提示卡标题
    const [limitQuotaPeriod, setLimitQuotaPeriod] = useState<string | null>(null);
    // 子站账号被管理员禁用：提示功能受限，不展示登录按钮
    const [limitAccountDisabled, setLimitAccountDisabled] = useState(false);
    const { openAuthModal } = useAuthModal();

    // 预检测试次数：在用户开始问卷前确认是否还有剩余次数（后端按登录态判额，无需指纹参数）
    useEffect(() => {
        const checkLimit = async () => {
            try {
                const res = await fetch(`/api/advisor/test-limit`);
                if (res.ok) {
                    const data = await res.json();
                    if (!data.canTest) {
                        setLimitExceeded(true);
                        setLimitAccountDisabled(!!data.accountDisabled);
                        setLimitRequireLogin(!!data.requireLogin && !data.accountDisabled);
                        setLimitQuotaPeriod(data.quotaPeriod || null);
                        setLimitMessage(data.error || "今日测试次数已用完，请明天再试。");
                    }
                }
            } catch {
                // 预检失败不阻塞主流程，analyze 阶段会再次检查
            }
        };
        checkLimit();
    }, []);

    // 问题列表：直接使用打包进 bundle 的静态配置。
    // 原实现请求 /api/advisor/questions 再用 zod 校验（该接口返回的就是同一份 DEFAULT_QUESTIONS），
    // 白付一次 RTT + ~62KB gzip 的 zod；如未来改为数据库驱动，应改为 RSC 下发或轻量校验。
    const allQuestions: Question[] = DEFAULT_QUESTIONS;
    const isLoadingQuestions = false;

    // 入口守卫：必须完成当前版本隐私授权后才能进入问卷
    // 登录用户不能只凭本地旧同意记录放行：服务端授权可能缺 scope 或法务内容已更新，
    // 若拖到分析阶段才由服务端拒绝会出现“分析中突然要求重新授权”。
    // null = 尚未检查（避免首帧闪出性别选择页；登录态未决时也保持 null，避免误拦登录用户）
    const [accessDenied, setAccessDenied] = useState<boolean | null>(null);
    const [accessDeniedReason, setAccessDeniedReason] = useState<"guest" | "consent" | "network">("guest");
    const [accessDeniedMessage, setAccessDeniedMessage] = useState(
        "请从首页同意隐私协议后开始测评。"
    );
    const [accessRetryKey, setAccessRetryKey] = useState(0);
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            if (!isUserInitialized) return;
            if (!user) {
                if (cancelled) return;
                setAccessDeniedReason("guest");
                setAccessDeniedMessage("请从首页同意隐私协议后开始测评。");
                setAccessDenied(!hasPrivacyConsent());
                return;
            }
            // 已登录：向服务端确认全部授权 scope 有效（必要时用本地同版本同意迁移）
            const consent = await ensureClientConsent();
            if (cancelled) return;
            if (consent === "granted") {
                setAccessDenied(false);
                return;
            }
            if (consent === "unavailable") {
                setAccessDeniedReason("network");
                setAccessDeniedMessage("授权状态校验失败，请检查网络后重试。");
            } else {
                setAccessDeniedReason("consent");
                setAccessDeniedMessage("请先阅读并同意隐私政策与服务条款后再开始测评。");
            }
            setAccessDenied(true);
        })();
        return () => {
            cancelled = true;
        };
    }, [user, isUserInitialized, accessRetryKey]);

    const getFilteredQuestions = (currentAnswers: Record<string, unknown>, currentGender: typeof gender) => {
        return allQuestions.filter(q => {
            if (currentGender === "male" && (q.fieldName === "pregnancy" || q.fieldName === "menstrualCycle")) return false;

            if (q.dependsOn) {
                const dependencyAnswer = currentAnswers[q.dependsOn.field];
                if (!dependencyAnswer) return false;

                const { value, operator } = q.dependsOn;

                if (operator === 'notEquals') {
                    return dependencyAnswer !== value;
                } else if (operator === 'contains') {
                    return Array.isArray(dependencyAnswer) && dependencyAnswer.includes(value as string);
                } else {
                    if (Array.isArray(value)) {
                        return typeof dependencyAnswer === 'string' && value.includes(dependencyAnswer);
                    }
                    return dependencyAnswer === value;
                }
            }
            return true;
        });
    };

    const questions = getFilteredQuestions(answers, gender);
    const currentQuestion = questions[currentStepIndex];

    // 4. 确保 stepIndex 有效（使用 requestAnimationFrame 避免同步 setState）
    useEffect(() => {
        if (questions.length > 0 && currentStepIndex >= questions.length) {
            const id = requestAnimationFrame(() => {
                setCurrentStepIndex(questions.length - 1);
            });
            return () => cancelAnimationFrame(id);
        }
    }, [questions.length, currentStepIndex]);

    // 每次切题时重置滚动位置到顶部（behavior: "instant" 避免被全局 scroll-behavior:smooth 变成动画滚动）
    useEffect(() => {
        if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
        }
    }, [currentStepIndex]);

    // 进入页面时强制重置所有滚动位置，并禁用浏览器自动滚动恢复
    // 避免浏览器历史 / iOS 把上一页滚动状态带到问卷页
    useEffect(() => {
        if ("scrollRestoration" in history) {
            history.scrollRestoration = "manual";
        }

        const html = document.documentElement;
        const originalScrollBehavior = html?.style?.scrollBehavior ?? "";

        const resetScroll = () => {
            // 临时禁用平滑滚动，确保重置立即生效
            if (html) html.style.scrollBehavior = "auto";

            if (scrollContainerRef.current) {
                scrollContainerRef.current.scrollTop = 0;
            }
            if (genderScrollRef.current) {
                genderScrollRef.current.scrollTop = 0;
            }
            if (typeof window !== "undefined") {
                window.scrollTo(0, 0);
                if (document.documentElement) {
                    document.documentElement.scrollTop = 0;
                }
                if (document.body) {
                    document.body.scrollTop = 0;
                }
            }

            // 恢复原始 scroll-behavior，让后续用户滚动保持平滑
            if (html) html.style.scrollBehavior = originalScrollBehavior;
        };

        resetScroll();
        const frame = requestAnimationFrame(() => {
            resetScroll();
            if (html) html.style.scrollBehavior = originalScrollBehavior;
        });

        return () => {
            cancelAnimationFrame(frame);
            if ("scrollRestoration" in history) {
                history.scrollRestoration = "auto";
            }
            // 确保恢复
            if (html) html.style.scrollBehavior = originalScrollBehavior;
        };
    }, []);

    // 进入性别选择页时重置内部滚动容器到顶部（修复移动端从首页弹窗进入后未置顶的问题）
    useEffect(() => {
        if (!genderConfirmed) {
            const html = document.documentElement;
            const originalScrollBehavior = html?.style?.scrollBehavior ?? "";

            const resetScroll = () => {
                if (html) html.style.scrollBehavior = "auto";

                // 重置内部滚动容器
                if (genderScrollRef.current) {
                    genderScrollRef.current.scrollTop = 0;
                }
                // 同时重置 window / document 滚动，防止 iOS 把上一页的滚动状态带过来
                if (typeof window !== "undefined") {
                    window.scrollTo(0, 0);
                    if (document.documentElement) {
                        document.documentElement.scrollTop = 0;
                    }
                    if (document.body) {
                        document.body.scrollTop = 0;
                    }
                }

                if (html) html.style.scrollBehavior = originalScrollBehavior;
            };

            resetScroll();
            const frame = requestAnimationFrame(() => {
                resetScroll();
                if (html) html.style.scrollBehavior = originalScrollBehavior;
            });
            return () => {
                cancelAnimationFrame(frame);
                if (html) html.style.scrollBehavior = originalScrollBehavior;
            };
        }
    }, [genderConfirmed, aiConfigured]);

    // 最新登录态：resumeSavedProgress 在挂载与登录态确定后各尝试一次，需读取最新值
    const userRef = useRef(user);
    useEffect(() => {
        userRef.current = user;
    }, [user]);

    // 恢复之前的状态（刷新或直接导航时，只要存在有效进度且已同意隐私协议或已登录就恢复）
    const resumeSavedProgress = useCallback(() => {
        // 幂等：登录态确定后会再次触发，已恢复过就不再覆盖
        if (resumedProgressRef.current) return;

        const hasConsent = safeStorage.get(STORAGE_KEYS.ADVISOR_PRIVACY_CONSENT);
        // 登录用户放宽：换设备/清缓存后本地无同意记录，也恢复进度
        if (!hasConsent && !userRef.current) return;

        const savedAnswers = safeStorage.get(STORAGE_KEYS.ADVISOR_ANSWERS);
        const savedGender = safeStorage.get(STORAGE_KEYS.ADVISOR_GENDER);
        const savedStep = safeStorage.get(STORAGE_KEYS.ADVISOR_STEP);

        if (!savedAnswers && !savedGender) return;
        resumedProgressRef.current = true;

        try {
            let initialAnswers: Record<string, unknown> = {};
            if (savedAnswers) {
                initialAnswers = JSON.parse(savedAnswers) as Record<string, unknown>;
            }

            if (savedGender === "female" || savedGender === "male") {
                setGender(savedGender);
                // 本地性别只会在用户显式确认过性别时写入（预选不落存储），
                // 因此存在即说明"之前用过"→ 显示历史记录文案
                setGenderSource("previous");
                // 与手动选择/资料预选路径一致：恢复性别也启动面部模型空闲预载
                scheduleFaceModelPreload();
                // Ensure gender is in answers so dependsOn logic works
                initialAnswers = { ...initialAnswers, gender: savedGender };
            }

            setAnswers(initialAnswers);

            if (savedStep) {
                const stepIndex = parseInt(savedStep, 10);
                if (!isNaN(stepIndex) && stepIndex >= 0) {
                    setRestoredStepIndex(stepIndex);
                }
            }

            // 重置质量检测计时器
            sessionStartTime.current = Date.now();
            startStepIndex.current = 0;
        } catch (e) {
            console.error("Failed to restore saved progress:", e);
        }
    }, []);

    useEffect(() => {
        resumeSavedProgress();
    }, [resumeSavedProgress]);

    // 登录态由 /api/auth/me 在挂载后才确定：无本地同意记录的登录用户首次调用时会被跳过，
    // 确定后再尝试恢复一次（resumeSavedProgress 幂等，不会覆盖已恢复/在答的状态）
    useEffect(() => {
        if (!isUserInitialized) return;
        resumeSavedProgress();
    }, [isUserInitialized, resumeSavedProgress]);

    // 在问题列表加载完成后再应用恢复的步骤，并自动限制在有效范围内
    useEffect(() => {
        if (restoredStepIndex === null || isLoadingQuestions) return;
        const validIndex = Math.max(0, Math.min(restoredStepIndex, questions.length - 1));
        setCurrentStepIndex(validIndex);
        startStepIndex.current = validIndex;
        sessionStartTime.current = Date.now();
        setRestoredStepIndex(null);
    }, [restoredStepIndex, isLoadingQuestions, questions.length]);

    // 自动保存答案和步骤（带防抖，避免快速连续选择时频繁写入 localStorage）
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const flushAnswers = useCallback(() => {
        if (Object.keys(answers).length > 0) {
            safeStorage.set(STORAGE_KEYS.ADVISOR_ANSWERS, JSON.stringify(answers));
        }
        // 只有确认过性别才开始记步骤：预选（资料/历史）未确认时离开不应留下"已开始"的痕迹
        if (gender && genderConfirmed) {
            safeStorage.set(STORAGE_KEYS.ADVISOR_STEP, String(currentStepIndex));
        }
    }, [answers, currentStepIndex, gender, genderConfirmed]);

    // 用 ref 持有最新 flushAnswers，避免卸载/页面隐藏 effect 因 answers 变化而频繁重注册
    const flushRef = useRef(flushAnswers);
    useEffect(() => {
        flushRef.current = flushAnswers;
    });

    // 同步最新 answers 到 ref，供自动切题定时器回调校验
    useEffect(() => {
        answersRef.current = answers;
    }, [answers]);

    useEffect(() => {
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
            flushAnswers();
        }, 300);
        return () => {
            if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        };
    }, [answers, currentStepIndex, gender, flushAnswers]);

    // 在页面关闭或隐藏前同步刷新防抖中的保存，避免最新答案丢失
    useEffect(() => {
        const handleBeforeUnload = () => flushRef.current();
        const handleVisibilityChange = () => {
            if (document.visibilityState === "hidden") flushRef.current();
        };
        window.addEventListener("beforeunload", handleBeforeUnload);
        document.addEventListener("visibilitychange", handleVisibilityChange);
        return () => {
            window.removeEventListener("beforeunload", handleBeforeUnload);
            document.removeEventListener("visibilitychange", handleVisibilityChange);
        };
    }, []);

    // 组件卸载时再次 flush（安全网），同时清理未触发的自动切题定时器
    useEffect(() => {
        return () => {
            flushRef.current();
            clearAutoAdvance();
            if (submitNavFallbackRef.current) {
                clearTimeout(submitNavFallbackRef.current);
                submitNavFallbackRef.current = null;
            }
        };
    }, []);

    // 预选性别（资料/历史记录）：只落内存状态与模型空闲预载——不写本地存储、不写 answers、
    // 不确认、不计问卷开始。用户未确认就离开时不能留下任何"已选过"的痕迹（否则下次会被
    // 当成"之前的测肤记录"，还会遮蔽官网资料来源）；落库统一由用户显式确认的
    // handleGenderSelect 完成
    const applyPresetGender = (preset: "female" | "male", source: "previous" | "profile") => {
        setGender(preset);
        setGenderSource(source);
        // 面部识别模型改为空闲时预加载：face-api/TF.js 的解析编译是主线程长任务，
        // 同步启动会卡住紧随其后的"上一题"/"退出"点击（交互优先于预加载）
        scheduleFaceModelPreload();
    };

    // 男性不展示孕期/生理周期题（getFilteredQuestions），选定男性时同步清除这两题的
    // 残留答案（如上次女性测肤留下的恢复进度），避免隐藏答案随提交发出
    const applyGenderToAnswers = (prev: Record<string, unknown>, g: "female" | "male") => {
        const nextAnswers: Record<string, unknown> = { ...prev, gender: g };
        if (g === "male") {
            delete nextAnswers.pregnancy;
            delete nextAnswers.menstrualCycle;
        }
        return nextAnswers;
    };

    const handleGenderSelect = (selectedGender: "female" | "male") => {
        setGender(selectedGender);
        setAnswers(prev => applyGenderToAnswers(prev, selectedGender));
        safeStorage.set(STORAGE_KEYS.ADVISOR_GENDER, selectedGender);
        setGenderSource(null);
        setGenderConfirmed(true);
        // 面部识别模型改为空闲时预加载：face-api/TF.js 的解析编译是主线程长任务，
        // 同步启动会卡住紧随其后的"上一题"/"退出"点击（交互优先于预加载）
        scheduleFaceModelPreload();
        // 新测试开始时轮换埋点会话（分析与埋点共用 UUID）。同一标签页内沿用上一次测试的
        // UUID 会让结果页恢复、face-analyze、analyze 命中上一份已完成报告。
        // 仅当本标签页的埋点会话确实已产出过报告时轮换：首次测试保留 session_start
        // 写入的渠道归因（UTM/referrer）；分析续跑/免费重试保持同一会话。
        if (!analyticsRotatedRef.current) {
            analyticsRotatedRef.current = true;
            let shouldRotate = false;
            try {
                const hasAnalyzingMarker = !!sessionStorage.getItem(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_ID);
                const isFreeRetry = safeStorage.get(STORAGE_KEYS.ADVISOR_FREE_RETRY) === "true";
                const lastCompletedSessionId = sessionStorage.getItem(STORAGE_KEYS.ADVISOR_LAST_COMPLETED_SESSION);
                const analyticsSessionId = getOrCreateAnalyticsSessionId();
                shouldRotate = !hasAnalyzingMarker
                    && !isFreeRetry
                    && !!lastCompletedSessionId
                    && lastCompletedSessionId === analyticsSessionId;
            } catch { /* ignore */ }
            if (shouldRotate) rotateAnalyticsSessionId();
        }
        // 追踪问卷开始（从确认性别开始算）；恢复进度的用户不算新开始，避免重复上报
        if (!hasTrackedStart.current && !resumedProgressRef.current) {
            trackQuestionnaireStart();
            hasTrackedStart.current = true;
            // 记录开始时间
            sessionStartTime.current = Date.now();
        }
    };

    const handleGenderExit = () => {
        safeStorage.remove(STORAGE_KEYS.ADVISOR_ANSWERS);
        safeStorage.remove(STORAGE_KEYS.ADVISOR_STEP);
        safeStorage.remove(STORAGE_KEYS.ADVISOR_GENDER);
        navigate("exit", "/");
    };

    // 性别页标题与预选提示：标题保持设计稿固定文案，来源由卡片下方提示承载
    const genderTitle = "开始之前，请选择您的性别";
    const genderHint = genderSource === "previous"
        ? "上次选择"
        : genderSource === "profile"
            ? "账号资料"
            : undefined;

    // 官网资料性别作为问卷默认值：会话就绪【且入口守卫全部通过】后才预选。
    // 守卫（AI 配置检查 / 测肤次数预检 / 排队提示）全部渲染在 !genderConfirmed 分支里——
    // 若不待守卫通过就预选，次数用完或服务异常的用户会在性别页点击后才被拒，
    // 白走一遍（预检的设计初衷正是避免这个）。
    // 本地已有 ADVISOR_GENDER 时以本机选择为准（用户上次可能特意为家人测过）。
    useEffect(() => {
        if (profileGenderResolved || !isUserInitialized) return;
        if (gender !== null) { setProfileGenderResolved(true); return; }
        const profileGender = user?.gender;
        const hasLocalGender = !!safeStorage.get(STORAGE_KEYS.ADVISOR_GENDER);
        if ((profileGender !== "male" && profileGender !== "female") || hasLocalGender) {
            setProfileGenderResolved(true);
            return;
        }
        // 守卫未通过：return 且不设 resolved——提示界面照常渲染在 !genderConfirmed 分支；
        // 排队提示被用户点掉（queueDismissed）或服务恢复后本 effect 会重新评估
        if (aiConfigured !== true || limitExceeded || (queueBusy && !queueDismissed)) return;
        setProfileGenderResolved(true);
        applyPresetGender(profileGender, "profile");
    }, [profileGenderResolved, isUserInitialized, user?.gender, gender, aiConfigured, limitExceeded, queueBusy, queueDismissed]);

    // 调度自动切题：回调里通过 answersRef 校验该题答案未被改动（闭包捕获的是旧 state，必须读 ref），
    // 防止 500ms 内改选/回退后 pending 的定时器把用户推到错误位置
    const scheduleAutoAdvance = (fieldName: string, expected: unknown, newAnswers: Record<string, unknown>) => {
        clearAutoAdvance();
        autoAdvanceTimerRef.current = setTimeout(() => {
            autoAdvanceTimerRef.current = null;
            const latest = answersRef.current[fieldName];
            if (JSON.stringify(latest ?? null) !== JSON.stringify(expected ?? null)) return;
            handleNextWithAnswers(newAnswers);
        }, 280);
    };

    const handleSelect = (value: string, options?: { autoAdvance?: boolean }) => {
        if (!currentQuestion) return;

        // 先清除上一个未触发的自动切题，避免 300ms 内改选另一个选项导致跳两题
        clearAutoAdvance();

        const newAnswers = { ...answers };

        if (currentQuestion.type === "multiple") {
            let currentVal = (newAnswers[currentQuestion.fieldName] as string[]) || [];
            const exclusiveValues = ["unknown", "none"];

            if (exclusiveValues.includes(value)) {
                // 如果选择了互斥选项（如“不太清楚”或“无”），仅保留该选项
                newAnswers[currentQuestion.fieldName] = [value];

                // 互斥选项视作单选，选完后给个小延迟自动跳转
                scheduleAutoAdvance(currentQuestion.fieldName, [value], newAnswers);
            } else {
                // 如果选择了普通选项
                // 1. 先清除互斥选项
                currentVal = currentVal.filter(v => !exclusiveValues.includes(v));

                // 2. 正常的 toggle 逻辑（多选不限数量，可选任意多个普通选项）
                if (currentVal.includes(value)) {
                    newAnswers[currentQuestion.fieldName] = currentVal.filter((v: string) => v !== value);
                } else {
                    newAnswers[currentQuestion.fieldName] = [...currentVal, value];
                }
            }
        } else {
            newAnswers[currentQuestion.fieldName] = value;
            // 单选自动跳题；键盘方向键浏览（autoAdvance=false）不跳题
            if (options?.autoAdvance !== false) {
                scheduleAutoAdvance(currentQuestion.fieldName, value, newAnswers);
            }
        }

        setAnswers(newAnswers);
    };

    const handleBack = () => {
        // 清除未触发的自动切题，避免点"上一题"后又被 pending 的定时器推回去
        clearAutoAdvance();
        if (currentStepIndex > 0) {
            setDirection(-1);
            setCurrentStepIndex(prev => prev - 1);
            // 回退时重置质量检测基准，避免"填写过快"误判
            startStepIndex.current = currentStepIndex - 1;
            sessionStartTime.current = Date.now();
        } else {
            // 在第一题点返回：回到性别选择页（保留预选与来源文案，用户可确认或切换）
            setGenderConfirmed(false);
        }
    };

    // 真正执行提交的逻辑
    const processSubmission = (finalAnswers: Record<string, unknown>) => {
        // 双击 / 自动切题与手动继续竞态：只允许第一次提交生效
        if (submitLockRef.current) return;
        submitLockRef.current = true;
        clearAutoAdvance();
        setIsSubmitting(true);
        safeStorage.set(STORAGE_KEYS.ADVISOR_ANSWERS, JSON.stringify(finalAnswers));
        // 新问卷提交：清掉上一份结果/分析中标记，避免 /result 恢复旧报告劫持新会话。
        // 免费重试的旧 sessionId 单独保存在 ADVISOR_FREE_RETRY_SESSION_ID，不受影响。
        safeStorage.remove(STORAGE_KEYS.ADVISOR_RESULT);
        safeStorage.remove(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_LOCAL);
        try {
            sessionStorage.removeItem(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_ID);
            sessionStorage.removeItem(STORAGE_KEYS.ADVISOR_ANALYZING_STARTED_AT);
        } catch { /* ignore */ }

        // 性别不一致免费重试：复用已存的面部结果，跳过 face-scan/视觉 AI，直接进入 analyze。
        const isFreeRetry = safeStorage.get(STORAGE_KEYS.ADVISOR_FREE_RETRY) === "true";

        // 决定本次分析会话：免费重试 / 同问卷失败重试必须回到原会话（服务端幂等不重复扣次）；
        // 其它情况使用本轮轮换出的埋点会话，避免同一标签页的新测试命中上一份已完成报告。
        let analysisSessionId = getOrCreateAnalyticsSessionId();
        if (isFreeRetry) {
            analysisSessionId = safeStorage.get(STORAGE_KEYS.ADVISOR_FREE_RETRY_SESSION_ID) || analysisSessionId;
        } else {
            const failedRetry = readFailedAnalysisRetry();
            const fingerprint = fingerprintAnswers(JSON.stringify(finalAnswers));
            if (canReuseFailedAnalysis(failedRetry, fingerprint)) {
                analysisSessionId = failedRetry!.sessionId;
            } else if (failedRetry) {
                // 问卷已变化：不复用旧失败会话，按新测试处理
                clearFailedAnalysisRetry();
                analysisSessionId = crypto.randomUUID();
            }
        }
        if (analysisSessionId) {
            // 让分析流程与埋点复用同一 sessionId：face-analyze / analyze / 漏斗事件落到同一条会话
            setAnalyticsSessionId(analysisSessionId);
            try {
                sessionStorage.setItem(STORAGE_KEYS.ADVISOR_ANALYZING_SESSION_ID, analysisSessionId);
                sessionStorage.setItem(STORAGE_KEYS.ADVISOR_ANALYZING_STARTED_AT, String(Date.now()));
            } catch { /* ignore */ }
        }
        trackQuestionnaireComplete(finalAnswers);
        const target = isFreeRetry ? "/result?status=analyzing" : "/face-scan";
        navigate("submit", target);
        if (submitNavFallbackRef.current) clearTimeout(submitNavFallbackRef.current);
        const targetPath = target.split("?")[0];
        submitNavFallbackRef.current = setTimeout(() => {
          submitNavFallbackRef.current = null;
          if (typeof window === "undefined") return;
          if (window.location.pathname === targetPath) return;
          // SPA 跳转 3 秒仍未完成：整页导航兜底，避免全屏准备遮罩永久卡住
          window.location.assign(target);
        }, 3000);
    };

    // 辅助函数：处理带特定答案的完成逻辑
    const handleNextWithAnswers = (currentAnswers: Record<string, unknown>) => {
        // 手动继续时清除 pending 的自动切题；从定时器回调进入时 ref 已为 null
        clearAutoAdvance();
        const nextQs = getFilteredQuestions(currentAnswers, gender);
        if (currentStepIndex < nextQs.length - 1) {
            setDirection(1);
            setCurrentStepIndex(prev => prev + 1);
        } else {
            // 到达最后一题，触发完成逻辑
            // 1. 质量检测：计算耗时
            const now = Date.now();
            const timeSpent = now - sessionStartTime.current;
            const questionsAnsweredInSession = currentStepIndex - startStepIndex.current + 1;

            // 规则：如果在本次会话中回答了超过 3 题，且平均每题耗时少于 1.5 秒
            // 或者：如果回答了超过 5 题且总耗时少于 6 秒 (极速盲点)
            const avgTime = timeSpent / questionsAnsweredInSession;
            const isTooFast = (questionsAnsweredInSession >= 4 && avgTime < 1200) ||
                (questionsAnsweredInSession >= 6 && timeSpent < 5000);

            if (isTooFast) {
                setPendingAnswers(currentAnswers);
                setShowQualityWarning(true);
                return;
            }

            // 正常提交
            processSubmission(currentAnswers);
        }
    }

    const handleNext = () => { // 仅用于多选或最后一题手动点击
        // 手动继续前先取消未触发的自动切题，避免连续跳两题
        clearAutoAdvance();
        // 验证（genderConfirmed：性别页上 Enter 键也会走到这里，预选未确认时不允许跳题/提交）
        if (!gender || !genderConfirmed || !currentQuestion) return;

        const val = answers[currentQuestion.fieldName];
        if (!val || (Array.isArray(val) && val.length === 0)) {
            return;
        }

        handleNextWithAnswers(answers);
    };

    // 安全检查
    const isNextDisabled = () => {
        if (!currentQuestion) return true;
        const val = answers[currentQuestion.fieldName];
        if (!val || (Array.isArray(val) && val.length === 0)) {
            return true;
        }
        return false;
    };

    // 键盘支持 — 使用 ref 避免闭包捕获旧值及 ESLimmutability 警告
    const handleNextRef = useRef(handleNext);
    const isNextDisabledRef = useRef(isNextDisabled);
    // 弹窗打开时 Enter 不应触发底层"下一题"，避免弹窗按钮点击与跳题同时发生
    const modalOpenRef = useRef(false);
    useEffect(() => {
        handleNextRef.current = handleNext;
        isNextDisabledRef.current = isNextDisabled;
        modalOpenRef.current = showExitConfirm || showQualityWarning;
    });
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Enter") return;
            if (modalOpenRef.current || isNextDisabledRef.current()) return;
            // 只允许在页面空白处或单选 radio 上按 Enter 继续；
            // 其他按钮/链接/复选框保留各自的 Enter 行为，避免双触发。
            const target = e.target instanceof HTMLElement ? e.target : null;
            const role = target?.getAttribute("role");
            if (
                role !== "radio" &&
                target?.closest("button, a, input, textarea, select, [role=button], [role=checkbox]")
            ) {
                return;
            }
            handleNextRef.current();
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);


    // 入口守卫：未同意隐私协议且未登录时显示友好提示
    // 必须在性别页分支之前——新用户 gender 必为 null，放后面守卫永远不生效
    if (accessDenied === null) {
        // 守卫检查（localStorage + 登录态）尚未完成，统一展示问卷入口全屏加载页
        return <QuestionEntryLoadingScreen />;
    }

    if (accessDenied) {
        const isNetworkError = accessDeniedReason === "network";
        const stateIcon = isNetworkError ? (
            <WifiOff
                className="h-10 w-10 opacity-90 md:h-12 md:w-12"
                strokeWidth={1.2}
                aria-hidden="true"
            />
        ) : (
            <ShieldCheck
                className="h-10 w-10 opacity-90 md:h-12 md:w-12"
                strokeWidth={1.2}
                aria-hidden="true"
            />
        );
        return (
            <FlowChrome>
                <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-10">
                    <FlowStateContent
                        icon={stateIcon}
                        title={isNetworkError ? "网络连接异常" : "需要完成授权"}
                        message={accessDeniedMessage}
                        actions={
                            isNetworkError ? (
                                <>
                                    <FlowActionButton
                                        label="重新校验"
                                        onClick={() => {
                                            setAccessDenied(null);
                                            setAccessRetryKey((key) => key + 1);
                                        }}
                                        icon={
                                            <RefreshCw
                                                className={`${flowActionIconClass} group-hover:rotate-45`}
                                                strokeWidth={1.8}
                                            />
                                        }
                                    />
                                    <FlowActionButton
                                        label="返回首页授权"
                                        onClick={() => navigate("home", "/?start=1")}
                                        loading={isPendingKey("home")}
                                        disabled={isPending}
                                        icon={
                                            <ArrowRight
                                                className={`${flowActionIconClass} group-hover:translate-x-0.5`}
                                                strokeWidth={1.8}
                                            />
                                        }
                                    />
                                </>
                            ) : (
                                <FlowActionButton
                                    label="返回首页授权"
                                    onClick={() => navigate("home", "/?start=1")}
                                    loading={isPendingKey("home")}
                                    disabled={isPending}
                                    icon={
                                        <ArrowRight
                                            className={`${flowActionIconClass} group-hover:translate-x-0.5`}
                                            strokeWidth={1.8}
                                        />
                                    }
                                />
                            )
                        }
                    />
                </div>
            </FlowChrome>
        );
    }

    // 性别未确认时始终显示性别选择页：预选（资料/历史记录）只是高亮与分情况文案
    // 会话初始化期间（/api/auth/me 未返回）且无本地性别记录时先渲染加载态：
    // 避免先闪出"无预选"标题再切换为"个人账号信息"文案
    if (!gender && !isUserInitialized) {
        return <QuestionEntryLoadingScreen />;
    }

    // 服务配置 / 性别预选准备期间，同样复用「即将进入 AI 问卷」全屏加载页，
    // 避免首页过渡 → 授权检查 → 服务检查多次切换加载文案
    if (
        !genderConfirmed &&
        (aiConfigured === null ||
            (aiConfigured === true &&
                !limitExceeded &&
                !(queueBusy && !queueDismissed) &&
                !profileGenderResolved))
    ) {
        return <QuestionEntryLoadingScreen />;
    }

    if (!genderConfirmed) {
        return (
            <>
            <FlowChrome
                onExit={handleGenderExit}
                back={
                    aiConfigured === true
                        ? { label: "退出测试", onClick: handleGenderExit }
                        : undefined
                }
            >
                <div
                    ref={genderScrollRef}
                    className="w-full min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
                >
                    <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col items-center justify-center px-4 py-8 md:px-8 pc:pt-[68px]">
                        {aiConfigured === null ? (
                            <FlowLoadingContent label="正在检查服务状态..." />
                        ) : aiConfigured === false ? (
                            <FlowStateContent
                                icon={
                                    configNetworkError ? (
                                        <WifiOff
                                            className="h-10 w-10 opacity-90 md:h-12 md:w-12"
                                            strokeWidth={1.2}
                                            aria-hidden="true"
                                        />
                                    ) : (
                                        <ShieldCheck
                                            className="h-10 w-10 opacity-90 md:h-12 md:w-12"
                                            strokeWidth={1.2}
                                            aria-hidden="true"
                                        />
                                    )
                                }
                                title={configNetworkError ? "网络连接异常" : "敬请期待"}
                                message={
                                    configNetworkError
                                        ? "无法检查服务状态，请检查网络后重试。"
                                        : configMessage
                                }
                                actions={
                                    <>
                                        {configNetworkError && (
                                            <FlowActionButton
                                                label="重新检查"
                                                onClick={checkAiConfig}
                                                icon={
                                                    <RefreshCw
                                                        className={`${flowActionIconClass} group-hover:rotate-45`}
                                                        strokeWidth={1.8}
                                                    />
                                                }
                                            />
                                        )}
                                        <FlowActionButton
                                            label="返回首页"
                                            onClick={() => navigate("home", "/")}
                                            loading={isPendingKey("home")}
                                            disabled={isPending}
                                            icon={
                                                <ArrowRight
                                                    className={`${flowActionIconClass} group-hover:translate-x-0.5`}
                                                    strokeWidth={1.8}
                                                />
                                            }
                                        />
                                    </>
                                }
                            />
                        ) : limitExceeded ? (
                            <FlowStateContent
                                icon={
                                    <ShieldCheck
                                        className="h-10 w-10 opacity-90 md:h-12 md:w-12"
                                        strokeWidth={1.2}
                                        aria-hidden="true"
                                    />
                                }
                                title={
                                    limitAccountDisabled
                                        ? "测肤功能已被限制"
                                        : limitRequireLogin
                                          ? "测肤需登录后使用"
                                          : limitQuotaPeriod === "lifetime"
                                            ? "测肤次数已用完"
                                            : "今日次数已用完"
                                }
                                message={limitMessage}
                                actions={
                                    <>
                                        {limitRequireLogin && (
                                            <FlowActionButton
                                                label="登录 / 注册"
                                                onClick={() => openAuthModal("login")}
                                                icon={
                                                    <ArrowRight
                                                        className={`${flowActionIconClass} group-hover:translate-x-0.5`}
                                                        strokeWidth={1.8}
                                                    />
                                                }
                                            />
                                        )}
                                        <FlowActionButton
                                            label="返回首页"
                                            onClick={() => navigate("home", "/")}
                                            loading={isPendingKey("home")}
                                            disabled={isPending}
                                            icon={
                                                <ArrowRight
                                                    className={`${flowActionIconClass} group-hover:translate-x-0.5`}
                                                    strokeWidth={1.8}
                                                />
                                            }
                                        />
                                    </>
                                }
                            />
                        ) : queueBusy && !queueDismissed ? (
                            <FlowStateContent
                                icon={
                                    <Clock
                                        className="h-10 w-10 opacity-90 md:h-12 md:w-12"
                                        strokeWidth={1.2}
                                        aria-hidden="true"
                                    />
                                }
                                title="当前访问人数较多"
                                message={`预计分析等待${
                                    queueWaitSeconds >= 60
                                        ? `约 ${Math.ceil(queueWaitSeconds / 60)} 分钟`
                                        : `约 ${queueWaitSeconds} 秒`
                                }，您仍可继续，但结果可能需要稍等。`}
                                actions={
                                    <>
                                        <FlowActionButton
                                            label="继续测试"
                                            onClick={() => setQueueDismissed(true)}
                                            icon={
                                                <ArrowRight
                                                    className={`${flowActionIconClass} group-hover:translate-x-0.5`}
                                                    strokeWidth={1.8}
                                                />
                                            }
                                        />
                                        <FlowActionButton
                                            label="稍后再来"
                                            onClick={() => navigate("home", "/")}
                                            loading={isPendingKey("home")}
                                            disabled={isPending}
                                            icon={
                                                <ArrowRight
                                                    className={`${flowActionIconClass} group-hover:translate-x-0.5`}
                                                    strokeWidth={1.8}
                                                />
                                            }
                                        />
                                    </>
                                }
                            />
                        ) : !profileGenderResolved ? (
                            <FlowLoadingContent label="正在检查服务状态..." />
                        ) : (
                            <GenderSelection
                                onSelect={handleGenderSelect}
                                selectedGender={gender}
                                title={genderTitle}
                                selectedHint={genderHint}
                            />
                        )}
                    </div>
                </div>
            </FlowChrome>
            {isPendingKey("exit") && <RoutePendingOverlay label="正在返回首页..." />}
            </>
        );
    }

    if (!currentQuestion) {
        return (
            <FlowChrome>
                <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-10">
                    <FlowStateContent
                        icon={
                            <CircleAlert
                                className="h-10 w-10 opacity-90 md:h-12 md:w-12"
                                strokeWidth={1.2}
                                aria-hidden="true"
                            />
                        }
                        title="题目加载异常"
                        message="请刷新页面或返回首页重试。"
                        actions={
                            <FlowActionButton
                                label="返回首页"
                                onClick={() => navigate("home", "/")}
                                loading={isPendingKey("home")}
                                disabled={isPending}
                                icon={
                                    <ArrowRight
                                        className={`${flowActionIconClass} group-hover:translate-x-0.5`}
                                        strokeWidth={1.8}
                                    />
                                }
                            />
                        }
                    />
                </div>
            </FlowChrome>
        );
    }

    return (
        <>
            <FlowChrome
                onExit={() => setShowExitConfirm(true)}
                back={{ label: "上一题", onClick: handleBack }}
                progress={{ current: currentStepIndex + 1, total: questions.length }}
                exitDisabled={isSubmitting}
            >
                <div
                    ref={scrollContainerRef}
                    className="relative z-10 mx-auto w-full max-w-3xl min-h-0 flex-1 overflow-y-auto overscroll-y-contain scrollbar-hide px-4 py-6 pc:max-w-[1060px] pc:px-6"
                >
                    <p className="sr-only" aria-live="polite">
                        第 {currentStepIndex + 1} 题，共 {questions.length} 题：{currentQuestion.question}
                    </p>
                    <div className="flex min-h-full flex-col justify-start md:justify-center">
                        <AnimatePresence mode="wait" custom={direction} onExitComplete={focusCurrentQuestion}>
                            <m.div
                                key={currentStepIndex}
                                custom={direction}
                                variants={stepVariants}
                                initial="enter"
                                animate="center"
                                exit="exit"
                                className="w-full"
                            >
                                <QuestionStep
                                    question={currentQuestion}
                                    selectedValue={(answers[currentQuestion.fieldName] as string | string[] | null) || null}
                                    onSelect={handleSelect}
                                    onNext={handleNext}
                                    currentStep={currentStepIndex + 1}
                                    totalSteps={questions.length}
                                />
                            </m.div>
                        </AnimatePresence>
                    </div>
                </div>
            </FlowChrome>

            {(isPendingKey("exit") || isPendingKey("exit-modal")) && (
                <RoutePendingOverlay label="正在返回首页..." />
            )}

            {/* 提交中加载遮罩 */}
            <AnimatePresence>
                {isSubmitting && (
                    <m.div
                        role="status"
                        aria-live="polite"
                        initial={reduceMotion ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { opacity: 0, pointerEvents: "none" }}
                        transition={{ duration: reduceMotion ? 0 : 0.2 }}
                        className="fixed inset-0 z-[var(--z-loading)] flex flex-col items-center justify-center gap-4 bg-background/95"
                    >
                        <Loader2 aria-hidden="true" className="h-8 w-8 animate-spin text-foreground" />
                        <p className="text-sm font-light tracking-wide text-muted-foreground">
                            正在准备面部扫描...
                        </p>
                    </m.div>
                )}
            </AnimatePresence>

            {/* Exit Modal */}
            <ResponsiveDialog
                open={showExitConfirm}
                onOpenChange={setShowExitConfirm}
                title={
                    <span className="inline-flex items-center gap-2.5 text-[18px] font-medium tracking-[0.02em]">
                        <LogOut
                            className="size-5 shrink-0 text-brand-bronze-dark"
                            strokeWidth={1.6}
                            aria-hidden="true"
                        />
                        退出测试？
                    </span>
                }
                size="sm"
                dismissible={!isSubmitting}
                headerClassName={FLOW_CONFIRM_SHEET_HEADER_CLASS}
                bodyClassName={FLOW_CONFIRM_SHEET_BODY_CLASS}
                footerClassName={FLOW_CONFIRM_SHEET_FOOTER_CLASS}
                footer={
                    <>
                        <DialogActionButton
                            variant="secondary"
                            onClick={() => navigate("exit-modal", "/")}
                            loading={isPendingKey("exit-modal")}
                            disabled={isPending}
                        >
                            退出并返回首页
                        </DialogActionButton>
                        <DialogActionButton onClick={() => setShowExitConfirm(false)}>
                            继续测试
                        </DialogActionButton>
                    </>
                }
            >
                <p className={FLOW_CONFIRM_SHEET_TEXT_CLASS}>
                    您的进度已自动保存，下次返回可直接从此处继续。
                </p>
            </ResponsiveDialog>

            {/* Quality Check Modal */}
            <ResponsiveDialog
                open={showQualityWarning}
                onOpenChange={setShowQualityWarning}
                title={
                    <span className="inline-flex items-center gap-2.5 text-[18px] font-medium tracking-[0.02em]">
                        <ClipboardCheck
                            className="size-5 shrink-0 text-brand-bronze-dark"
                            strokeWidth={1.6}
                            aria-hidden="true"
                        />
                        已完成，确认提交？
                    </span>
                }
                size="sm"
                dismissible={!isSubmitting}
                headerClassName={FLOW_CONFIRM_SHEET_HEADER_CLASS}
                bodyClassName={FLOW_CONFIRM_SHEET_BODY_CLASS}
                footerClassName={FLOW_CONFIRM_SHEET_FOOTER_CLASS}
                footer={
                    <>
                        <DialogActionButton
                            variant="secondary"
                            onClick={() => setShowQualityWarning(false)}
                        >
                            返回检查
                        </DialogActionButton>
                        <DialogActionButton
                            onClick={() => {
                                setShowQualityWarning(false);
                                sessionStartTime.current = Date.now();
                                startStepIndex.current = currentStepIndex;
                                if (pendingAnswers) processSubmission(pendingAnswers);
                            }}
                        >
                            确认无误，提交
                        </DialogActionButton>
                    </>
                }
            >
                <p className={FLOW_CONFIRM_SHEET_TEXT_CLASS}>
                    检测到您作答速度较快，建议返回核对关键题；确认无误后可直接提交。
                </p>
            </ResponsiveDialog>
        </>
    );
}
