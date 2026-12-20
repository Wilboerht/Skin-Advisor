"use client";

/**
 * 会员中心面板（样式复刻主站 nihplod.cn VipPanel）
 *
 * 数据来源（子站 BFF）：
 * - /api/account/membership：等级/累计消费/权益配置（与主站 getMembershipView 同源）
 * - /api/account/points/overview：积分余额（与积分商城同源，OAuth 按登录态取数）
 * - /api/advisor/test-limit：AI 测肤用量
 *
 * 主视图两栏排版（与主站一致）：
 * - 左栏：当前等级会员卡（四档背景图）+ 当前等级权益列表（超出卡片内滚动）
 * - 右栏：提升引导卡（升级进度/如何提升三步）+ AI 测肤用量卡
 * 「全部等级」入口进入四档对比页（当前/已解锁/未解锁）。
 * 消费补录（录入表单 / 录入历史）为站内实现，经子站 BFF 代理官网 OAuth 端点；
 * 面板首次进入后常驻挂载、以 hidden 切换可见性，草稿在视图间保留。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccountBackHandler } from "@/components/website/AccountBackContext";
import Image from "next/image";
import Link from "next/link";
import {
  Archive,
  Bot,
  Cake,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Coins,
  Crown,
  Gift,
  Infinity as InfinityIcon,
  Loader2,
  Lock,
  RefreshCw,
  ScanFace,
  TrendingUp,
} from "lucide-react";
import { AnimatePresence, m } from "framer-motion";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/hooks/useAuth";
import { POINTS_CHANGED_EVENT } from "@/lib/fetch-client";
import { SpentAdjustmentPanel, type SpentPanelView } from "@/components/website/user-center/SpentAdjustmentPanel";
import { PanelShell } from "@/components/website/user-center/PanelShell";

// 会员卡背景图（四档）：会员卡铺满作卡面底色，等级对比卡做虚化淡化处理
const CARD_BG_IMAGES: Partial<Record<string, string>> = {
  REGULAR: "/images/membership-card-regular.png",
  SILVER: "/images/membership-card-silver.jpg",
  GOLD: "/images/membership-card-gold.png",
  ADVANCED: "/images/membership-card-gold.png",
  DIAMOND: "/images/membership-card-diamond.png",
};

// 四档卡片配色（border/gradient/文字）
const TIER_CARD_STYLES: Record<string, { card: string; title: string; bar: string }> = {
  REGULAR: {
    card: "border-border/60 bg-card/40",
    title: "text-foreground",
    bar: "bg-muted-foreground",
  },
  SILVER: {
    card: "border-border/70 bg-gradient-to-br from-muted/80 to-muted/40",
    title: "text-brand-charcoal-light",
    bar: "bg-brand-ink-soft",
  },
  GOLD: {
    card: "border-brand-warning/30 bg-gradient-to-br from-brand-warning/20 to-muted/40",
    title: "text-brand-bronze-dark",
    bar: "bg-brand-warning",
  },
  ADVANCED: {
    card: "border-brand-warning/30 bg-gradient-to-br from-brand-warning/20 to-muted/40",
    title: "text-brand-bronze-dark",
    bar: "bg-brand-warning",
  },
  DIAMOND: {
    card: "border-brand-azure/30 bg-gradient-to-br from-brand-azure/10 to-muted/40",
    title: "text-brand-charcoal-light",
    bar: "bg-brand-azure",
  },
};

interface BenefitItem {
  title: string;
  desc: string;
}

// 权益条目图标（按标题适配；未匹配的条目回退 Check）
const BENEFIT_ICONS: Record<string, typeof Check> = {
  测肤体验: ScanFace,
  测肤加赠: ScanFace,
  不限次测肤: InfinityIcon,
  档案永久保留: Archive,
  专属AI护肤顾问: Bot,
  "专属 AI 护肤顾问": Bot,
  积分兑礼: Gift,
  消费积分: Coins,
  会员升级: TrendingUp,
  生日礼遇: Cake,
};

function benefitIcon(title: string): typeof Check {
  return BENEFIT_ICONS[title] ?? Check;
}

// 官方渠道说明文案（点击问号整版切换，避免与步骤列表文案漂移）
const CHANNEL_TIP_TEXT =
  "官方渠道指 NIHPLOD 在天猫国际、抖音商城、小红书、快手、微信小铺等平台开设的官方旗舰店，以及经品牌正式授权的其他线上经销商与线下实体门店。";

interface LevelInfo {
  level: string;
  name: string;
  minSpent: number;
  benefits: BenefitItem[];
}

interface NextLevelInfo {
  name: string;
  spentNeeded: number;
  progress: number;
}

interface SkinTestUsage {
  level: string | null;
  totalUsed: number;
  todayUsed: number;
  quota: {
    lifetimeLimit: number | null;
    dailyLimit: number | null;
    unlimited: boolean;
  };
  remaining: number | null;
}

interface VIPData {
  membershipLevel: string;
  memberId: string;
  totalSpent: number;
  currentLevel: LevelInfo;
  nextLevel: NextLevelInfo | null;
  allLevels: LevelInfo[];
}

interface PointsData {
  available: number;
}

// 内容整版视图：主视图 / 等级对比 / 消费补录表单 · 录入历史，互斥整版切换（淡入淡出）
type VipView = "main" | "levels" | "spent-form" | "spent-history";

function vipViewTitle(view: VipView): string | null {
  if (view === "levels") return "等级权益对比";
  if (view === "spent-form") return "录入消费";
  if (view === "spent-history") return "录入历史";
  return null;
}

interface VipPanelProps {
  /** 当前 tab 是否激活（子视图返回栈只在激活时注册） */
  active?: boolean;
  /** 子视图标题上抛：用于抽屉/面板顶部标题同步切换 */
  onTitleChange?: (title: string | null) => void;
  /** 会话过期（BFF 401）时的登录引导 */
  onRequestLogin: () => void;
  /** 点击会员卡积分 → 切换到积分商城 */
  onNavigateMall: () => void;
}

export function VipPanel({ active = true, onTitleChange, onRequestLogin, onNavigateMall }: VipPanelProps) {
  const [vipData, setVipData] = useState<VIPData | null>(null);
  const [pointsData, setPointsData] = useState<PointsData | null>(null);
  const [skinTestUsage, setSkinTestUsage] = useState<SkinTestUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<VipView>("main");
  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingScrollResetRef = useRef(false);
  const changeView = useCallback(
    (next: VipView) => {
      if (next !== view) {
        // 补录面板不走主视图的退出动画（直接 hidden），返回时立即复位滚动；
        // 主视图/等级对比切换则等退出动画完成再复位，避免退场时画面跳动
        if (view === "spent-form" || view === "spent-history") {
          scrollRef.current?.scrollTo?.({ top: 0 });
        } else {
          pendingScrollResetRef.current = true;
        }
      }
      setView(next);
      onTitleChange?.(vipViewTitle(next));
    },
    [view, onTitleChange],
  );
  const handleSubViewBack = useCallback(() => {
    if (view === "main") return false;
    changeView("main");
    return true;
  }, [view, changeView]);
  useAccountBackHandler(active && view !== "main" ? handleSubViewBack : null, active);
  const [refreshingUsage, setRefreshingUsage] = useState(false);
  const [showChannelTip, setShowChannelTip] = useState(false);
  const [showUpgradeSteps, setShowUpgradeSteps] = useState(false);
  // 消费补录面板：首次进入后常驻挂载（hidden 切换可见性），保留表单草稿与已传凭证
  const [spentMounted, setSpentMounted] = useState(false);
  // 主视图退出动画完成后才显示补录面板，保持「先出后进」、避免两版叠加
  const [spentRevealed, setSpentRevealed] = useState(false);
  // 权益卡内部滚动状态：溢出且未滚到底时显示底部渐隐遮罩
  const [benefitsScroll, setBenefitsScroll] = useState({ overflowing: false, atBottom: false });
  const benefitsScrollRef = useRef<HTMLDivElement>(null);
  const { error: showError } = useToast();
  const { user, refresh } = useAuth();

  const updateBenefitsScroll = useCallback(() => {
    const el = benefitsScrollRef.current;
    if (!el) return;
    const overflowing = el.scrollHeight - el.clientHeight > 1;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    setBenefitsScroll((prev) =>
      prev.overflowing === overflowing && prev.atBottom === atBottom
        ? prev
        : { overflowing, atBottom }
    );
  }, []);

  // 尺寸变化来源：右栏高度变化 / 视口缩放 / 字体加载（ResizeObserver），数据到达后重测
  useEffect(() => {
    updateBenefitsScroll();
    const measure = () => updateBenefitsScroll();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (benefitsScrollRef.current) observer?.observe(benefitsScrollRef.current);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [updateBenefitsScroll, vipData, loading]);

  const loadVIPData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/account/membership");
      const data = (await res.json().catch(() => null)) as
        | (VIPData & { error?: { code?: string } | string })
        | null;
      // membership 路由返回扁平 { error: "UNAUTHORIZED" | ... }，
      // 兼容旧嵌套结构，避免 INSUFFICIENT_SCOPE 分支变成死代码。
      const errorCode = typeof data?.error === "string"
        ? data.error.toUpperCase()
        : data?.error?.code?.toUpperCase();
      // 会话失效 / scope 缺失（旧 token 未含 membership）：统一走登录引导
      if (
        res.status === 401 ||
        (!res.ok && (errorCode === "UNAUTHORIZED" || errorCode === "INSUFFICIENT_SCOPE"))
      ) {
        showError("登录状态已更新，请重新登录");
        onRequestLogin();
        return;
      }
      if (!res.ok) throw new Error(`membership ${res.status}`);
      if (data?.membershipLevel) {
        setVipData(data);
        if (user && data.membershipLevel !== user.membershipLevel) {
          void refresh();
        }
      } else {
        showError("加载会员信息失败");
      }
    } catch {
      showError("加载会员信息失败");
    } finally {
      setLoading(false);
    }
  }, [showError, onRequestLogin, user, refresh]);

  // 积分余额：与积分商城同源（OAuth /api/oauth/points，按登录态取数）。
  // 不用 /api/account/points（HMAC 内部接口按手机号查）：手机号缺失/掩码时它会
  // 降级成 available:null，导致会员卡显示 "—" 而积分商城正常，数据口径不一致。
  const loadPointsData = useCallback(async () => {
    try {
      const res = await fetch("/api/account/points/overview");
      if (!res.ok) return;
      const data = (await res.json()) as {
        success?: boolean;
        data?: { available?: number | null } | null;
      } | null;
      if (data?.success && typeof data.data?.available === "number") {
        setPointsData({ available: data.data.available });
      }
    } catch {
      // 积分加载失败静默（不影响会员卡片主信息展示）
    }
  }, []);

  // AI 测肤用量（/api/advisor/test-limit 的 usage 映射为面板结构）
  const loadSkinTestUsage = useCallback(async () => {
    try {
      const res = await fetch("/api/advisor/test-limit");
      if (!res.ok) return;
      const data = (await res.json()) as {
        level?: string | null;
        usage?: {
          totalUsed?: number;
          todayUsed?: number;
          lifetimeLimit?: number | null;
          dailyLimit?: number | null;
          unlimited?: boolean;
        } | null;
      } | null;
      const usage = data?.usage;
      if (!usage) return;
      const totalUsed = usage.totalUsed ?? 0;
      setSkinTestUsage({
        level: typeof data?.level === "string" ? data.level : null,
        totalUsed,
        todayUsed: usage.todayUsed ?? 0,
        quota: {
          lifetimeLimit: usage.lifetimeLimit ?? null,
          dailyLimit: usage.dailyLimit ?? null,
          unlimited: Boolean(usage.unlimited),
        },
        remaining:
          usage.lifetimeLimit != null ? Math.max(0, usage.lifetimeLimit - totalUsed) : null,
      });
    } catch {
      // 用量加载失败静默：卡片显示「测肤用量暂不可用」
    }
  }, []);

  useEffect(() => {
    void loadVIPData();
    void loadPointsData();
    void loadSkinTestUsage();
  }, [loadVIPData, loadPointsData, loadSkinTestUsage]);

  // 打卡实际到账积分后（POINTS_CHANGED_EVENT）静默刷新余额，保持与主站账本一致
  useEffect(() => {
    const onPointsChanged = () => void loadPointsData();
    window.addEventListener(POINTS_CHANGED_EVENT, onPointsChanged);
    return () => window.removeEventListener(POINTS_CHANGED_EVENT, onPointsChanged);
  }, [loadPointsData]);

  // 补录申请提交/刷新后：重拉会员卡与积分（审核通过后的等级/消费/积分变化即时体现）
  const handleApplicationsLoaded = useCallback(() => {
    void loadVIPData();
    void loadPointsData();
  }, [loadVIPData, loadPointsData]);

  // 测肤用量不可用时的手动刷新
  const refreshSkinTestUsage = useCallback(async () => {
    setRefreshingUsage(true);
    try {
      await loadSkinTestUsage();
    } finally {
      setRefreshingUsage(false);
    }
  }, [loadSkinTestUsage]);

  // 问号切换官方渠道说明的防抖：交叉淡入淡出期间忽略重复点击，避免动画被打断闪烁
  const channelTipLockRef = useRef(false);
  const channelTipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (channelTipTimerRef.current) clearTimeout(channelTipTimerRef.current);
  }, []);
  const toggleChannelTip = useCallback(() => {
    if (channelTipLockRef.current) return;
    channelTipLockRef.current = true;
    setShowChannelTip((v) => !v);
    if (channelTipTimerRef.current) clearTimeout(channelTipTimerRef.current);
    channelTipTimerRef.current = setTimeout(() => {
      channelTipTimerRef.current = null;
      channelTipLockRef.current = false;
    }, 400);
  }, []);

  // 消费补录面板可见性；挂载后 view 映射为面板内部视图（default 即隐藏态）
  const spentActive = view === "spent-form" || view === "spent-history";
  const spentVisible = spentActive && spentRevealed;
  const spentView: SpentPanelView =
    view === "spent-form" ? "form" : view === "spent-history" ? "history" : "default";

  if (!vipData && loading) {
    return (
      <PanelShell title="会员中心" testId="panel-vip">
        <div
          role="status"
          aria-label="会员信息加载中"
          className="flex min-h-[calc(100dvh-15rem)] flex-col items-center justify-center gap-2.5 md:min-h-[440px]"
        >
          <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-brand-bronze-dark/70" strokeWidth={1.8} />
          <span className="text-[13px] font-light tracking-[0.04em] text-brand-ink-soft">
            会员信息加载中...
          </span>
        </div>
      </PanelShell>
    );
  }

  if (!vipData) {
    return (
      <PanelShell title="会员中心" testId="panel-vip">
        <div className="flex min-h-[calc(100dvh-15rem)] flex-col items-center justify-center gap-3 md:min-h-[440px]">
          <p className="text-[13px] font-light tracking-[0.03em] text-brand-ink-soft">
            会员信息加载失败，请稍后重试
          </p>
          <button
            type="button"
            onClick={() => void loadVIPData()}
            className="inline-flex h-9 items-center justify-center rounded-full bg-brand-surface-warm/70 px-5 text-[12px] font-normal text-brand-charcoal transition-colors hover:bg-brand-surface-warm active:scale-[0.98] cursor-pointer"
          >
            重新加载
          </button>
        </div>
      </PanelShell>
    );
  }

  const { currentLevel, nextLevel, totalSpent, allLevels, memberId } = vipData;
  const tierStyle = TIER_CARD_STYLES[currentLevel.level] ?? TIER_CARD_STYLES.REGULAR;
  const cardBgImage = CARD_BG_IMAGES[currentLevel.level];

  /** 进入补录视图：从主视图/等级对比进入时需等退出动画完成再显示（onExitComplete 揭示） */
  const enterSpentView = (target: "spent-form" | "spent-history") => {
    setSpentMounted(true);
    if (!spentActive) setSpentRevealed(false);
    changeView(target);
  };

  // 切换整版视图到消费补录表单/录入历史（与官网 VipPanel 一致）
  const focusSpentForm = () => enterSpentView("spent-form");

  const openSpentHistory = () => enterSpentView("spent-history");

  // 消费补录内部视图变化 → 整版视图映射
  const handleSpentViewChange = (v: SpentPanelView) => {
    if (v === "form") enterSpentView("spent-form");
    else if (v === "history") enterSpentView("spent-history");
    else changeView("main");
  };

  return (
    <PanelShell title={vipViewTitle(view) ?? "会员中心"} testId="panel-vip" scrollRef={scrollRef}>
        {/* 消费补录面板：首次进入后常驻挂载（hidden 切换可见性），
            避免返回主视图时卸载导致草稿与已传凭证丢失 */}
        {spentMounted && (
          <m.div
            key="spent"
            initial={{ opacity: 0 }}
            animate={{ opacity: spentVisible ? 1 : 0 }}
            transition={{ duration: 0.2 }}
            hidden={!spentVisible}
          >
            <SpentAdjustmentPanel
              view={spentView}
              onViewChange={handleSpentViewChange}
              onApplicationsLoaded={handleApplicationsLoaded}
              onRequestLogin={onRequestLogin}
            />
          </m.div>
        )}

        {/* 主视图 / 等级对比：退出动画完成后（onExitComplete）才揭示补录面板 */}
        <AnimatePresence
          mode="wait"
          initial={false}
          onExitComplete={() => {
            if (pendingScrollResetRef.current) {
              scrollRef.current?.scrollTo?.({ top: 0 });
              pendingScrollResetRef.current = false;
            }
            // 回调取自最新一次渲染，闭包内 spentActive 即当前视图状态
            if (spentActive) setSpentRevealed(true);
          }}
        >
          {view === "main" && (
            <m.div
              key="main"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {/* 两栏排版：左栏会员卡 + 会员权益，右栏提升引导卡（纵跨两行，含 AI 测肤）。
                  移动端按 会员卡 → 提升引导 → 会员权益 → AI 测肤 顺序堆叠（AI 卡 order-last）。 */}
              <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-6">
                {/* 当前等级会员卡（标准卡片比例 85.6:53.98 ≈ 1.586:1，背景图按卡面铺满） */}
                <div
                  className={`relative flex aspect-[1.586/1] w-full flex-col overflow-hidden rounded-xl border lg:col-start-1 lg:row-start-1 ${tierStyle.card}`}
                >
                  {cardBgImage && (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-0 bg-cover bg-center"
                      style={{ backgroundImage: `url(${cardBgImage})` }}
                    />
                  )}

                  {/* 上半区文字底色：薄白纱保证可读性（图色仍然透出） */}
                  <div className="relative bg-card/25 p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-xs tracking-wider text-muted-foreground">当前等级</p>
                        <h3 className="mt-1 text-xl font-medium text-foreground">
                          {currentLevel.name}
                        </h3>
                        <p className="mt-1 text-[12px] font-light tracking-wider text-muted-foreground">
                          NO.{memberId}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onNavigateMall}
                        className="text-right transition-opacity hover:opacity-70"
                      >
                        <p className="text-xs text-muted-foreground">我的积分</p>
                        <p className="mt-1 text-xl font-light text-foreground">
                          {pointsData ? pointsData.available.toLocaleString() : "—"}
                        </p>
                      </button>
                    </div>
                  </div>

                  {/* 品牌 logo 常驻右下角，直接压在卡面背景图上 */}
                  <div className="relative mt-auto flex justify-end p-5">
                    <Image
                      src="/NIHPLOD-logo.svg"
                      alt="NIHPLOD"
                      width={130}
                      height={36}
                      className="w-[72px] object-contain"
                    />
                  </div>
                </div>

                {/* 右栏：提升引导卡（进度 + 如何提升 + 录入入口）与 AI 测肤用量卡 */}
                <div className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-6">
                  <div className="rounded-[18px] bg-brand-surface-warm/55 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <div className="flex items-center gap-1">
                        <h4 className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-charcoal">
                          <TrendingUp className="h-[18px] w-[18px] text-brand-ink-soft/80" strokeWidth={1.6} />
                          升级进度
                        </h4>
                        <button
                          type="button"
                          onClick={() => setShowUpgradeSteps((value) => !value)}
                          aria-label={showUpgradeSteps ? "收起如何提升说明" : "查看如何提升说明"}
                          aria-expanded={showUpgradeSteps}
                          title="如何提升"
                          className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors cursor-pointer ${
                            showUpgradeSteps
                              ? "bg-white/70 text-brand-charcoal"
                              : "text-brand-ink-soft/70 hover:bg-white/60 hover:text-brand-charcoal"
                          }`}
                        >
                          <CircleHelp className="h-3.5 w-3.5" strokeWidth={1.7} />
                        </button>
                      </div>
                      {nextLevel && (
                        <p className="shrink-0 text-[11.5px] font-light text-brand-ink-soft">
                          距{nextLevel.name}还差{" "}
                          <span className="font-medium tabular-nums text-brand-charcoal">
                            ¥{nextLevel.spentNeeded.toLocaleString()}
                          </span>
                        </p>
                      )}
                    </div>

                    {nextLevel ? (
                      <div className="mt-3 flex items-center gap-2.5">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/65">
                          <div
                            className="h-full w-full origin-left rounded-full bg-brand-charcoal/75 transition-transform duration-500 motion-reduce:transition-none"
                            style={{ transform: `scaleX(${Math.max(0, Math.min(100, nextLevel.progress)) / 100})` }}
                          />
                        </div>
                        <span className="shrink-0 text-[11.5px] font-light tabular-nums text-brand-ink-soft">
                          {nextLevel.progress}%
                        </span>
                      </div>
                    ) : (
                      <p className="mt-2 text-[12.5px] font-light leading-[1.8] text-brand-ink-soft">
                        已达最高等级，全渠道消费记录仍可随时补录留存。
                      </p>
                    )}

                    <AnimatePresence initial={false}>
                      {showUpgradeSteps && (
                        <m.div
                          key="upgrade-steps"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: "easeOut" }}
                          className="overflow-hidden"
                        >
                          <div className="mt-3 rounded-[14px] bg-white/45 p-3">
                            {/* 步骤列表与官方渠道说明互斥交叉淡入淡出（问号图标切换，带点击防抖） */}
                            <AnimatePresence mode="wait" initial={false}>
                              {showChannelTip ? (
                                <m.div
                                  key="channel-tip"
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  transition={{ duration: 0.16 }}
                                >
                                  <p className="text-[13px] font-light leading-[1.8] text-brand-ink-soft">
                                    <button
                                      type="button"
                                      onClick={toggleChannelTip}
                                      aria-label="返回步骤说明"
                                      className="mr-1 inline-flex translate-y-[2px] text-brand-charcoal transition-opacity hover:opacity-70 cursor-pointer"
                                    >
                                      <ChevronLeft className="h-3.5 w-3.5" />
                                    </button>
                                    {CHANNEL_TIP_TEXT}
                                  </p>
                                </m.div>
                              ) : (
                                <m.div
                                  key="steps"
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  transition={{ duration: 0.16 }}
                                  className="space-y-2"
                                >
                                  {[
                                    "在官方渠道下单消费",
                                    "签收成功后，复制订单编号",
                                    "登录中国官网 > 会员中心录入消费 > 提交订单编号与凭证",
                                  ].map((step, i) => (
                                    <div key={i} className="flex items-start gap-2.5">
                                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white/80 text-[10px] font-medium tabular-nums text-brand-charcoal">
                                        {i + 1}
                                      </span>
                                      <p className="text-[13px] font-light leading-[1.8] text-brand-ink-soft">
                                        {step}
                                        {i === 0 && (
                                          <button
                                            type="button"
                                            onClick={toggleChannelTip}
                                            aria-label="查看官方渠道说明"
                                            aria-expanded={showChannelTip}
                                            className="relative ml-1 inline-flex translate-y-[2px] text-brand-ink-soft transition-colors after:absolute after:-inset-2 after:content-[''] hover:text-brand-charcoal active:opacity-60 cursor-pointer"
                                          >
                                            <CircleHelp className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </p>
                                    </div>
                                  ))}
                                </m.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </m.div>
                      )}
                    </AnimatePresence>

                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={focusSpentForm}
                        className="inline-flex h-9 items-center justify-center gap-1 rounded-full border border-brand-border/70 bg-white/70 px-3 text-[12px] font-normal text-brand-charcoal shadow-[0_1px_2px_rgba(23,62,85,0.08)] transition-all hover:border-brand-charcoal/20 hover:bg-white hover:shadow-[0_2px_4px_rgba(23,62,85,0.10)] active:scale-[0.98] cursor-pointer"
                      >
                        录入消费
                        <ChevronRight className="h-3.5 w-3.5 text-brand-ink-soft/70" strokeWidth={1.7} />
                      </button>
                      <button
                        type="button"
                        onClick={openSpentHistory}
                        className="inline-flex h-9 items-center justify-center rounded-full border border-brand-border/60 bg-white/55 px-3 text-[12px] font-light text-brand-ink-soft transition-colors hover:border-brand-charcoal/20 hover:bg-white/80 hover:text-brand-charcoal active:scale-[0.98] cursor-pointer"
                      >
                        查看录入历史
                      </button>
                    </div>
                  </div>

                  {/* AI 测肤用量卡：不可用时弱提示 + 手动刷新 */}
                  <div className="order-last rounded-[18px] bg-brand-surface-warm/55 p-4 lg:order-none">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-charcoal">
                        <ScanFace className="h-[18px] w-[18px] text-brand-ink-soft/80" strokeWidth={1.6} />
                        AI 测肤
                      </h5>
                      {skinTestUsage && (
                        <span
                          className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-normal ${
                            !skinTestUsage.quota.unlimited &&
                            skinTestUsage.remaining != null &&
                            skinTestUsage.remaining <= 0
                              ? "bg-brand-warning/15 text-brand-bronze-dark"
                              : "bg-white/65 text-brand-ink-soft"
                          }`}
                        >
                          {skinTestUsage.quota.unlimited
                            ? "不限次"
                            : skinTestUsage.remaining != null
                              ? skinTestUsage.remaining <= 0
                                ? "已用完"
                                : `剩余 ${skinTestUsage.remaining} 次`
                              : "—"}
                        </span>
                      )}
                    </div>
                    {!skinTestUsage ? (
                      <div className="mt-3 flex items-center justify-between gap-3 rounded-[14px] bg-white/45 px-3.5 py-2.5">
                        <p className="text-[12.5px] font-light leading-[1.8] text-brand-ink-soft">
                          测肤用量暂时无法获取
                        </p>
                        <button
                          type="button"
                          onClick={() => void refreshSkinTestUsage()}
                          disabled={refreshingUsage}
                          aria-label="刷新测肤用量"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-brand-border/60 bg-white/75 text-brand-ink-soft transition-colors hover:border-brand-charcoal/20 hover:bg-white hover:text-brand-charcoal disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${refreshingUsage ? "animate-spin" : ""}`}
                          />
                        </button>
                      </div>
                    ) : (
                      <div className="mt-3 space-y-2">
                        {skinTestUsage.quota.unlimited ? (
                          <p className="text-[13px] font-light text-brand-ink-soft">
                            当前等级可享 <span className="font-medium text-brand-charcoal">不限次</span> AI 测肤
                          </p>
                        ) : (
                          <p className="text-[13px] font-light text-brand-ink-soft">
                            已用{" "}
                            <span className="font-medium tabular-nums text-brand-charcoal">
                              {skinTestUsage.totalUsed}
                            </span>
                            {" / 共 "}
                            <span className="tabular-nums">{skinTestUsage.quota.lifetimeLimit}</span> 次
                          </p>
                        )}
                        {skinTestUsage.quota.dailyLimit != null && (
                          <p className="text-[12px] font-light text-brand-ink-soft/80">
                            今日已用 {skinTestUsage.todayUsed}/{skinTestUsage.quota.dailyLimit}
                          </p>
                        )}
                        {!skinTestUsage.quota.unlimited &&
                          skinTestUsage.remaining != null &&
                          skinTestUsage.remaining <= 0 && (
                            <div className="pt-1">
                              <p className="text-[13px] font-light leading-[1.8] text-brand-ink-soft">
                                {vipData.membershipLevel === "SILVER"
                                  ? "测肤次数已用完，升级金卡会员可享不限次 AI 测肤"
                                  : "测肤次数已用完，升级银卡会员可获更多测肤次数"}
                              </p>
                              <button
                                type="button"
                                onClick={() => changeView("levels")}
                                className="mt-3 inline-flex h-8 items-center gap-1 rounded-full border border-brand-border/70 bg-white/65 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-white active:scale-[0.98] cursor-pointer"
                              >
                                了解会员升级
                              </button>
                            </div>
                          )}
                      </div>
                    )}
                    <div className="mt-3.5 flex justify-end">
                      <Link
                        href="/questions"
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-brand-border/70 bg-white/65 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-white active:scale-[0.98]"
                      >
                        去测肤
                        <ChevronRight className="h-3.5 w-3.5 text-brand-ink-soft/70" strokeWidth={1.7} />
                      </Link>
                    </div>
                  </div>
                </div>

                {/* 会员权益 - 直接展示当前等级权益；「全部等级」入口进入四档对比 */}
                <div className="flex flex-col lg:col-start-1 lg:row-start-2 lg:min-h-0 lg:self-stretch lg:overflow-hidden lg:[contain:size]">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h4 className="flex items-center gap-2 text-[15px] font-medium leading-[1.5] text-brand-charcoal">
                      <Crown className="h-[18px] w-[18px] text-brand-ink-soft/80" strokeWidth={1.6} />
                      会员权益
                    </h4>
                    <button
                      type="button"
                      onClick={() => changeView("levels")}
                      className="inline-flex h-8 items-center gap-0.5 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98] cursor-pointer"
                    >
                      全部等级
                      <ChevronRight className="h-3.5 w-3.5 text-brand-ink-soft/70" strokeWidth={1.7} />
                    </button>
                  </div>
                  <div className="relative flex min-h-0 flex-1 flex-col">
                    <div
                      ref={benefitsScrollRef}
                      onScroll={updateBenefitsScroll}
                      className="scrollbar-hide grid min-h-0 flex-1 grid-cols-1 content-start gap-x-5 gap-y-2.5 overflow-y-auto rounded-[18px] bg-brand-surface-warm/55 p-4 md:grid-cols-2"
                    >
                      {currentLevel.benefits.map((b, i) => {
                        const BenefitIcon = benefitIcon(b.title);
                        return (
                          <div key={i} className="flex items-start gap-2">
                            <BenefitIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-ink-soft/75" strokeWidth={1.6} />
                            <div className="min-w-0">
                              <p className="text-[13.5px] font-medium leading-[1.5] text-brand-charcoal">{b.title}</p>
                              <p className="mt-0.5 text-[12.5px] font-light leading-[1.7] text-brand-ink-soft">
                                {b.desc}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {/* 内容溢出且未滚到底：底部由实到虚的渐隐遮罩 */}
                    <AnimatePresence>
                      {benefitsScroll.overflowing && !benefitsScroll.atBottom && (
                        <m.div
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.25 }}
                          aria-hidden
                          data-testid="benefits-fade"
                          className="pointer-events-none absolute inset-x-px bottom-px h-8 rounded-b-[14px] bg-gradient-to-t from-[var(--color-brand-surface-warm)] to-transparent"
                        />
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </m.div>
          )}

          {view === "levels" && (
            <m.div
              key="levels"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {/* 桌面端返回入口（移动端返回按钮与标题由账户弹层头部承载） */}
              <div className="mb-4 hidden items-center md:flex">
                <button
                  type="button"
                  onClick={() => changeView("main")}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98] cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                  返回会员中心
                </button>
              </div>
              <p className="text-[13px] font-light leading-[1.8] text-brand-ink-soft">
                会员等级按官方店铺累计消费实时判定，可升可降；当前权益以当前等级为准。
              </p>

              {/* 四档权益一页式对比：当前最清晰，已解锁次之，未解锁去色淡化 */}
              <div className="mt-3 space-y-3.5">
                {allLevels.map((level) => {
                  const isCurrent = level.level === currentLevel.level;
                  const isUnlocked = !isCurrent && level.minSpent <= totalSpent;
                  const isLocked = !isCurrent && !isUnlocked;
                  // 距该等级的累计消费进度（未达档 0–99%，用等级自身色系的进度条区分）
                  const tierProgress =
                    level.minSpent > 0
                      ? Math.min(100, Math.round((totalSpent / level.minSpent) * 100))
                      : 100;
                  return (
                    <div
                      key={level.level}
                      className={`relative overflow-hidden rounded-[18px] ${
                        isCurrent
                          ? "bg-brand-surface-warm/85 shadow-[0_1px_4px_rgba(23,62,85,0.08)]"
                          : isUnlocked
                            ? "bg-brand-surface-warm/60"
                            : "bg-brand-surface-warm/40"
                      }`}
                    >
                      <div className="relative p-4">
                        {/* 等级名 + 当前标记 + 门槛 */}
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                          <div className="flex items-center gap-2">
                            <span
                              aria-hidden="true"
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                TIER_CARD_STYLES[level.level]?.bar ?? "bg-brand-charcoal/50"
                              }`}
                            />
                            <p
                              className={`text-[15px] font-medium tracking-[0.01em] ${
                                isLocked ? "text-brand-ink-soft" : "text-brand-charcoal"
                              }`}
                            >
                              {level.name}
                            </p>
                            {isCurrent && (
                              <span className="flex shrink-0 items-center gap-1 rounded-full bg-white/75 px-2.5 py-0.5 text-[11px] font-medium text-brand-charcoal">
                                <Crown className="h-3 w-3" strokeWidth={1.7} />
                                当前
                              </span>
                            )}
                          </div>
                          <p className="text-[11.5px] font-light text-brand-ink-soft">
                            {level.minSpent > 0
                              ? `消费满 ¥${level.minSpent.toLocaleString()}`
                              : "注册即享"}
                          </p>
                        </div>

                        {/* 权益列表：适配图标 + 标题 + 描述；宽卡片两列（窄屏单列） */}
                        <div className="mt-3 grid grid-cols-1 gap-x-5 gap-y-2.5 md:grid-cols-2">
                          {level.benefits.map((b, i) => {
                            const BenefitIcon = benefitIcon(b.title);
                            return (
                              <div key={i} className="flex items-start gap-2">
                                <BenefitIcon
                                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                    isLocked ? "text-brand-ink-soft/55" : "text-brand-ink-soft/80"
                                  }`}
                                  strokeWidth={1.6}
                                />
                                <div className="min-w-0">
                                  <p
                                    className={`text-[13.5px] font-medium leading-[1.5] ${
                                      isLocked ? "text-brand-ink-soft" : "text-brand-charcoal"
                                    }`}
                                  >
                                    {b.title}
                                  </p>
                                  <p className="mt-0.5 text-[12.5px] font-light leading-[1.7] text-brand-ink-soft">
                                    {b.desc}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* 未达档等级：解锁进度 + 补录引导（直达录入表单） */}
                        {isLocked && (
                          <div className="mt-3.5 rounded-[14px] bg-white/55 p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[12px] font-light text-brand-ink-soft">
                                <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
                                <span>
                                  还差{" "}
                                  <span className="font-medium tabular-nums text-brand-charcoal">
                                    ¥{(level.minSpent - totalSpent).toLocaleString()}
                                  </span>{" "}
                                  解锁该等级
                                </span>
                              </p>
                              <button
                                type="button"
                                onClick={focusSpentForm}
                                className="inline-flex h-8 shrink-0 items-center rounded-full border border-brand-border/70 bg-white/70 px-3.5 text-[12px] font-normal whitespace-nowrap text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-white active:scale-[0.98] cursor-pointer"
                              >
                                补录消费
                              </button>
                            </div>
                            <div className="mt-2.5 flex items-center gap-2.5">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-brand-charcoal/[0.08]">
                                <div
                                  className={`h-full w-full origin-left rounded-full transition-transform duration-500 motion-reduce:transition-none ${
                                    TIER_CARD_STYLES[level.level]?.bar ?? "bg-brand-charcoal/80"
                                  }`}
                                  style={{ transform: `scaleX(${Math.max(0, Math.min(100, tierProgress)) / 100})` }}
                                />
                              </div>
                              <span className="shrink-0 text-[11.5px] font-light tabular-nums text-brand-ink-soft">
                                {tierProgress}%
                              </span>
                            </div>
                          </div>
                        )}

                        {/* 当前为普通档：升级引导（解锁银卡全部权益） */}
                        {isCurrent && level.level === "REGULAR" && (
                          <div className="mt-3.5 rounded-[14px] bg-white/55 p-3.5">
                            <div className="flex items-start gap-2">
                              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-brand-ink-soft/75" strokeWidth={1.6} />
                              <p className="text-[13px] font-light leading-[1.8] text-brand-ink-soft">
                                累计消费满 ¥1,000 升级银卡会员，解锁档案保留、AI
                                顾问、积分兑礼与生日礼遇等权益
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={focusSpentForm}
                              className="mt-3 inline-flex h-8 items-center rounded-full border border-brand-border/70 bg-white/70 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-white active:scale-[0.98] cursor-pointer"
                            >
                              补录消费
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </m.div>
          )}

        </AnimatePresence>
    </PanelShell>
  );
}
