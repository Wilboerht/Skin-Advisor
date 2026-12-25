"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FaceCapture, type FaceCaptureImages } from "@/components/advisor/FaceCapture";
import { m, AnimatePresence } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { AlertTriangle, Loader2, LogOut } from "lucide-react";
import { ResponsiveDialog } from "@/components/ui/ResponsiveDialog";
import { FlowChrome } from "@/components/advisor/FlowChrome";
import { useAdvisorAnalytics } from "@/hooks/useAdvisorAnalytics";
import { useToast } from "@/components/ui/Toast";
import { FaceScanIntro } from "@/components/advisor/FaceScanIntro";
import { ensureClientConsent } from "@/lib/consent-client";
import { useAuth } from "@/hooks/useAuth";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useNavPush } from "@/hooks/use-nav-push";
import { DialogActionButton } from "@/components/ui/DialogActionButton";
import { useFaceModels } from "@/hooks/use-face-models";
import { scheduleFaceModelPreload } from "@/lib/face-models";
import { isSkinStateValue, type SkinStateValue } from "@/lib/skin-state";

export default function FaceScanPage() {
    const router = useRouter();
    // 本地开发环境自动启用 mock 模式，跳过 AI 调用
    const isDev = process.env.NODE_ENV !== "production";
    const resultUrl = isDev ? "/result?status=analyzing\u0026mock=true" : "/result?status=analyzing";
    // 预取首页、问卷页、结果页路由，避免扫脸完成后冷导航出现通用 loading
    const { push: navPush } = useNavPush(["/", "/questions?edit=true", resultUrl]);
    const toast = useToast();
    const reduceMotion = usePrefersReducedMotion();
    const { trackFaceScanStart, trackFaceScanComplete } = useAdvisorAnalytics();
    const { user, isInitialized } = useAuth();

    const hasTrackedStart = useRef(false);
    const [hasStarted, setHasStarted] = useState(false);
    const [entryReady, setEntryReady] = useState(false);
    const [isPreparing, setIsPreparing] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [showExitConfirm, setShowExitConfirm] = useState(false);
    const [storageError, setStorageError] = useState(false);
    // 退出确认框的目标：返回首页 or 返回问卷；避免顶部“返回”静默丢弃已拍照
    const [exitTarget, setExitTarget] = useState<"/" | "/questions?edit=true">("/");
    // 上次选择的肌肤状态：返回修改问卷后再次进入时保留，避免静默重置为素颜
    const [initialSkinState, setInitialSkinState] = useState<SkinStateValue | undefined>(undefined);
    // 上次分析失败的面部原因（由结果页写入），在引导页提示用户如何调整
    const [previousFaceError, setPreviousFaceError] = useState<string | null>(null);
    // 面部模型全局状态（唯一事实源）：face-models store 单飞加载，问卷页已触发、这里只订阅
    const { status: faceModelStatus, load: loadFaceModels } = useFaceModels();

    // 模态框打开时锁定 body 滚动，防止 iOS 上顶部栏跟随滑动
    useBodyScrollLock({ enabled: showExitConfirm || storageError });

    // 已开始拍摄后刷新/关闭页面会丢失照片，浏览器级确认。
    // 提交期间也要保留：动态导入/IndexedDB 写入完成前关闭页面同样会丢图。
    useEffect(() => {
        if (!hasStarted) return;
        const handler = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", handler);
        return () => window.removeEventListener("beforeunload", handler);
    }, [hasStarted]);
    useEffect(() => {
        if (!isInitialized) return;
        let cancelled = false;

        (async () => {
            // 扫脸接口强制登录：提前拦截，避免用户拍完才 401
            if (!isDev && !user) {
                toast.warning("请先登录后再进行测肤");
                router.replace("/?auth=login&redirect=/face-scan");
                return;
            }

            // 扫脸前先向服务端确认当前版本完整授权（不能只看本地旧记录）：
            // 否则会拍完脸、进入分析后才被服务端以 CONSENT_REQUIRED 打断
            if (user) {
                const consent = await ensureClientConsent();
                if (cancelled) return;
                if (consent === "required") {
                    toast.warning("请先完成隐私授权");
                    router.replace("/?start=1");
                    return;
                }
                if (consent === "unavailable") {
                    toast.warning("授权状态校验失败，请检查网络后重试");
                    router.replace("/");
                    return;
                }
            }

            // 校验是否有问卷数据 (增加对无痕模式及禁用Storage时的异常处理)
            let answers = null;
            try {
                answers = localStorage.getItem(STORAGE_KEYS.ADVISOR_ANSWERS);
            } catch (e) {
                console.warn("Storage API disabled or unavailable", e);
                // Storage 不可用时重定向回问卷页，由问卷页引导用户
                toast.warning("请先完成问卷");
                router.replace("/questions");
                return;
            }

            if (!answers) {
                toast.warning("请先完成问卷");
                router.replace("/questions");
                return;
            }
            try {
                const parsed = JSON.parse(answers);
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                    throw new Error("invalid answers shape");
                }
            } catch {
                toast.warning("问卷数据异常，请重新填写");
                router.replace("/questions");
                return;
            }

            try {
                const savedSkinState = localStorage.getItem(STORAGE_KEYS.ADVISOR_SKIN_STATE);
                if (isSkinStateValue(savedSkinState)) setInitialSkinState(savedSkinState);
                const savedFaceError = sessionStorage.getItem(STORAGE_KEYS.ADVISOR_FACE_ERROR);
                if (savedFaceError) {
                    setPreviousFaceError(savedFaceError);
                    sessionStorage.removeItem(STORAGE_KEYS.ADVISOR_FACE_ERROR);
                }
            } catch { /* Storage 不可用时保持默认头像 */ }

            if (!hasTrackedStart.current) {
                trackFaceScanStart();
                hasTrackedStart.current = true;
            }
            setEntryReady(true);
        })();

        return () => { cancelled = true; };
    }, [trackFaceScanStart, router, toast, isDev, isInitialized, user]);

    // 全屏准备遮罩最多 8 秒：之后进入相机，由 FaceCapture 展示模型慢加载提示与手动拍照入口
    useEffect(() => {
        if (!isPreparing) return;
        const timer = setTimeout(() => setIsPreparing(false), 8000);
        return () => clearTimeout(timer);
    }, [isPreparing]);

    // 模型就绪/失败后关闭准备遮罩（失败时 FaceCapture 会给出"手动拍照 + 重试"降级引导）
    useEffect(() => {
        if (faceModelStatus === "ready" || faceModelStatus === "failed") {
            setIsPreparing(false);
        }
    }, [faceModelStatus]);

    // 模型预加载：统一走 face-models store（问卷页选性别时已空闲调度，这里是刷新直达本页的兜底）；
    // 空闲调度启动，避免 face-api/TF.js 的解析编译长任务挤占顶部栏"返回/退出"的点击响应
    useEffect(() => {
        scheduleFaceModelPreload(3000, 1000);
    }, []);

    const handleCaptureComplete = async (images: FaceCaptureImages) => {
        if (isSubmitting) return;
        setIsSubmitting(true);

        try {
        // 1. 必须四个角度全部存在，不再接受单张正面照片 fallback
        const requiredAngles: (keyof FaceCaptureImages)[] = ["front", "left", "right", "chin"];
        const missing = requiredAngles.filter((k) => !images[k]);
        if (missing.length > 0) {
            toast.error("请完成全部角度的拍摄后再继续。");
            setIsSubmitting(false);
            throw new Error("INCOMPLETE_IMAGES");
        }

        const { advisorStorage } = await import("@/lib/advisor-storage");

        // 只持久化正面照：侧脸/下巴不参与分析与展示，减少本地照片残留
        const success = await advisorStorage.saveFaceImages({ front: images.front });

        if (!success) {
            console.warn("Storage full, attempting cleanup...");
            toast.warning("正在优化存储空间...");

            // 只清理面部照片/旧结果，绝不能清问卷答案与隐私同意：
            // 否则用户刚完成问卷和拍摄，进入结果页会被入口守卫判定"未授权访问"。
            await advisorStorage.clearFaceImages();

            const retrySuccess = await advisorStorage.saveFaceImages({ front: images.front });
            if (!retrySuccess) {
                toast.error("存储空间不足，请清理浏览器缓存后重试");
                setIsSubmitting(false);
                setStorageError(true);
                // 抛给 FaceCapture：让它重置 isAllCaptured 并重新打开相机，
                // 否则用户会卡在“正在分析”且相机已停止的死路。
                throw new Error("STORAGE_FULL");
            }
        }

        trackFaceScanComplete();
        // 保持 isSubmitting=true 直到导航完成，避免提交期间重复触发；
        // 用 replace 替换扫脸页历史，返回键回到问卷而不是重新进入拍摄。
        router.replace(resultUrl);
        } catch (err) {
            // 捕获动态导入失败（ChunkLoadError）等未预期异常，避免 UI 卡在转圈
            console.error("[FaceScan] handleCaptureComplete failed:", err);
            const isStorageFull = err instanceof Error && err.message === "STORAGE_FULL";
            const isIncomplete = err instanceof Error && err.message === "INCOMPLETE_IMAGES";
            if (!isStorageFull && !isIncomplete) {
                const isChunkError = (err as Error)?.name === 'ChunkLoadError' || (err as Error)?.message?.includes('Failed to load chunk');
                toast.error(isChunkError ? "加载未成功，请刷新后重试。" : "处理未成功，请重试。");
            }
            setIsSubmitting(false);
            throw err; // 通知 FaceCapture 保留照片并显示重试层
        }
    };

    if (!entryReady) {
        return (
            <FlowChrome>
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                    <Loader2 className="h-6 w-6 animate-spin text-brand-bronze-dark/70" strokeWidth={1.8} aria-hidden="true" />
                    <p className="text-[13px] font-light tracking-[0.03em] text-brand-ink-soft">正在检查测肤状态...</p>
                </div>
            </FlowChrome>
        );
    }

    return (
        <>
            <FlowChrome
                back={{
                    label: "返回问卷",
                    onClick: () => {
                        if (isSubmitting) return;
                        if (hasStarted) {
                            setExitTarget("/questions?edit=true");
                            setShowExitConfirm(true);
                        } else {
                            navPush("/questions?edit=true");
                        }
                    },
                }}
                onExit={() => {
                    if (isSubmitting) return;
                    setExitTarget("/");
                    setShowExitConfirm(true);
                }}
                exitDisabled={isSubmitting}
                showFooter={true}
            >
                {!hasStarted ? (
                    <FaceScanIntro
                        initialSkinState={initialSkinState}
                        previousError={previousFaceError}
                        onConfirm={(skinState) => {
                            try {
                                localStorage.setItem(STORAGE_KEYS.ADVISOR_SKIN_STATE, skinState);
                            } catch {
                                /* ignore */
                            }
                            setHasStarted(true);
                            if (faceModelStatus !== "ready") {
                                setIsPreparing(true);
                                void loadFaceModels().catch((err) => {
                                    console.warn("[FaceScan] face model load failed", err);
                                    setIsPreparing(false);
                                });
                            }
                        }}
                    />
                ) : (
                    <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center px-6 pb-6 md:px-0 pc:justify-start pc:pt-[clamp(24px,9.9vh,92px)]">
                        <m.div
                            initial={reduceMotion ? false : { opacity: 0, scale: 0.9, y: 20 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            transition={{ duration: reduceMotion ? 0 : 0.45, ease: [0.22, 1, 0.36, 1] }}
                            className="relative z-10 flex aspect-[3/4] max-h-[65dvh] w-full max-w-[420px] flex-col overflow-hidden rounded-[2rem] bg-black shadow-[0_8px_32px_-8px_rgba(0,38,62,0.12),0_24px_60px_-20px_rgba(0,38,62,0.18)] ring-[3px] ring-brand-canvas-soft before:pointer-events-none before:absolute before:inset-0 before:rounded-[2rem] before:ring-1 before:ring-white/10 before:ring-inset md:max-h-[70dvh] md:max-w-[480px] pc:aspect-[51/55] pc:max-h-[min(560px,68dvh)] pc:max-w-[510px] pc:rounded-[32px] pc:before:rounded-[32px]"
                        >
                            <FaceCapture
                                onCapture={handleCaptureComplete}
                                onRequestExit={() => {
                                    if (isSubmitting) return;
                                    setExitTarget("/questions?edit=true");
                                    setShowExitConfirm(true);
                                }}
                            />
                        </m.div>
                    </div>
                )}
            </FlowChrome>

            {/* 全屏加载遮罩：模型加载中 */}
            <AnimatePresence>
                {isPreparing && (
                    <m.div
                        role="status"
                        aria-live="polite"
                        initial={reduceMotion ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { opacity: 0, pointerEvents: "none" }}
                        transition={{ duration: reduceMotion ? 0 : 0.25 }}
                        className="fixed inset-0 z-[var(--z-loading)] flex flex-col items-center justify-center bg-brand-canvas px-6"
                    >
                        <div className="flex w-full max-w-[300px] flex-col items-center text-center">
                            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/75 shadow-[0_1px_3px_rgba(23,62,85,0.08)]">
                                <Loader2
                                    aria-hidden="true"
                                    className="h-6 w-6 animate-spin text-brand-bronze-dark/80"
                                    strokeWidth={1.8}
                                />
                            </span>
                            <p className="mt-4 text-[17px] font-medium leading-snug tracking-[0.01em] text-brand-charcoal">
                                正在准备面部扫描
                            </p>
                            <p className="mt-1.5 text-[12.5px] font-light leading-relaxed text-brand-ink-soft">
                                首次加载模型可能需要 10–30 秒
                            </p>
                            <button
                                type="button"
                                onClick={() => setIsPreparing(false)}
                                className="mt-5 inline-flex h-9 items-center justify-center rounded-full border border-brand-border/70 bg-white/70 px-4 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-white active:scale-[0.98] cursor-pointer"
                            >
                                先进入相机
                            </button>
                        </div>
                    </m.div>
                )}
            </AnimatePresence>

            {/* Exit Confirmation Modal —— 复用 /questions 风格 */}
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
                bodyClassName="px-6 pb-6 pt-3.5"
                footerClassName="grid grid-cols-2 gap-2.5"
                footer={
                    <>
                        <DialogActionButton
                            variant="secondary"
                            onClick={async () => {
                                // 仅清除人脸照片缓存，保留问卷答案和进度供用户返回修改
                                const { advisorStorage } = await import("@/lib/advisor-storage");
                                await advisorStorage.clearFaceImages();
                                navPush(exitTarget);
                            }}
                        >
                            {exitTarget === "/questions?edit=true" ? "离开并返回问卷" : "退出并返回首页"}
                        </DialogActionButton>
                        <DialogActionButton onClick={() => setShowExitConfirm(false)}>
                            继续测试
                        </DialogActionButton>
                    </>
                }
            >
                <p className="text-sm font-light leading-[1.8] text-brand-ink-soft">
                    退出后将清除已拍摄的照片，下次进入需重新拍摄；问卷答案会保留。
                </p>
            </ResponsiveDialog>

            {/* Storage Error Modal —— 存储空间不足时的逃生出口 */}
            <ResponsiveDialog
                open={storageError}
                onOpenChange={(open) => {
                    if (!open) {
                        setStorageError(false);
                        setIsSubmitting(false);
                    }
                }}
                title={
                    <span className="inline-flex items-center gap-2.5 text-[18px] font-medium tracking-[0.02em]">
                        <AlertTriangle
                            className="size-5 shrink-0 text-brand-bronze-dark"
                            strokeWidth={1.6}
                            aria-hidden="true"
                        />
                        存储空间不足
                    </span>
                }
                size="sm"
                dismissible={!isSubmitting}
                bodyClassName="px-6 pb-6 pt-3.5"
                footerClassName="grid grid-cols-2 gap-2.5"
                footer={
                    <>
                        <DialogActionButton
                            variant="secondary"
                            onClick={async () => {
                                // 仅清理人脸照片缓存，保留问卷答案/隐私同意
                                const { advisorStorage } = await import("@/lib/advisor-storage");
                                await advisorStorage.clearFaceImages();
                                navPush("/");
                            }}
                        >
                            退出并返回首页
                        </DialogActionButton>
                        <DialogActionButton
                            onClick={() => {
                                setStorageError(false);
                                setIsSubmitting(false);
                            }}
                        >
                            重新尝试拍照
                        </DialogActionButton>
                    </>
                }
            >
                <p className="text-sm font-light leading-[1.8] text-brand-ink-soft">
                    浏览器存储空间已满，无法保存照片。请清理浏览器缓存后重新尝试。
                </p>
            </ResponsiveDialog>
        </>
    );
}

