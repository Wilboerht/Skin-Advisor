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
  ArrowRight,
  Bot,
  Cake,
  Check,
  ChevronDown,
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
import { getMembershipCardBgImage } from "@/lib/membership-card-bg";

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

function UsageStat({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number | null;
}) {
  const hasLimit = limit != null;
  const percent = hasLimit ? Math.min(100, (used / Math.max(1, limit)) * 100) : 0;

  return (
    <div>
      <p className="text-[11px] font-light text-brand-ink-soft">{label}</p>
      <p className="mt-1 flex items-baseline gap-1 text-[17px] font-medium tabular-nums text-brand-charcoal">
        {used}
        <span className="text-[11px] font-light text-brand-ink-soft">
          {hasLimit ? `/ ${limit} 次` : "次"}
        </span>
      </p>
      {hasLimit && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/75">
          <div
            className="h-full rounded-full bg-brand-charcoal/70 transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  );
}

// 官方渠道说明文案（点击「官方渠道」展开，避免与步骤列表文案漂移）
const CHANNEL_TIP_TEXT =
  "官方渠道指 NIHPLOD 在天猫国际、抖音商城、小红书、快手、微信小铺等平台开设的官方旗舰店，以及经品牌正式授权的其他线上经销商与线下实体门店。";

const UPGRADE_STEPS = [
  "在官方渠道下单消费",
  "签收成功后，复制订单编号",
  "登录官网会员中心，录入消费并提交凭证",
];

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
  /** 当前实际可用次数：取终身剩余与今日剩余中的较小值；null = 真正不限次 */
  remaining: number | null;
  lifetimeRemaining: number | null;
  dailyRemaining: number | null;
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

// 内容整版视图：主视图 / 升级进度 / 会员权益 / AI 测肤 / 等级对比 / 消费补录，互斥整版切换（淡入淡出）
type VipView =
  | "main"
  | "upgrade"
  | "benefits"
  | "ai"
  | "levels"
  | "spent-form"
  | "spent-history";

function vipViewTitle(view: VipView): string | null {
  if (view === "upgrade") return "升级进度";
  if (view === "benefits") return "会员权益";
  if (view === "ai") return "AI 测肤";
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
  // 等级对比页返回来源（会员权益 / AI 测肤 / 主视图）
  const [levelsFrom, setLevelsFrom] = useState<VipView>("main");
  // 等级权益对比折叠状态；null 时默认仅展开当前等级
  const [expandedLevels, setExpandedLevels] = useState<Record<string, boolean> | null>(null);
  // 消费补录返回来源（通常为「升级进度」页）
  const spentReturnViewRef = useRef<VipView>("upgrade");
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
    if (view === "levels") {
      changeView(levelsFrom === "main" ? "main" : levelsFrom);
      return true;
    }
    changeView("main");
    return true;
  }, [view, levelsFrom, changeView]);
  useAccountBackHandler(active && view !== "main" ? handleSubViewBack : null, active);
  const [refreshingUsage, setRefreshingUsage] = useState(false);
  const [showChannelTip, setShowChannelTip] = useState(false);
  // 消费补录面板：首次进入后常驻挂载（hidden 切换可见性），保留表单草稿与已传凭证
  const [spentMounted, setSpentMounted] = useState(false);
  // 主视图退出动画完成后才显示补录面板，保持「先出后进」、避免两版叠加
  const [spentRevealed, setSpentRevealed] = useState(false);
  const { error: showError } = useToast();
  const { user, refresh } = useAuth();

  const openLevels = useCallback(
    (from: VipView) => {
      setLevelsFrom(from);
      changeView("levels");
    },
    [changeView],
  );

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
      const todayUsed = usage.todayUsed ?? 0;
      const lifetimeLimit = usage.lifetimeLimit ?? null;
      const dailyLimit = usage.dailyLimit ?? null;
      const lifetimeRemaining =
        lifetimeLimit != null ? Math.max(0, lifetimeLimit - totalUsed) : null;
      const dailyRemaining =
        dailyLimit != null ? Math.max(0, dailyLimit - todayUsed) : null;
      const bounded = [lifetimeRemaining, dailyRemaining].filter(
        (value): value is number => value !== null
      );
      setSkinTestUsage({
        level: typeof data?.level === "string" ? data.level : null,
        totalUsed,
        todayUsed,
        quota: {
          lifetimeLimit,
          dailyLimit,
          unlimited: Boolean(usage.unlimited),
        },
        remaining: bounded.length > 0 ? Math.min(...bounded) : null,
        lifetimeRemaining,
        dailyRemaining,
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

  const toggleChannelTip = useCallback(() => {
    setShowChannelTip((v) => !v);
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
  const cardBgImage = getMembershipCardBgImage(currentLevel.level);
  const skinDailyExhausted =
    skinTestUsage != null && skinTestUsage.dailyRemaining === 0;
  const skinLifetimeExhausted =
    skinTestUsage != null &&
    !skinTestUsage.quota.unlimited &&
    skinTestUsage.lifetimeRemaining === 0;
  const skinCanTest =
    skinTestUsage == null ||
    skinTestUsage.remaining === null ||
    skinTestUsage.remaining > 0;
  const nextLevelInfo = nextLevel
    ? allLevels.find((level) => level.name === nextLevel.name) ??
      allLevels.find((level) => level.minSpent === totalSpent + nextLevel.spentNeeded) ??
      null
    : null;
  const nextBenefits = nextLevelInfo?.benefits ?? [];
  const targetSpent = nextLevel ? totalSpent + nextLevel.spentNeeded : totalSpent;
  const skinTestExhausted = !skinCanTest;
  const aiUnlimited = skinTestUsage?.remaining === null;
  const aiLifetimeLimit = skinTestUsage?.quota.lifetimeLimit ?? null;
  const aiDailyLimit = skinTestUsage?.quota.dailyLimit ?? null;
  const aiEntryText = !skinTestUsage
    ? "暂不可用"
    : skinTestUsage.remaining === null
      ? "不限次"
      : skinTestUsage.remaining <= 0
        ? skinDailyExhausted && !skinLifetimeExhausted
          ? "今日已用完"
          : "已用完"
        : `剩余 ${skinTestUsage.remaining} 次`;
  const aiEntryTone = !skinTestUsage
    ? "font-light text-brand-ink-soft/70"
    : skinTestUsage.remaining === null
      ? "font-medium text-brand-charcoal"
      : skinTestUsage.remaining <= 0
        ? "font-normal text-brand-bronze-dark"
        : "font-light text-brand-ink-soft";

  /** 进入补录视图：从主视图/等级对比进入时需等退出动画完成再显示（onExitComplete 揭示） */
  const enterSpentView = (target: "spent-form" | "spent-history") => {
    if (!spentActive) spentReturnViewRef.current = view;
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
    else changeView(spentReturnViewRef.current);
  };

  const renderBackRow = (label = "返回会员中心") => (
    <div className="mb-4 hidden items-center md:flex">
      <button
        type="button"
        onClick={handleSubViewBack}
        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98] cursor-pointer"
      >
        <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
        {label}
      </button>
    </div>
  );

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
              <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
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

                {/* 三个入口：点击进入独立子页面 */}
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => changeView("upgrade")}
                    className="group flex flex-col items-center justify-center gap-1.5 rounded-[18px] border border-brand-border/60 bg-white/55 px-2 py-3.5 text-center shadow-[0_1px_2px_rgba(23,62,85,0.05)] transition-[background-color,transform,box-shadow] hover:bg-white/80 hover:shadow-[0_2px_6px_rgba(23,62,85,0.07)] active:scale-[0.98] cursor-pointer"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-surface-warm text-brand-bronze-dark ring-1 ring-brand-bronze/10">
                      <TrendingUp className="h-[18px] w-[18px]" strokeWidth={1.7} />
                    </span>
                    <span className="flex max-w-full items-center justify-center gap-0.5 text-[13.5px] font-medium leading-[1.4] text-brand-charcoal">
                      <span className="truncate">升级进度</span>
                      <ChevronRight
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0 text-brand-ink-soft/45 transition-transform duration-200 group-hover:translate-x-0.5"
                        strokeWidth={1.9}
                      />
                    </span>
                    <span className="max-w-full truncate text-[11.5px] font-light leading-none tabular-nums text-brand-ink-soft">
                      {nextLevel ? `${nextLevel.progress}%` : "已达最高"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => changeView("benefits")}
                    className="group flex flex-col items-center justify-center gap-1.5 rounded-[18px] border border-brand-border/60 bg-white/55 px-2 py-3.5 text-center shadow-[0_1px_2px_rgba(23,62,85,0.05)] transition-[background-color,transform,box-shadow] hover:bg-white/80 hover:shadow-[0_2px_6px_rgba(23,62,85,0.07)] active:scale-[0.98] cursor-pointer"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-warning/15 text-brand-bronze-dark ring-1 ring-brand-warning/15">
                      <Crown className="h-[18px] w-[18px]" strokeWidth={1.7} />
                    </span>
                    <span className="flex max-w-full items-center justify-center gap-0.5 text-[13.5px] font-medium leading-[1.4] text-brand-charcoal">
                      <span className="truncate">会员权益</span>
                      <ChevronRight
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0 text-brand-ink-soft/45 transition-transform duration-200 group-hover:translate-x-0.5"
                        strokeWidth={1.9}
                      />
                    </span>
                    <span className="max-w-full truncate text-[11.5px] font-light leading-none tabular-nums text-brand-ink-soft">
                      {currentLevel.benefits.length} 项权益
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => changeView("ai")}
                    className="group flex flex-col items-center justify-center gap-1.5 rounded-[18px] border border-brand-border/60 bg-white/55 px-2 py-3.5 text-center shadow-[0_1px_2px_rgba(23,62,85,0.05)] transition-[background-color,transform,box-shadow] hover:bg-white/80 hover:shadow-[0_2px_6px_rgba(23,62,85,0.07)] active:scale-[0.98] cursor-pointer"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-azure/10 text-brand-primary/80 ring-1 ring-brand-azure/10">
                      <ScanFace className="h-[18px] w-[18px]" strokeWidth={1.7} />
                    </span>
                    <span className="flex max-w-full items-center justify-center gap-0.5 text-[13.5px] font-medium leading-[1.4] text-brand-charcoal">
                      <span className="truncate">AI 测肤</span>
                      <ChevronRight
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0 text-brand-ink-soft/45 transition-transform duration-200 group-hover:translate-x-0.5"
                        strokeWidth={1.9}
                      />
                    </span>
                    <span className={`max-w-full truncate text-[11.5px] leading-none tabular-nums ${aiEntryTone}`}>
                      {aiEntryText}
                    </span>
                  </button>
                </div>

                <section className="rounded-[16px] bg-brand-surface-warm/50 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-[13.5px] font-medium tracking-[0.02em] text-brand-charcoal">
                      当前等级权益
                    </h4>
                    <button
                      type="button"
                      onClick={() => changeView("benefits")}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 text-[12px] font-light text-brand-ink-soft transition-colors hover:text-brand-charcoal"
                    >
                      查看全部
                      <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                  </div>
                  {currentLevel.benefits.length === 0 ? (
                    <p className="mt-3 border-t border-brand-border/50 pt-3 text-[13.5px] font-light leading-[1.9] text-brand-charcoal-light">
                      暂无权益信息
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-3.5 border-t border-brand-border/50 pt-3">
                      {currentLevel.benefits.map((benefit, i) => {
                        const BenefitIcon = benefitIcon(benefit.title);
                        return (
                          <li key={i} className="flex items-start gap-2.5">
                            <BenefitIcon
                              className="mt-1 h-3.5 w-3.5 shrink-0 text-brand-bronze-dark/70"
                              strokeWidth={1.6}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-[13.5px] font-medium leading-[1.6] text-brand-charcoal">
                                {benefit.title}
                              </p>
                              {benefit.desc && (
                                <p className="mt-0.5 text-[12.5px] font-light leading-[1.85] text-brand-charcoal-light">
                                  {benefit.desc}
                                </p>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
            </m.div>
          )}

          {view === "upgrade" && (
            <m.div
              key="upgrade"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {renderBackRow()}
              <div className="mx-auto max-w-xl space-y-4">
                <section className="rounded-[22px] border border-brand-border/50 bg-white/65 p-5 shadow-[0_2px_12px_-10px_rgba(23,62,85,0.18)]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F6EFE4] text-brand-bronze-dark">
                        <Crown className="h-4 w-4" strokeWidth={1.6} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] font-light tracking-[0.04em] text-brand-ink-soft">
                          当前等级
                        </p>
                        <p className="mt-0.5 truncate text-[15px] font-medium leading-[1.4] text-brand-charcoal">
                          {currentLevel.name}
                        </p>
                      </div>
                    </div>

                    {nextLevel ? (
                      <>
                        <ArrowRight
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0 text-brand-ink-soft/35"
                          strokeWidth={1.7}
                        />
                        <div className="flex min-w-0 items-center justify-end gap-2.5 text-right">
                          <div className="min-w-0">
                            <p className="text-[11px] font-light tracking-[0.04em] text-brand-ink-soft">
                              下一等级
                            </p>
                            <p className="mt-0.5 truncate text-[15px] font-medium leading-[1.4] text-brand-charcoal">
                              {nextLevel.name}
                            </p>
                          </div>
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-surface-warm/45 text-brand-ink-soft/55 ring-1 ring-brand-border/50">
                            <Crown className="h-4 w-4" strokeWidth={1.6} />
                          </span>
                        </div>
                      </>
                    ) : (
                      <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-[#F6EFE4] px-2.5 text-[11px] font-medium text-brand-bronze-dark">
                        <Crown className="h-3 w-3" strokeWidth={1.7} />
                        已达最高等级
                      </span>
                    )}
                  </div>

                  {nextLevel ? (
                    <>
                      <div className="mt-5 flex items-end justify-between gap-4">
                        <div>
                          <p className="text-[11px] font-light tracking-[0.04em] text-brand-ink-soft">
                            累计消费
                          </p>
                          <p className="mt-1.5 flex items-baseline gap-1 text-brand-charcoal">
                            <span className="text-[14px] font-normal text-brand-ink-soft">¥</span>
                            <span className="text-[30px] font-medium leading-none tracking-[-0.02em] tabular-nums">
                              {totalSpent.toLocaleString()}
                            </span>
                          </p>
                        </div>
                        <p className="pb-0.5 text-[11.5px] font-light text-brand-ink-soft">
                          已完成{" "}
                          <span className="font-medium tabular-nums text-brand-bronze-dark">
                            {nextLevel.progress}%
                          </span>
                        </p>
                      </div>

                      <div className="mt-4">
                        <div className="h-2 overflow-hidden rounded-full bg-[#EFE9DE]">
                          <div
                            className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#CDB38C] to-brand-bronze transition-transform duration-500 motion-reduce:transition-none"
                            style={{
                              transform: `scaleX(${Math.max(0, Math.min(100, nextLevel.progress)) / 100})`,
                            }}
                          />
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11.5px] font-light text-brand-ink-soft">
                          <span>
                            距升级还差{" "}
                            <span className="font-medium tabular-nums text-brand-bronze-dark">
                              ¥{nextLevel.spentNeeded.toLocaleString()}
                            </span>
                          </span>
                          <span className="tabular-nums">
                            目标 ¥{targetSpent.toLocaleString()}
                          </span>
                        </div>
                      </div>

                      {nextBenefits.length > 0 && (
                        <div className="mt-5 border-t border-brand-border/40 pt-4">
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            <p className="text-[12px] font-light text-brand-ink-soft">
                              升级至{nextLevel.name}可享
                            </p>
                            <button
                              type="button"
                              onClick={() => openLevels("upgrade")}
                              className="inline-flex cursor-pointer items-center gap-0.5 text-[12px] font-normal text-brand-bronze-dark transition-colors hover:text-brand-bronze"
                            >
                              全部 {nextBenefits.length} 项权益
                              <ChevronRight className="h-3 w-3" strokeWidth={1.7} />
                            </button>
                          </div>
                          <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5">
                            {nextBenefits.slice(0, 6).map((benefit, i) => {
                              const BenefitIcon = benefitIcon(benefit.title);
                              return (
                                <li
                                  key={i}
                                  className="flex items-start gap-1.5 text-[12.5px] font-light leading-[1.55] text-brand-charcoal-light"
                                >
                                  <BenefitIcon
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-bronze-dark/60"
                                    strokeWidth={1.6}
                                  />
                                  <span>{benefit.title}</span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="mt-5">
                      <p className="text-[11px] font-light tracking-[0.04em] text-brand-ink-soft">
                        累计消费
                      </p>
                      <p className="mt-1.5 flex items-baseline gap-1 text-brand-charcoal">
                        <span className="text-[14px] font-normal text-brand-ink-soft">¥</span>
                        <span className="text-[30px] font-medium leading-none tracking-[-0.02em] tabular-nums">
                          {totalSpent.toLocaleString()}
                        </span>
                      </p>
                      <p className="mt-3 text-[12.5px] font-light leading-[1.8] text-brand-ink-soft">
                        已达最高等级，全渠道消费记录仍可随时补录留存。
                      </p>
                    </div>
                  )}
                </section>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={focusSpentForm}
                    className="inline-flex h-11 cursor-pointer items-center justify-center gap-1 rounded-full bg-brand-bronze px-4 text-[13px] font-medium text-white shadow-[0_6px_16px_-10px_rgba(111,90,65,0.55)] transition-colors hover:bg-brand-bronze-dark active:scale-[0.98]"
                  >
                    录入消费
                    <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.7} />
                  </button>
                  <button
                    type="button"
                    onClick={openSpentHistory}
                    className="inline-flex h-11 cursor-pointer items-center justify-center rounded-full border border-brand-border/60 bg-white/55 px-4 text-[13px] font-normal text-brand-charcoal-light transition-colors hover:border-brand-bronze/30 hover:bg-white/85 hover:text-brand-charcoal active:scale-[0.98]"
                  >
                    查看录入历史
                  </button>
                </div>

                <section className="px-1 pt-2">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-[14px] font-medium leading-[1.5] text-brand-charcoal">
                      如何提升等级
                    </h4>
                    <button
                      type="button"
                      onClick={toggleChannelTip}
                      aria-expanded={showChannelTip}
                      aria-label="查看官方渠道说明"
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-[12px] font-light text-brand-ink-soft transition-colors hover:text-brand-bronze-dark"
                    >
                      <CircleHelp className="h-3.5 w-3.5" strokeWidth={1.7} />
                      官方渠道
                    </button>
                  </div>

                  <ol className="mt-4 space-y-3">
                    {UPGRADE_STEPS.map((step, i) => (
                      <li key={step} className="flex items-start gap-3">
                        <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#F6EFE4] text-[11px] font-medium tabular-nums text-brand-bronze-dark">
                          {i + 1}
                        </span>
                        <p className="pt-0.5 text-[12.5px] font-light leading-[1.7] text-brand-ink-soft">
                          {step}
                        </p>
                      </li>
                    ))}
                  </ol>

                  <AnimatePresence initial={false}>
                    {showChannelTip && (
                      <m.div
                        key="channel-tip"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2, ease: "easeOut" }}
                        className="overflow-hidden"
                      >
                        <div className="pt-3.5">
                          <p className="rounded-[14px] border border-brand-border/40 bg-white/55 px-3.5 py-3 text-[12px] font-light leading-[1.8] text-brand-ink-soft">
                            {CHANNEL_TIP_TEXT}
                          </p>
                        </div>
                      </m.div>
                    )}
                  </AnimatePresence>
                </section>
              </div>
            </m.div>
          )}

          {view === "benefits" && (
            <m.div
              key="benefits"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {renderBackRow()}
              <div className="mx-auto max-w-2xl">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span className="text-[12px] font-light text-brand-ink-soft">当前等级</span>
                    <span className="text-[13px] font-medium text-brand-charcoal">
                      {currentLevel.name}
                    </span>
                    <span className="text-[11.5px] font-light text-brand-ink-soft">
                      · 已解锁 {currentLevel.benefits.length} 项权益
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={() => openLevels("benefits")}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-0.5 rounded-full border border-brand-border/70 bg-brand-surface-warm/55 px-3.5 text-[12px] font-normal text-brand-charcoal transition-colors hover:border-brand-charcoal/20 hover:bg-brand-surface-warm active:scale-[0.98]"
                  >
                    全部等级
                    <ChevronRight className="h-3.5 w-3.5 text-brand-ink-soft/70" strokeWidth={1.7} />
                  </button>
                </div>
                {currentLevel.benefits.length === 0 ? (
                  <div className="rounded-[18px] border border-brand-border/70 bg-brand-surface-warm/55 p-6 text-center shadow-[0_1px_2px_rgba(23,62,85,0.06)]">
                    <p className="text-[12.5px] font-light text-brand-ink-soft">
                      暂无权益信息
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {currentLevel.benefits.map((b, i) => {
                      const BenefitIcon = benefitIcon(b.title);
                      return (
                        <div
                          key={i}
                          className="flex items-start gap-3 rounded-[16px] border border-brand-border/70 bg-brand-surface-warm/55 p-3.5 shadow-[0_1px_2px_rgba(23,62,85,0.05)]"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/75 text-brand-ink-soft/85">
                            <BenefitIcon className="h-4 w-4" strokeWidth={1.6} />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-medium leading-[1.5] text-brand-charcoal">
                              {b.title}
                            </p>
                            <p className="mt-0.5 text-[12.5px] font-light leading-[1.75] text-brand-ink-soft">
                              {b.desc}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {nextLevel && (
                  <button
                    type="button"
                    onClick={() => changeView("upgrade")}
                    className="group mt-3 flex w-full cursor-pointer items-center justify-between gap-3 rounded-[16px] border border-brand-border/70 bg-white/45 px-4 py-3 text-left transition-colors hover:border-brand-charcoal/20 hover:bg-white/70 active:scale-[0.99]"
                  >
                    <span className="min-w-0">
                      <span className="block text-[12.5px] font-medium text-brand-charcoal">
                        升级至{nextLevel.name}
                      </span>
                      <span className="mt-0.5 block text-[11.5px] font-light text-brand-ink-soft">
                        距下一等级还差{" "}
                        <span className="font-medium tabular-nums">
                          ¥{nextLevel.spentNeeded.toLocaleString()}
                        </span>
                        ，解锁更多会员权益
                      </span>
                    </span>
                    <ChevronRight
                      className="h-3.5 w-3.5 shrink-0 text-brand-ink-soft/70 transition-transform group-hover:translate-x-0.5"
                      strokeWidth={1.7}
                    />
                  </button>
                )}
              </div>
            </m.div>
          )}

          {view === "ai" && (
            <m.div
              key="ai"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {renderBackRow()}
              <div className="mx-auto max-w-xl space-y-3">
                <section className="rounded-[20px] border border-brand-border/70 bg-brand-surface-warm/55 p-5 shadow-[0_1px_2px_rgba(23,62,85,0.06)]">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/75 text-brand-bronze-dark/85 ring-1 ring-brand-bronze/15">
                        <ScanFace className="h-[18px] w-[18px]" strokeWidth={1.6} />
                      </span>
                      <div className="min-w-0">
                        <h4 className="text-[14.5px] font-medium leading-[1.5] text-brand-charcoal">
                          测肤额度
                        </h4>
                        <p className="text-[11.5px] font-light text-brand-ink-soft">
                          当前等级 · {currentLevel.name}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshSkinTestUsage()}
                      disabled={refreshingUsage}
                      aria-label="刷新测肤用量"
                      className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-brand-border/60 bg-white/55 px-3 text-[11.5px] font-light text-brand-ink-soft transition-colors hover:border-brand-charcoal/20 hover:bg-white/85 hover:text-brand-charcoal disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${refreshingUsage ? "animate-spin" : ""}`}
                        strokeWidth={1.7}
                      />
                      刷新
                    </button>
                  </div>

                  {!skinTestUsage ? (
                    <div className="mt-4 flex items-start gap-2.5 rounded-[14px] bg-white/55 px-3.5 py-3">
                      <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-brand-ink-soft/75" strokeWidth={1.6} />
                      <p className="text-[12.5px] font-light leading-[1.8] text-brand-ink-soft">
                        测肤用量暂时无法获取，可点击刷新重试。
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="mt-5">
                        <p className="text-[11.5px] font-light tracking-[0.03em] text-brand-ink-soft">
                          {skinTestUsage.quota.unlimited && !aiUnlimited ? "今日可用" : "当前可用"}
                        </p>
                        {aiUnlimited ? (
                          <>
                            <p className="mt-1.5 text-[34px] font-medium leading-none tracking-[-0.02em] text-brand-charcoal">
                              不限次
                            </p>
                            <p className="mt-2.5 text-[12px] font-light leading-relaxed text-brand-ink-soft">
                              当前等级可享不限次 AI 测肤，随时开始分析。
                            </p>
                          </>
                        ) : (
                          <p className="mt-1.5 flex items-baseline gap-1.5">
                            <span className="text-[38px] font-medium leading-none tabular-nums tracking-[-0.02em] text-brand-charcoal">
                              {Math.max(0, skinTestUsage.remaining ?? 0)}
                            </span>
                            <span className="text-[13px] font-light text-brand-ink-soft">次</span>
                          </p>
                        )}
                      </div>

                      <div className="mt-5 grid grid-cols-2 gap-4 border-t border-brand-border/45 pt-4">
                        <UsageStat
                          label="累计已用"
                          used={skinTestUsage.totalUsed}
                          limit={aiLifetimeLimit}
                        />
                        <UsageStat
                          label="今日已用"
                          used={skinTestUsage.todayUsed}
                          limit={aiDailyLimit}
                        />
                      </div>

                      {skinTestExhausted && (
                        <div className="mt-4 flex items-start gap-2.5 rounded-[14px] bg-white/55 px-3.5 py-3">
                          {skinDailyExhausted && !skinLifetimeExhausted ? (
                            <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze-dark/75" strokeWidth={1.6} />
                          ) : (
                            <Crown className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze-dark/75" strokeWidth={1.6} />
                          )}
                          <div>
                            <p className="text-[12.5px] font-medium text-brand-charcoal">
                              {skinDailyExhausted && !skinLifetimeExhausted
                                ? "今日测肤次数已用完"
                                : "测肤次数已用完"}
                            </p>
                            <p className="mt-0.5 text-[12px] font-light leading-[1.7] text-brand-ink-soft">
                              {skinDailyExhausted && !skinLifetimeExhausted
                                ? "每日额度将于明日 0 点重置"
                                : vipData.membershipLevel === "SILVER"
                                  ? "升级金卡会员可享不限次 AI 测肤"
                                  : "升级银卡会员可获更多测肤次数"}
                            </p>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>

                <div className="flex flex-col gap-2">
                  {skinCanTest ? (
                    <Link
                      href="/questions"
                      className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-charcoal px-6 text-[14px] font-medium tracking-[0.02em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1px_2px_rgba(23,62,85,0.16)] transition-colors hover:bg-brand-primary active:scale-[0.98]"
                    >
                      <ScanFace className="h-4 w-4" strokeWidth={1.7} />
                      开始 AI 测肤
                    </Link>
                  ) : skinLifetimeExhausted ? (
                    <button
                      type="button"
                      onClick={() => openLevels("ai")}
                      className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-charcoal px-6 text-[14px] font-medium tracking-[0.02em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1px_2px_rgba(23,62,85,0.16)] transition-colors hover:bg-brand-primary active:scale-[0.98]"
                    >
                      <Crown className="h-4 w-4" strokeWidth={1.7} />
                      了解会员升级
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="inline-flex h-12 w-full cursor-not-allowed items-center justify-center gap-2 rounded-full bg-brand-charcoal/40 px-6 text-[14px] font-medium tracking-[0.02em] text-white/90"
                    >
                      <ScanFace className="h-4 w-4" strokeWidth={1.7} />
                      今日次数已用完
                    </button>
                  )}
                  <p className="text-center text-[11px] font-light leading-relaxed text-brand-ink-soft">
                    测肤结果会自动存入护肤档案
                  </p>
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
              {renderBackRow(
                levelsFrom === "upgrade"
                  ? "返回升级进度"
                  : levelsFrom === "benefits"
                    ? "返回会员权益"
                    : levelsFrom === "ai"
                      ? "返回 AI 测肤"
                      : "返回会员中心",
              )}
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <p className="text-[13px] font-light leading-[1.8] text-brand-ink-soft">
                  按官方店铺累计消费实时判定，可升可降。
                </p>
                <span className="inline-flex items-center rounded-full border border-brand-border/70 bg-white/70 px-3 py-1 text-[11.5px] font-light tabular-nums text-brand-ink-soft">
                  当前累计消费{" "}
                  <span className="ml-1 font-medium text-brand-charcoal">
                    ¥{totalSpent.toLocaleString()}
                  </span>
                </span>
              </div>

              {/* 四档权益一页式对比：各档使用对应会员卡面背景，当前档最清晰，已解锁适淡，未解锁淡化 */}
              <div className="mt-3.5 space-y-3">
                {allLevels.map((level) => {
                  const isCurrent = level.level === currentLevel.level;
                  const isUnlocked = !isCurrent && level.minSpent <= totalSpent;
                  const isLocked = !isCurrent && !isUnlocked;
                  // 距该等级的累计消费进度（未达档 0–99%，用等级自身色系的进度条区分）
                  const tierProgress =
                    level.minSpent > 0
                      ? Math.min(100, Math.round((totalSpent / level.minSpent) * 100))
                      : 100;
                  const expanded = expandedLevels
                    ? Boolean(expandedLevels[level.level])
                    : isCurrent;
                  const bodyId = `level-benefits-${level.level}`;
                  const tierBgImage = getMembershipCardBgImage(level.level);
                  const toggleExpanded = () =>
                    setExpandedLevels((prev) => {
                      const base =
                        prev ??
                        Object.fromEntries(
                          allLevels.map((item) => [item.level, item.level === currentLevel.level]),
                        );
                      return { ...base, [level.level]: !(base[level.level] ?? false) };
                    });
                  return (
                    <div
                      key={level.level}
                      className={`relative overflow-hidden rounded-[16px] border p-3.5 ${
                        isCurrent
                          ? "border-brand-bronze/35"
                          : isUnlocked
                            ? "border-brand-border/60"
                            : "border-brand-border/40"
                      }`}
                    >
                      {tierBgImage && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-cover bg-center"
                          style={{ backgroundImage: `url(${tierBgImage})` }}
                        />
                      )}
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-0 ${
                          isCurrent
                            ? "bg-gradient-to-br from-white/40 via-white/25 to-white/15"
                            : isUnlocked
                              ? "bg-white/55"
                              : "bg-white/70"
                        }`}
                      />
                      <button
                        type="button"
                        onClick={toggleExpanded}
                        aria-expanded={expanded}
                        aria-controls={bodyId}
                        className="group relative z-10 flex w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/20"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <h4
                              className={`text-[14.5px] font-medium leading-[1.5] tracking-[0.01em] ${
                                isLocked ? "text-brand-ink-soft" : "text-brand-charcoal"
                              }`}
                            >
                              {level.name}
                            </h4>
                            {isCurrent && (
                              <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-white/70 px-2 text-[10.5px] font-medium text-brand-bronze-dark ring-1 ring-brand-bronze/15">
                                <Crown className="h-3 w-3" strokeWidth={1.7} />
                                当前
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[12px] font-light text-brand-ink-soft">
                            {level.minSpent > 0
                              ? `消费满 ¥${level.minSpent.toLocaleString()}`
                              : "注册即享"}
                            {" · "}
                            {level.benefits.length} 项权益
                          </p>
                        </div>
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/55 text-brand-ink-soft/65 transition-colors group-hover:bg-white/80 group-hover:text-brand-charcoal">
                          <ChevronDown
                            aria-hidden="true"
                            className={`h-4 w-4 transition-transform duration-200 motion-reduce:transition-none ${
                              expanded ? "rotate-180" : ""
                            }`}
                            strokeWidth={1.7}
                          />
                        </span>
                      </button>

                      <AnimatePresence initial={false}>
                        {expanded && (
                          <m.div
                            key="level-body"
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.2, ease: "easeOut" }}
                            className="relative z-10 overflow-hidden"
                          >
                            <div id={bodyId}>
                              {/* 权益列表：与会员中心「当前等级权益」卡片同款排版 */}
                              <div className="mt-3 grid grid-cols-1 gap-x-5 gap-y-3.5 border-t border-brand-border/50 pt-3 md:grid-cols-2">
                                {level.benefits.map((b, i) => {
                                  const BenefitIcon = benefitIcon(b.title);
                                  return (
                                    <div key={i} className="flex items-start gap-2.5">
                                      <BenefitIcon
                                        className={`mt-1 h-3.5 w-3.5 shrink-0 ${
                                          isLocked ? "text-brand-ink-soft/50" : "text-brand-bronze-dark/70"
                                        }`}
                                        strokeWidth={1.6}
                                      />
                                      <div className="min-w-0 flex-1">
                                        <p
                                          className={`text-[13.5px] font-medium leading-[1.6] ${
                                            isLocked ? "text-brand-ink-soft" : "text-brand-charcoal"
                                          }`}
                                        >
                                          {b.title}
                                        </p>
                                        <p
                                          className={`mt-0.5 text-[12.5px] font-light leading-[1.85] ${
                                            isLocked ? "text-brand-ink-soft" : "text-brand-charcoal-light"
                                          }`}
                                        >
                                          {b.desc}
                                        </p>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              {/* 未达档等级：解锁进度 + 补录引导（直达录入表单） */}
                              {isLocked && (
                                <div className="mt-3 border-t border-brand-border/50 pt-3">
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
                                <div className="mt-3 border-t border-brand-border/50 pt-3">
                                  <div className="flex items-start gap-2.5">
                                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-brand-bronze-dark/70" strokeWidth={1.6} />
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
                          </m.div>
                        )}
                      </AnimatePresence>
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
