"use client";

import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { AnimatePresence, LazyMotion, animate, domMax, m, useDragControls, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { UserAvatarImage } from "@/components/website/UserAvatarImage";
import { ChevronLeft, Crown, Gift, LogOut, NotebookPen, User, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/components/auth/AuthModalContext";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useModalBackClose } from "@/hooks/use-modal-back-close";
import { useIsMobile, useMediaQuery } from "@/hooks/useMediaQuery";
import { AccountBackProvider } from "@/components/website/AccountBackContext";
import { LoginGuide } from "@/components/website/LoginGuide";
import { ACCOUNT_SHELL } from "@/components/website/account-styles";
import {
  MODAL_CLOSE_ICON_CLASS,
  MODAL_CLOSE_INSIDE_CLASS,
  MODAL_CLOSE_OUTSIDE_CLASS,
} from "@/components/ui/modal-styles";
import { BottomSheetSurface } from "@/components/ui/BottomSheetSurface";
import { MOBILE_SHEET_DRAG_TRANSITION, MOBILE_SHEET_SPRING, releaseVelocity, type SwipeSample } from "@/lib/sheet-motion";
import { AccountRootView } from "@/components/website/AccountRootView";
import { PointsMallPanel } from "@/components/website/user-center/PointsMallPanel";
import { VipPanel } from "@/components/website/user-center/VipPanel";

// 护肤档案面板：合并进账户弹层后按需加载（首次切到档案 tab 才下载其整串子组件）
const DiaryPanel = dynamic(() => import("@/components/website/DiaryPanel").then((mod) => mod.DiaryPanel), { ssr: false });

/** 弹层内容错误边界：单个 tab 渲染异常只降级本区域，不波及整页（结果页/弹层外壳仍可用） */
class AccountPanelErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error("[AccountModal] panel render error:", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full flex flex-col items-center py-10">
          <p className="text-[14px] text-muted-foreground mb-4">内容出错了，请重试</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="inline-flex items-center h-9 px-5 rounded-full text-[12px] tracking-[0.05em] text-foreground border border-border hover:bg-brand-charcoal/[0.04] transition-colors cursor-pointer"
          >
            重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export type AccountTab = "profile" | "diary" | "vip" | "mall";

/** 读取拖拽元素当前实际的 translateY（含边界阻尼），避免遮罩按指针位移过快淡出 */
function readTranslateY(element: HTMLElement | EventTarget | null) {
  if (!(element instanceof HTMLElement) || typeof DOMMatrixReadOnly === "undefined") return 0;
  const transform = getComputedStyle(element).transform;
  return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
}

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** 打开瞬间定位的 tab（默认个人信息）；仅在打开时生效，中途变化不触发复位 */
  initialTab?: AccountTab;
  /** tab 切换上报（外部入口如底部 Dock 的高亮状态用） */
  onTabChange?: (tab: AccountTab) => void;
  /** 用户点击“登录/注册”时触发；用于区分主动关闭与即将整页登录 */
  onLoginIntent?: () => void;
}

/** 侧边栏 / 底部 Tab 的一级菜单（不含安全中心） */
const MENU_ITEMS: { key: AccountTab; label: string; icon: typeof Crown }[] = [
  { key: "vip", label: "会员中心", icon: Crown },
  { key: "diary", label: "护肤档案", icon: NotebookPen },
  { key: "mall", label: "积分商城", icon: Gift },
  { key: "profile", label: "个人中心", icon: User },
];

/** 侧边栏等级徽标样式（四档，与主站用户中心一致） */
const LEVEL_PILL_STYLES: Record<string, string> = {
  REGULAR: "border-border bg-muted text-muted-foreground",
  SILVER: "border-border bg-card text-brand-ink-soft",
  GOLD: "border-brand-warning/30 bg-brand-warning/10 text-brand-bronze-dark",
  DIAMOND: "border-brand-azure/30 bg-brand-azure/10 text-brand-charcoal-light",
  ADVANCED: "border-brand-warning/30 bg-brand-warning/10 text-brand-bronze-dark",
};

/** 侧边栏等级文案（钻石档统一为「钻石卡会员」，与主站口径一致） */
const LEVEL_LABELS: Record<string, string> = {
  REGULAR: "普通会员",
  SILVER: "银卡会员",
  GOLD: "金卡会员",
  DIAMOND: "钻石卡会员",
  ADVANCED: "金卡会员",
};

/**
 * AccountModal — 用户面板弹层（样式对齐主站用户中心）：
 * 登录后为「左侧边栏 + 右侧内容区」：
 * - 侧边栏：头像/昵称/等级徽标 + 菜单（个人信息/护肤档案/会员中心/积分商城）+ 退出登录
 * - 移动端：顶部 Header + 底部 Tab 栏（4 项，无侧边栏）
 * 内容面板：个人信息 = AccountRootView；护肤档案 = DiaryPanel（2026-09 由独立弹层合并，dynamic 按需加载）；
 * 会员中心 = VipPanel（主站同款）；积分商城 = PointsMallPanel（原生，BFF 代理官网 OAuth 资源端点）。
 * 未登录：登录引导视图，点击按钮走 SSO 统一登录（原护肤档案弹层的未登录态也由这里承接）。
 */
export function AccountModal({ isOpen, onClose, initialTab, onTabChange, onLoginIntent }: AccountModalProps) {
  const { user, logout } = useAuth();
  const { openAuthModal } = useAuthModal();
  const isMobile = useIsMobile();
  // 未登录态弹层在 <640 为底部 Sheet，640–767 已是居中卡片；登录态 <768 都是底部 Sheet
  const isCompactMobile = useMediaQuery("(max-width: 639.98px)");
  const isBottomSheet = isMobile && (Boolean(user) || isCompactMobile);
  const reduceMotion = useReducedMotion();
  // 移动端 sheet 下滑关闭：手势只在头部触发（内容滚动不受影响）
  const dragControls = useDragControls();
  // 拖拽进度 → 遮罩淡出（与原生抽屉一致），松手按采样速度决定关闭或回弹
  const dragOffset = useMotionValue(0);
  const scrimOpacity = useTransform(dragOffset, [0, 160], [1, 0]);
  const dragSamplesRef = useRef<SwipeSample[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);

  // 一级菜单状态：首次进入后保持挂载（仅隐藏），iframe/会员数据不重载
  const [activeTab, setActiveTab] = useState<AccountTab>(initialTab ?? "profile");
  const [visitedTabs, setVisitedTabs] = useState<AccountTab[]>(initialTab ? [initialTab] : ["profile"]);
  // 「全部测肤记录」子视图（受控）：DiaryPanel 内部视图状态上抛，
  // 移动端头部据此切换标题（测肤记录）并显示返回按钮；主视图头部则显示入口
  const [diaryHistoryView, setDiaryHistoryView] = useState(false);
  const [diaryFeedbackView, setDiaryFeedbackView] = useState(false);
  // 个人信息子视图（受控）：整个个人信息面板淡出切换为地址/手机号/密码独立页
  const [profileSubView, setProfileSubView] = useState<
    "main" | "nickname" | "gender" | "birthday" | "address" | "phone" | "password"
  >("main");
  // 会员中心子视图标题（等级权益对比 / 录入消费 / 录入历史）
  const [vipSubTitle, setVipSubTitle] = useState<string | null>(null);
  // 积分商城子视图标题（我的兑换记录 / 兑换详情 / 确认兑换）
  const [mallSubTitle, setMallSubTitle] = useState<string | null>(null);
  // 二级视图返回栈：面板在子视图时注册 handler，返回键/头部返回先回退子视图
  const accountBackRef = useRef<(() => boolean) | null>(null);
  const [hasSubView, setHasSubView] = useState(false);
  // 退出确认框状态：global = 勾选「同时退出所有 NIHPLOD 平台」
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [logoutGlobal, setLogoutGlobal] = useState(false);
  const registerAccountBack = useCallback((handler: (() => boolean) | null) => {
    accountBackRef.current = handler;
    setHasSubView(Boolean(handler));
  }, []);
  const handleAccountBack = useCallback(() => {
    if (accountBackRef.current?.()) return;
    onClose();
  }, [onClose]);

  useBodyScrollLock({ enabled: isOpen, iosSafe: true });

  // 移动端返回键/返回手势：优先回退子视图，再关闭弹层
  useModalBackClose(isOpen, handleAccountBack);

  // 打开瞬间的目标 tab：用 ref 捕获（打开时先更新 ref 再应用），避免 initialTab 变化引发中途复位
  const initialTabOnOpenRef = useRef(initialTab);
  useEffect(() => {
    initialTabOnOpenRef.current = initialTab;
  }, [initialTab]);
  useEffect(() => {
    if (isOpen) {
      const target = initialTabOnOpenRef.current ?? "profile";
      setActiveTab(target);
      setVisitedTabs([target]);
      setDiaryHistoryView(false);
      setDiaryFeedbackView(false);
      setProfileSubView("main");
      setVipSubTitle(null);
      setMallSubTitle(null);
      setHasSubView(false);
      setShowLogoutConfirm(false);
      setLogoutGlobal(false);
      dragOffset.set(0);
      dragSamplesRef.current = [];
    }
  }, [isOpen, dragOffset]);
  // 账号切换：回到个人信息（跳过首次挂载，避免覆盖 initialTab）
  const prevUserIdRef = useRef(user?.id);
  useEffect(() => {
    if (prevUserIdRef.current === user?.id) return;
    prevUserIdRef.current = user?.id;
    setActiveTab("profile");
    setVisitedTabs(["profile"]);
    setDiaryHistoryView(false);
    setDiaryFeedbackView(false);
    setProfileSubView("main");
    setVipSubTitle(null);
    setMallSubTitle(null);
    setHasSubView(false);
  }, [user?.id]);

  const activateTab = (tab: AccountTab) => {
    // 进入/切回「护肤档案」时回到主视图：避免头部停留在子视图，也作为点当前 tab 的复位手势
    if (tab === "diary") {
      setDiaryHistoryView(false);
      setDiaryFeedbackView(false);
    }
    if (tab === "profile") setProfileSubView("main");
    setActiveTab(tab);
    setVisitedTabs((prev) => (prev.includes(tab) ? prev : [...prev, tab]));
    onTabChange?.(tab);
  };

  const handleBottomTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    key: AccountTab,
  ) => {
    const currentIndex = MENU_ITEMS.findIndex((item) => item.key === key);
    if (currentIndex < 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % MENU_ITEMS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + MENU_ITEMS.length) % MENU_ITEMS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = MENU_ITEMS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextKey = MENU_ITEMS[nextIndex].key;
    activateTab(nextKey);
    window.requestAnimationFrame(() => {
      document.getElementById(`account-tab-${nextKey}`)?.focus();
    });
  };

  // 遮罩防误触：记录打开时刻，打开后 350ms 内忽略遮罩点击关闭——
  // 入口双击的第二下会穿透到遮罩上，若不设保护会"打开即被关闭"
  const openSinceRef = useRef(0);
  useEffect(() => {
    if (isOpen) openSinceRef.current = Date.now();
  }, [isOpen]);

  const handleBackdropClick = () => {
    if (Date.now() - openSinceRef.current < 350) return;
    onClose();
  };

  // Portal 到 body：fixed 定位在带 transform/backdrop-filter 的祖先（如结果页顶部栏的毛玻璃底）
  // 内会被重新相对该祖先定位，导致弹窗"挂"在顶部栏上而不是视口居中
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // 路由变化（如档案内点击报告/去测肤等跳转）时自动关闭弹层：
  // 弹层是页面组件状态，客户端导航不会卸载组件，不处理会盖在新页面上（原 DiaryModal 同款保护）
  const pathname = usePathname();
  const prevPathnameRef = useRef(pathname);
  useEffect(() => {
    if (pathname !== prevPathnameRef.current) {
      prevPathnameRef.current = pathname;
      if (isOpen) onClose();
    }
  }, [pathname, isOpen, onClose]);

  useModalBackClose(isOpen && mounted && showLogoutConfirm, () => setShowLogoutConfirm(false));
  const logoutConfirmRef = useFocusTrap<HTMLDivElement>(
    isOpen && mounted && showLogoutConfirm,
    () => setShowLogoutConfirm(false)
  );

  // Escape 分层：确认框打开时优先关确认框，否则关闭弹层。
  // 注意必须带上 mounted：首次打开时 Portal 内容尚未渲染（mounted=false → 提前 return null），
  // 若此时注册 focus trap 会因容器为空而失败，且 hook 以传入值为依赖不会自动补注册（首开 Esc 失效的历史 bug）
  const modalRef = useFocusTrap<HTMLDivElement>(
    isOpen && mounted,
    showLogoutConfirm ? () => setShowLogoutConfirm(false) : onClose
  );

  const handleLogout = () => {
    setLogoutGlobal(false);
    setShowLogoutConfirm(true);
  };

  // 会话过期的登录引导：先关账户弹层再开 AuthModal——AuthModal 层级（100002/100003）低于弹层层
  // （--z-modal = 100100），叠加会被遮挡；且两个 focus trap 同时激活会导致 Escape 双触发
  const requestLogin = () => {
    onClose();
    openAuthModal("login");
  };

  const handleLogoutConfirm = async () => {
    const global = logoutGlobal;
    setShowLogoutConfirm(false);
    onClose();
    // logout 内部已完成整页跳转，无需再处理路由
    await logout({ global });
  };

  if (!mounted) return null;

  const levelLabel = LEVEL_LABELS[user?.membershipLevel ?? ""] ?? "普通会员";
  const levelPillClass = LEVEL_PILL_STYLES[user?.membershipLevel ?? "REGULAR"] ?? LEVEL_PILL_STYLES.REGULAR;
  const displayName = user?.name?.trim() || (user?.phone ? `用户${user.phone.slice(-4)}` : "用户");

  const profileSubTitle =
    profileSubView === "address"
      ? "收货地址"
      : profileSubView === "phone"
        ? "绑定手机号"
        : profileSubView === "password"
          ? "密码"
          : profileSubView === "nickname"
            ? "昵称"
            : profileSubView === "gender"
              ? "性别"
              : profileSubView === "birthday"
                ? "生日"
                : null;
  const headerTitle =
    activeTab === "profile" && profileSubTitle
      ? profileSubTitle
      : activeTab === "diary" && diaryHistoryView
        ? "测肤记录"
        : activeTab === "diary" && diaryFeedbackView
          ? "产品使用反馈"
          : activeTab === "vip" && vipSubTitle
          ? vipSubTitle
          : activeTab === "mall" && mallSubTitle
            ? mallSubTitle
            : MENU_ITEMS.find((i) => i.key === activeTab)?.label || "个人信息";
  // 与标题同步计算返回按钮，避免 hasSubView 状态滞后一帧导致标题左右跳动
  const showHeaderBack =
    activeTab === "profile"
      ? profileSubView !== "main"
      : activeTab === "diary"
        ? diaryHistoryView || diaryFeedbackView
        : activeTab === "vip"
          ? vipSubTitle !== null
          : activeTab === "mall"
            ? mallSubTitle !== null
            : hasSubView;
  const headerTitleKey = `${activeTab}:${headerTitle}:${showHeaderBack ? "sub" : "root"}`;

  return createPortal(
    <AccountBackProvider register={registerAccountBack}>
    <LazyMotion features={domMax}>
      <AnimatePresence>
        {isOpen && (
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-modal-title"
            tabIndex={-1}
            className={`fixed inset-0 z-[var(--z-modal)] flex flex-col items-center justify-end p-0 ${
              user ? "md:justify-center md:p-4" : "sm:justify-center sm:gap-8 sm:p-4"
            }`}
          >
            {/* 背景遮罩：未登录 PC 走沉浸式弹层遮罩（与 ShowcaseDialog 一致）；移动端下滑时随拖拽进度淡出 */}
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={handleBackdropClick}
              className="absolute inset-0"
            >
              <m.div
                className={`absolute inset-0 ${
                  user
                    ? "bg-[#F4F1E7]/70 backdrop-blur-md md:bg-black/20"
                    : "bg-[#F4F1E7]/70 backdrop-blur-md sm:bg-[#1F2A33]/45 sm:backdrop-blur-[10px]"
                }`}
                style={{ opacity: scrimOpacity }}
              />
            </m.div>

            {/* 未登录（PC/平板）：卡外大标题 + 卡外右上角关闭，与首页其他沉浸式弹层统一 */}
            {!user && (
              <m.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeOut" }}
                className="relative z-10 hidden shrink-0 text-center text-white sm:block"
              >
                <h2 className="font-sans text-[clamp(28px,2.6vw,36px)] font-medium leading-[1.3] tracking-[0.04em]">
                  登录肌智派
                </h2>
              </m.div>
            )}
            {!user && (
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭"
                className={`hidden sm:flex ${MODAL_CLOSE_OUTSIDE_CLASS}`}
              >
                <X className={MODAL_CLOSE_ICON_CLASS} strokeWidth={1.5} />
              </button>
            )}

            {/* 弹窗主体：登录后为主站同款「侧边栏 + 内容」壳；未登录为登录引导卡片 */}
            <m.div
              ref={panelRef}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={
                reduceMotion
                  ? { opacity: 0, pointerEvents: "none" }
                  : isBottomSheet
                    ? { opacity: 0, y: "100%", pointerEvents: "none" }
                    : { opacity: 0, scale: 0.96, y: 10, pointerEvents: "none" }
              }
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : isMobile
                    ? MOBILE_SHEET_SPRING
                    : { duration: 0.25, ease: "easeOut" }
              }
              drag={isMobile ? "y" : false}
              dragListener={false}
              dragControls={dragControls}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.35 }}
              dragTransition={MOBILE_SHEET_DRAG_TRANSITION}
              onDragStart={() => {
                dragSamplesRef.current = [];
                dragOffset.set(0);
              }}
              onDrag={(_, info) => {
                const time = performance.now();
                dragOffset.set(Math.max(0, readTranslateY(panelRef.current)));
                const samples = dragSamplesRef.current;
                if (samples.at(-1)?.time === time) return;
                dragSamplesRef.current = [...samples, { time, y: info.offset.y }].filter(
                  (sample) => time - sample.time <= 100
                );
              }}
              onDragEnd={(_, info) => {
                if (!isMobile) return;
                const velocityY = releaseVelocity(dragSamplesRef.current, performance.now());
                dragSamplesRef.current = [];
                if (info.offset.y > 120 || velocityY > 700) {
                  onClose();
                  return;
                }
                if (reduceMotion) {
                  dragOffset.set(0);
                  return;
                }
                animate(dragOffset, 0, { ...MOBILE_SHEET_SPRING, velocity: velocityY });
              }}
              className={`relative z-10 w-full outline-none isolate ${
                user
                  ? "flex h-[calc(100vh-4rem)] items-stretch overflow-visible rounded-none shadow-none md:h-[min(736px,calc(100dvh-3rem))] md:max-w-[1208px] md:overflow-hidden md:rounded-[2.5rem] md:shadow-dialog"
                  : `${ACCOUNT_SHELL} flex flex-col overflow-hidden max-h-[85vh] max-sm:overflow-visible max-sm:rounded-none max-sm:bg-transparent max-sm:shadow-none sm:max-h-[calc(100dvh-140px)] sm:max-w-[520px] md:max-w-[560px]`
              }`}
              style={
                user && isMobile
                  ? {
                      height: "calc(100dvh - max(4rem, env(safe-area-inset-top) + 0.75rem))",
                      // 不支持 dvh 的浏览器回退到 100vh
                      minHeight: 0,
                    }
                  : undefined
              }
              onClick={(e) => e.stopPropagation()}
            >
              <BottomSheetSurface className={user ? "md:hidden" : "sm:hidden"} fill="var(--card)" />
              {!user && isCompactMobile && (
                <div
                  className="absolute inset-x-0 top-0 z-10 h-16 touch-none select-none sm:hidden"
                  onPointerDown={(e) => {
                    if (e.pointerType === "mouse" && e.button !== 0) return;
                    dragControls.start(e);
                  }}
                />
              )}
              {user ? (
                <>
                  {/* 底层基础色（设计稿 1.9 为纯色卡面）：移动端由 BottomSheetSurface 绘制连续圆角 */}
                  <div className="absolute inset-0 z-0 hidden bg-card md:block" />

                  {/* 内容区域容器：桌面 flex-row（侧边栏 + 内容），移动 flex-col（头 + 内容 + 底部 Tab） */}
                  <div className="relative z-30 flex h-full w-full flex-col items-stretch md:flex-row">
                    {/* 桌面侧边栏（移动端由底部 Tab 栏替代） */}
                    {!isMobile && (
                      <div className="flex w-full shrink-0 flex-col border-r border-border/60 md:w-64">
                        {/* 用户头像区域 */}
                        <div className="px-12 pb-4 pt-10">
                          <div className="flex flex-col items-start gap-4 text-left">
                            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-card/40">
                              {/* 未自定义头像或头像加载失败统一使用默认头像 */}
                              <UserAvatarImage src={user.avatar} alt="Avatar" className="h-full w-full object-cover" />
                            </div>
                            <div className="flex flex-col justify-center">
                              <p className="truncate text-[15px] font-medium text-foreground">
                                {displayName}
                              </p>
                              <button
                                type="button"
                                onClick={() => activateTab("vip")}
                                className={`mt-1.5 inline-flex w-fit cursor-pointer items-center rounded-full border px-2 py-0.5 text-[12px] font-light transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/30 ${levelPillClass}`}
                              >
                                {levelLabel}
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* 菜单列表 */}
                        <nav
                          aria-label="用户中心导航"
                          className="scrollbar-hide relative flex w-full flex-1 flex-col items-start justify-start space-y-1 overflow-y-auto px-12 py-2"
                        >
                          {MENU_ITEMS.map((item) => {
                            const Icon = item.icon;
                            const isActive = activeTab === item.key;
                            return (
                              <button
                                key={item.key}
                                id={`account-tab-${item.key}`}
                                type="button"
                                onClick={() => activateTab(item.key)}
                                aria-current={isActive ? "page" : undefined}
                                className={`group relative -mx-2 flex w-[calc(100%_+_1rem)] items-center justify-start gap-5 rounded-2xl px-2 py-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/30 ${
                                  isActive
                                    ? "font-medium text-foreground"
                                    : "font-light text-muted-foreground hover:bg-card/30 hover:text-foreground"
                                }`}
                              >
                                {isActive && (
                                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center">
                                    <m.div
                                      layoutId="activeSideMenu"
                                      className="h-[18px] w-[2px] rounded-full bg-foreground"
                                      transition={
                                        reduceMotion
                                          ? { duration: 0 }
                                          : { type: "spring", bounce: 0.2, duration: 0.6 }
                                      }
                                    />
                                  </div>
                                )}
                                <Icon
                                  className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                                    isActive
                                      ? "text-foreground"
                                      : "text-muted-foreground group-hover:text-foreground"
                                  }`}
                                  strokeWidth={1.5}
                                />
                                <span
                                  className={`text-[14px] transition-colors ${
                                    isActive
                                      ? "font-medium text-foreground"
                                      : "font-light text-muted-foreground group-hover:text-foreground"
                                  }`}
                                >
                                  {item.label}
                                </span>
                              </button>
                            );
                          })}
                        </nav>

                        <div className="mt-auto px-12 pt-8 pb-6">
                          <button
                            type="button"
                            onClick={handleLogout}
                            className="group -mx-2 flex w-[calc(100%_+_1rem)] items-center justify-start gap-5 rounded-2xl px-2 py-3.5 text-muted-foreground transition-colors hover:bg-card/40 hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/30"
                          >
                            <LogOut className="h-[18px] w-[18px] transition-colors" strokeWidth={1.5} />
                            <span className="text-[14px] font-medium tracking-wide">退出登录</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 右侧内容区（移动端：Header + 面板 + 底部 Tab） */}
                    <div className="relative flex h-full min-w-0 flex-1 flex-col">
                      {/* 移动端 Header：把手 + 标题 + 关闭；header 为下滑关闭手势触发区 */}
                      {isMobile && (
                        <div
                          onPointerDown={(e) => {
                            if (e.button !== undefined && e.button !== 0) return;
                            if ((e.target as HTMLElement | null)?.closest("button, a, input, textarea, select")) return;
                            dragControls.start(e);
                          }}
                          className="shrink-0 touch-none select-none border-b border-border/50 md:hidden"
                        >
                          <div className="flex h-14 items-center gap-2 px-6">
                            <AnimatePresence mode="wait" initial={false}>
                              <m.div
                                key={headerTitleKey}
                                className="flex min-w-0 flex-1 items-center gap-2"
                                initial={reduceMotion ? false : { opacity: 0 }}
                                animate={{
                                  opacity: 1,
                                  transition: reduceMotion
                                    ? { duration: 0 }
                                    : { duration: 0.16, ease: "easeOut" },
                                }}
                                exit={{
                                  opacity: 0,
                                  transition: reduceMotion
                                    ? { duration: 0 }
                                    : { duration: 0.08, ease: "easeIn" },
                                }}
                              >
                                {showHeaderBack && (
                                  <button
                                    type="button"
                                    onClick={() => accountBackRef.current?.()}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    aria-label="返回上一级"
                                    className="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-brand-ink-soft transition-colors hover:bg-brand-charcoal/[0.05] hover:text-brand-charcoal active:bg-brand-charcoal/[0.07] cursor-pointer"
                                  >
                                    <ChevronLeft className="h-5 w-5" strokeWidth={1.6} />
                                  </button>
                                )}
                                <h2 className="min-w-0 flex-1 truncate text-left text-[18px] font-medium leading-6 tracking-[0.02em] text-brand-charcoal">
                                  {headerTitle}
                                </h2>
                              </m.div>
                            </AnimatePresence>
                            <button
                              type="button"
                              onClick={onClose}
                              onPointerDown={(e) => e.stopPropagation()}
                              aria-label="关闭用户中心"
                              className="-mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-brand-ink-soft transition-colors hover:bg-brand-charcoal/[0.05] hover:text-brand-charcoal active:bg-brand-charcoal/[0.07] cursor-pointer"
                            >
                              <X className="h-5 w-5" strokeWidth={1.6} />
                            </button>
                          </div>
                        </div>
                      )}

                      <h2 id="account-modal-title" className="sr-only">
                        我的账户
                      </h2>

                      <div className="min-h-0 flex-1 overflow-hidden">
                        <AccountPanelErrorBoundary>
                          {visitedTabs.includes("profile") && (
                            <div
                              role="tabpanel"
                              id="account-tabpanel-profile"
                              aria-labelledby="account-tab-profile"
                              hidden={activeTab !== "profile"}
                              className="h-full"
                            >
                              {/* 面板自带标题与滚动区（与官网 ProfilePanel 同构） */}
                              <AccountRootView
                                user={user}
                                active={activeTab === "profile"}
                                subView={profileSubView}
                                onSubViewChange={setProfileSubView}
                                onRequestLogout={handleLogout}
                                onNavigateVip={() => activateTab("vip")}
                                onRequestLogin={requestLogin}
                              />
                            </div>
                          )}

                          {visitedTabs.includes("diary") && (
                            <div
                              role="tabpanel"
                              id="account-tabpanel-diary"
                              aria-labelledby="account-tab-diary"
                              hidden={activeTab !== "diary"}
                              className="h-full"
                            >
                              <DiaryPanel
                                active={activeTab === "diary"}
                                onRequestLogin={requestLogin}
                                historyView={diaryHistoryView}
                                onHistoryViewChange={setDiaryHistoryView}
                                feedbackView={diaryFeedbackView}
                                onFeedbackViewChange={setDiaryFeedbackView}
                              />
                            </div>
                          )}

                          {visitedTabs.includes("vip") && (
                            <div
                              role="tabpanel"
                              id="account-tabpanel-vip"
                              aria-labelledby="account-tab-vip"
                              hidden={activeTab !== "vip"}
                              className="h-full"
                            >
                              <VipPanel
                                active={activeTab === "vip"}
                                onTitleChange={setVipSubTitle}
                                onRequestLogin={requestLogin}
                                onNavigateMall={() => activateTab("mall")}
                              />
                            </div>
                          )}

                          {visitedTabs.includes("mall") && (
                            <div
                              role="tabpanel"
                              id="account-tabpanel-mall"
                              aria-labelledby="account-tab-mall"
                              hidden={activeTab !== "mall"}
                              className="h-full"
                            >
                              {/* 面板自带标题与滚动区（与官网 PointsMallPanel 同构） */}
                              <PointsMallPanel
                                active={activeTab === "mall"}
                                onTitleChange={setMallSubTitle}
                                onNavigateVip={() => activateTab("vip")}
                              />
                            </div>
                          )}
                        </AccountPanelErrorBoundary>
                      </div>

                      {/* 移动端底部 Tab 栏（safe-area 适配手势条） */}
                      {isMobile && (
                        <nav
                          aria-label="用户中心导航"
                          className="shrink-0 border-t border-border/40 bg-card/95 shadow-[0_-6px_20px_-18px_rgba(23,62,85,0.25)] backdrop-blur-xl md:hidden"
                          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
                        >
                          <div
                            role="tablist"
                            aria-label="用户中心功能切换"
                            className="grid h-[60px] grid-cols-4 gap-1 px-6"
                          >
                            {MENU_ITEMS.map(({ key, label, icon: Icon }) => {
                              const isActive = activeTab === key;
                              return (
                                <button
                                  key={key}
                                  id={`account-tab-${key}`}
                                  type="button"
                                  role="tab"
                                  aria-selected={isActive}
                                  aria-controls={`account-tabpanel-${key}`}
                                  tabIndex={isActive ? 0 : -1}
                                  onClick={() => activateTab(key)}
                                  onKeyDown={(event) => handleBottomTabKeyDown(event, key)}
                                  className={`group flex touch-manipulation select-none items-center justify-center rounded-[18px] transition-[color,transform] duration-200 active:scale-[0.96] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-charcoal/25 ${
                                    isActive
                                      ? "text-brand-charcoal"
                                      : "text-brand-ink-soft hover:text-brand-charcoal"
                                  }`}
                                >
                                  <span className="relative flex min-w-[64px] flex-col items-center justify-center gap-1.5 rounded-[18px] px-2 py-2">
                                    {isActive && (
                                      <m.span
                                        aria-hidden="true"
                                        layoutId="activeBottomTab"
                                        className="absolute inset-0 rounded-[18px] bg-brand-selected/90"
                                        transition={
                                          reduceMotion
                                            ? { duration: 0 }
                                            : { type: "spring", stiffness: 420, damping: 34 }
                                        }
                                      />
                                    )}
                                    <Icon
                                      aria-hidden="true"
                                      className="relative z-10 h-5 w-5 transition-transform duration-200 group-active:scale-95"
                                      strokeWidth={isActive ? 1.9 : 1.65}
                                    />
                                    <span
                                      className={`relative z-10 text-[11.5px] leading-none tracking-[0.01em] transition-colors ${
                                        isActive ? "font-medium" : "font-normal"
                                      }`}
                                    >
                                      {label}
                                    </span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </nav>
                      )}
                    </div>

                    {/* 桌面端关闭按钮 */}
                    {!isMobile && (
                      <button
                        type="button"
                        onClick={onClose}
                        aria-label="关闭用户中心"
                        className={`absolute right-10 top-10 z-50 max-md:hidden ${MODAL_CLOSE_INSIDE_CLASS}`}
                      >
                        <X className={MODAL_CLOSE_ICON_CLASS} strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="relative flex h-full w-full flex-col items-center overflow-y-auto px-6 pt-[calc(1.75rem+env(safe-area-inset-top,0px))] pb-[calc(2.25rem+env(safe-area-inset-bottom,0px))] sm:px-12 sm:pt-12 sm:pb-10">
                  <button
                    onClick={onClose}
                    aria-label="关闭"
                    className={`absolute right-4 top-[calc(1.35rem+env(safe-area-inset-top,0px))] z-20 max-sm:size-9 sm:hidden ${MODAL_CLOSE_INSIDE_CLASS}`}
                  >
                    <X className={MODAL_CLOSE_ICON_CLASS} strokeWidth={1.5} />
                  </button>
                  <h2 id="account-modal-title" className="sr-only">
                    我的账户
                  </h2>
                  <LoginGuide variant="panel" onLoginIntent={onLoginIntent} />
                </div>
              )}
            </m.div>

            {/* 退出登录确认框：默认仅退出本站，勾选后同时退出所有 NIHPLOD 平台（global） */}
            <AnimatePresence>
              {showLogoutConfirm && (
                <div
                  ref={logoutConfirmRef}
                  role="alertdialog"
                  aria-modal="true"
                  aria-labelledby="logout-confirm-title"
                  tabIndex={-1}
                  className="fixed inset-0 z-[var(--z-modal-nested)] flex items-center justify-center p-4"
                >
                  <m.div
                    initial={reduceMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, pointerEvents: "none" }}
                    transition={{ duration: reduceMotion ? 0 : 0.2 }}
                    onClick={() => setShowLogoutConfirm(false)}
                    className="absolute inset-0 bg-[#F4F1E7]/70 backdrop-blur-md sm:bg-black/20"
                  />
                  <m.div
                    initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0, pointerEvents: "none" } : { opacity: 0, scale: 0.96, y: 10, pointerEvents: "none" }}
                    transition={reduceMotion ? { duration: 0 } : { type: "spring", damping: 25, stiffness: 300 }}
                    className="relative z-10 w-full max-w-xs rounded-[28px] bg-card shadow-dialog sm:rounded-[40px] px-6 pt-[calc(1.5rem+env(safe-area-inset-top,0px))] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <h3 id="logout-confirm-title" className="text-[17px] font-medium text-foreground mb-2">
                      退出登录
                    </h3>
                    <p className="text-[14px] font-light leading-[1.8] text-muted-foreground mb-4">
                      默认仅退出本站；勾选后将同时退出主站及所有 NIHPLOD 平台。
                    </p>
                    <label className="flex items-center gap-2 mb-6 cursor-pointer select-none text-[14px] text-foreground/75 tracking-[0.03em]">
                      <input
                        type="checkbox"
                        checked={logoutGlobal}
                        onChange={(e) => setLogoutGlobal(e.target.checked)}
                        className="w-4 h-4 accent-primary"
                      />
                      同时退出所有 NIHPLOD 平台
                    </label>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setShowLogoutConfirm(false)}
                        className="flex-1 px-4 py-2.5 rounded-xl border border-border/80 bg-brand-charcoal/5 text-[14px] tracking-[0.05em] text-foreground/75 hover:bg-brand-charcoal/10 transition-colors cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={handleLogoutConfirm}
                        className="flex-1 px-4 py-2.5 rounded-xl bg-[var(--color-brand-danger)] text-white text-[14px] tracking-[0.05em] transition-opacity hover:opacity-90 cursor-pointer"
                      >
                        {logoutGlobal ? "退出所有平台" : "退出本站"}
                      </button>
                    </div>
                  </m.div>
                </div>
              )}
            </AnimatePresence>
          </div>
        )}
      </AnimatePresence>
    </LazyMotion>
    </AccountBackProvider>,
    document.body
  );
}
