"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Camera, ChevronLeft, ChevronRight, Loader2, Lock, LogOut } from "lucide-react";
import { LoadingImage } from "@/components/ui/LoadingImage";
import { Spinner } from "@/components/ui/Spinner";
import { useAuth } from "@/hooks/useAuth";
import { useAccountBackHandler } from "@/components/website/AccountBackContext";
import { useToast } from "@/components/ui/Toast";
import { PasswordSection } from "@/components/website/account-sections/PasswordSection";
import { AddressSection } from "@/components/website/account-sections/AddressSection";
import { PhoneSection } from "@/components/website/account-sections/PhoneSection";
import { NicknameSection } from "@/components/website/account-sections/NicknameSection";
import { GenderSection } from "@/components/website/account-sections/GenderSection";
import { BirthdaySection } from "@/components/website/account-sections/BirthdaySection";
import { NotificationSection } from "@/components/website/account-sections/NotificationSection";
import { PanelShell } from "@/components/website/user-center/PanelShell";
import { fetchWithCsrf } from "@/lib/fetch-client";
import { uploadImage } from "@/lib/upload-client";
import type { User } from "@/components/auth/UserProvider";

/** 手机号打码：BFF 未返回时回退会话字段，避免在面板上展示完整号码；
 *  已是掩码则原样返回，非手机号格式（如微信占位号 wx_ 前缀）视为未绑定 */
function maskPhoneForDisplay(phone?: string | null): string | null {
  if (!phone) return null;
  if (/^\d{3}\*+\d{4}$/.test(phone)) return phone;
  if (!/^1[3-9]\d{9}$/.test(phone)) return null;
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

type OfficialStatus = "ok" | "unavailable" | "unauthorized" | "cached" | "unknown";

/** GET /api/account/profile 响应（本地快照 + 官方同步状态） */
interface AccountProfile {
  nickname: string | null;
  avatar: string | null;
  /** 性别：主站 gender claim；null/未同步 = 保密 */
  gender?: "male" | "female" | null;
  /** 打码手机号，如 138****1234；未绑定为 null */
  phone?: string | null;
  membershipLevel?: string | null;
  /** 主站账号创建时间（展示注册时长） */
  accountCreatedAt?: string | null;
  /** 生日（主站 userinfo birthday，ISO 字符串）；null = 未设置或尚无缓存 */
  birthday?: string | null;
  /** 是否已设置密码（主站 userinfo has_password）；null = 尚无缓存 */
  hasPassword?: boolean | null;
  /** 官方资料同步状态：ok=本次回源成功；cached=本地缓存；unavailable/unauthorized=暂不可用/需重新登录 */
  officialStatus?: OfficialStatus;
  /** 官方扩展字段最近一次成功同步时间 */
  officialSyncedAt?: string | null;
}

/** PATCH /api/account/profile 请求体（BFF 转发主站 userinfo，成功后回传同名结果） */
type ProfilePatchBody = {
  nickname?: string;
  avatar?: string;
  gender?: "male" | "female" | null;
  birthday?: string | null;
};

const LEVEL_PILL_STYLES: Record<string, string> = {
  REGULAR: "border-border bg-muted text-muted-foreground",
  SILVER: "border-border bg-card text-brand-ink-soft",
  GOLD: "border-brand-warning/30 bg-brand-warning/10 text-brand-bronze-dark",
  DIAMOND: "border-brand-azure/30 bg-brand-azure/10 text-brand-charcoal-light",
  ADVANCED: "border-brand-warning/30 bg-brand-warning/10 text-brand-bronze-dark",
};

const LEVEL_LABELS: Record<string, string> = {
  REGULAR: "普通会员",
  SILVER: "银卡会员",
  GOLD: "金卡会员",
  DIAMOND: "钻石会员",
  ADVANCED: "金卡会员",
};

function formatAccountDuration(createdAt?: string | null): string {
  if (!createdAt) return "";
  const start = new Date(createdAt);
  if (Number.isNaN(start.getTime())) return "";
  const days = Math.max(0, Math.floor((Date.now() - start.getTime()) / 86_400_000));
  if (days < 1) return "今日加入";
  if (days < 30) return `${days} 天`;
  const totalMonths = Math.floor(days / 30);
  if (totalMonths < 12) return `${totalMonths} 个月`;
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  return months > 0 ? `${years} 年 ${months} 个月` : `${years} 年`;
}

export type ProfileSubView =
  | "main"
  | "nickname"
  | "gender"
  | "birthday"
  | "address"
  | "phone"
  | "password"
  | "notifications";

interface AccountRootViewProps {
  user: User;
  active: boolean;
  subView: ProfileSubView;
  onSubViewChange: (view: ProfileSubView) => void;
  onRequestLogout: () => void;
  /** 点击会员等级标签：切换到会员中心 Tab */
  onNavigateVip?: () => void;
  /** 会话过期时的登录引导：由 AccountModal 统一处理（先关弹层再开 AuthModal，避免层级/焦点冲突） */
  onRequestLogin: () => void;
}

/**
 * 「个人信息」面板（排版对齐官网 ProfilePanel）：
 * 左对齐头像区（头像 + 昵称 + 点击更换头像）+ 行式信息列表
 * （昵称/性别/生日可编辑，绑定手机号可双向短信验证换绑，密码可设置/修改，收货地址可增删改）+ 移动端退出登录。
 * 昵称/头像/性别/生日经 BFF（/api/account/profile）转发主站修改；手机号经 BFF（/api/account/phone）
 * 转发主站 OAuth 换绑端点并同步本地副本（成功后官网撤销全部 OAuth 会话，需重新登录）；
 * 密码经 BFF（/api/user/password*）转发主站 OAuth 端点（成功后同需重新登录）；
 * 收货地址经 BFF 代理主站 OAuth 地址簿（单一数据源）。
 */
export function AccountRootView({
  user,
  active,
  subView,
  onSubViewChange,
  onRequestLogout,
  onNavigateVip,
  onRequestLogin,
}: AccountRootViewProps) {
  const { refresh } = useAuth();
  const toast = useToast();
  const reduceMotion = useReducedMotion();
  // 整面切换时保留主页面滚动位置，子页面从顶部开始
  const scrollRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef(0);
  const pendingScrollRef = useRef<number | null>(null);
  const changeSubView = useCallback(
    (view: ProfileSubView) => {
      const el = scrollRef.current;
      if (el) {
        if (view !== "main" && subView === "main") {
          mainScrollRef.current = el.scrollTop;
          pendingScrollRef.current = 0;
        } else if (view === "main" && subView !== "main") {
          pendingScrollRef.current = mainScrollRef.current;
        } else if (view !== "main" && subView !== view) {
          pendingScrollRef.current = 0;
        }
      }
      onSubViewChange(view);
    },
    [subView, onSubViewChange],
  );
  const fadeEnter = reduceMotion ? { duration: 0 } : { duration: 0.18, ease: "easeOut" as const };
  const fadeExit = reduceMotion ? { duration: 0 } : { duration: 0.1, ease: "easeIn" as const };

  // 本地资料快照：先毫秒级返回，官方扩展字段随后渐进同步
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState(false);
  const [officialLoading, setOfficialLoading] = useState(false);
  const [officialStatus, setOfficialStatus] = useState<OfficialStatus>("unknown");
  // 保存进行态（防重复提交）：avatar / nickname
  const [saving, setSaving] = useState<string | null>(null);
  // 保存互斥锁用 ref：state 闭包在连续事件里可能读到旧值，ref 才是可靠锁
  const savingRef = useRef(false);
  // 会话过期（BFF 返回 401）：本地 user 态未同步时的兜底引导
  const [sessionExpired, setSessionExpired] = useState(false);
  // 会话过期回调：引用必须稳定——子组件（密码/地址区块）把它作为 effect 依赖，
  // 内联箭头会导致其请求 effect 反复重建 → 重复拉取
  const handleSessionExpired = useCallback(() => setSessionExpired(true), []);

  // 密码变更成功后的本地覆盖（官网撤销会话后不再回源；hasPassword 立即展示为已设置）
  const [passwordOverride, setPasswordOverride] = useState<boolean | null>(null);
  // 换绑成功后的本地手机号覆盖（打码展示）：会话已被官网撤销，不再回源 userinfo
  //（回源会因 token 会话失效而降级 null，把已加载的生日/密码状态冲掉）
  const [phoneOverride, setPhoneOverride] = useState<string | null>(null);
  // 收货地址数量（行内展示 已设置/未设置；地址子视图增删改后回报）
  const [addressCount, setAddressCount] = useState<number | null>(null);
  const [addressCountLoading, setAddressCountLoading] = useState(true);
  // 子视图返回：头部返回键 / 系统返回手势 / 桌面返回按钮共用
  const handleSubViewBack = useCallback(() => {
    changeSubView("main");
    return true;
  }, [changeSubView]);
  useAccountBackHandler(active && subView !== "main" ? handleSubViewBack : null, active);
  // 生日被主站锁定但官网回源不可达（日期降级为 null）：行内展示「已锁定（日期暂不可见）」
  const [birthdayLockedHint, setBirthdayLockedHint] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  // 历史头像文件可能已被清理（avatars/ 30 天清理旧策略），加载失败时回退默认图
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  // 资料读请求序号：账号切换/连续重取时作废旧响应，避免写回串场
  const profileSeqRef = useRef(0);
  const loadedUserIdRef = useRef<string | null>(null);

  /** 渐进同步官方扩展资料（生日/密码状态/注册时间/头像）：失败保留本地缓存并暴露可重试状态 */
  const loadOfficialProfile = useCallback(async () => {
    const seq = ++profileSeqRef.current;
    setOfficialLoading(true);
    try {
      const res = await fetch("/api/account/profile?sync=1", { cache: "no-store" });
      if (seq !== profileSeqRef.current) return;
      if (res.status === 401) {
        setSessionExpired(true);
        setOfficialStatus("unauthorized");
        return;
      }
      if (!res.ok) throw new Error(`profile sync ${res.status}`);
      const data = (await res.json()) as AccountProfile;
      if (seq !== profileSeqRef.current) return;
      setProfile(data);
      setProfileError(false);
      setOfficialStatus(data.officialStatus ?? "unavailable");
    } catch {
      if (seq !== profileSeqRef.current) return;
      setOfficialStatus("unavailable");
    } finally {
      if (seq === profileSeqRef.current) setOfficialLoading(false);
    }
  }, []);

  /** 先读本地快照（毫秒级展示），再自动触发官方资料同步 */
  const loadProfile = useCallback(async (options?: { silent?: boolean }) => {
    const seq = ++profileSeqRef.current;
    if (!options?.silent) {
      setProfileLoading(true);
      // 不清 profileError：重试期间保留错误条并通过按钮 loading 反馈，成功后再清除
    }
    try {
      const res = await fetch("/api/account/profile", { cache: "no-store" });
      if (seq !== profileSeqRef.current) return;
      if (res.status === 401) {
        setSessionExpired(true);
        setProfileLoading(false);
        return;
      }
      if (!res.ok) throw new Error(`profile ${res.status}`);
      const data = (await res.json()) as AccountProfile;
      if (seq !== profileSeqRef.current) return;
      setProfile(data);
      setProfileError(false);
      setProfileLoading(false);
      setOfficialStatus(data.officialStatus ?? "unknown");
      void loadOfficialProfile();
    } catch {
      if (seq !== profileSeqRef.current) return;
      setProfileLoading(false);
      setProfileError(true);
    }
  }, [loadOfficialProfile]);

  /** 密码变更成功：官网已撤销全部 OAuth 会话（含本站），本地展示已设置并提示重新登录 */
  const handlePasswordUpdated = useCallback(() => {
    setPasswordOverride(true);
    toast.success("密码已更新，请重新登录");
    setSessionExpired(true);
    changeSubView("main");
  }, [toast, changeSubView]);

  /** 手机号换绑成功：官网已撤销全部 OAuth 会话（含本站），本地立即展示新号并提示重新登录 */
  const handlePhoneUpdated = useCallback((newPhone: string) => {
    setPhoneOverride(maskPhoneForDisplay(newPhone));
    toast.success("手机号已更新，请重新登录");
    setSessionExpired(true);
    changeSubView("main");
  }, [toast, changeSubView]);

  useEffect(() => {
    if (!active) return;
    const switchedUser = loadedUserIdRef.current !== user.id;
    if (switchedUser) {
      loadedUserIdRef.current = user.id;
      setProfile(null);
      setProfileError(false);
      setOfficialStatus("unknown");
      setOfficialLoading(false);
      setSessionExpired(false);
    }
    void loadProfile({ silent: !switchedUser });
  }, [active, user.id, loadProfile]);

  useEffect(() => {
    if (!active) return;
    const refreshOnVisible = () => {
      if (document.visibilityState === "visible") void loadProfile({ silent: true });
    };
    const refreshOnOnline = () => void loadProfile({ silent: true });
    document.addEventListener("visibilitychange", refreshOnVisible);
    window.addEventListener("online", refreshOnOnline);
    return () => {
      document.removeEventListener("visibilitychange", refreshOnVisible);
      window.removeEventListener("online", refreshOnOnline);
    };
  }, [active, loadProfile]);

  useEffect(() => {
    if (
      profile?.membershipLevel &&
      user.membershipLevel &&
      profile.membershipLevel !== user.membershipLevel
    ) {
      void refresh();
    }
  }, [profile?.membershipLevel, user.membershipLevel, refresh]);

  // 账号切换：清理上一账号的本地展示覆盖
  useEffect(() => {
    setPasswordOverride(null);
    setPhoneOverride(null);
    setBirthdayLockedHint(false);
  }, [user.id]);

  // 「收货地址」行状态：挂载时轻量拉取一次数量（地址簿很小）；展开区增删改后回报最新数量
  useEffect(() => {
    let cancelled = false;
    setAddressCount(null);
    setAddressCountLoading(true);
    fetch("/api/account/addresses", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        const list = (data as { data?: { addresses?: unknown[] } } | null)?.data?.addresses;
        if (Array.isArray(list)) setAddressCount(list.length);
      })
      .catch(() => { /* 静默：行内显示 —，展开区自带错误态与重试 */ })
      .finally(() => {
        if (!cancelled) setAddressCountLoading(false);
      });
    return () => { cancelled = true; };
  }, [user.id]);

  /** PATCH /api/account/profile 的请求本体（不含互斥锁）；成功后刷新会话用户态 */
  const requestProfilePatch = async (
    body: ProfilePatchBody
  ): Promise<{ ok: boolean; errorCode?: string }> => {
    try {
      const res = await fetchWithCsrf("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        setSessionExpired(true);
        toast.error("登录状态已过期，请重新登录");
        return { ok: false };
      }
      if (!res.ok) {
        // 透传服务端可读原因（如生日已锁定 birthday_locked / 校验失败），否则回退通用文案
        const errBody = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
        toast.error(errBody?.message || "保存未成功，请稍后再试");
        return { ok: false, errorCode: errBody?.error };
      }
      const data = (await res.json().catch(() => null)) as Partial<AccountProfile> | null;
      // 合并而非替换：PATCH 只回传被修改的字段（昵称/头像/性别/生日），
      // 替换会把 phone/membershipLevel 等读接口字段清掉
      if (data) {
        setProfile((prev) => (prev ? { ...prev, ...data } : prev));
      }
      toast.success("已保存");
      // 同步 UserProvider 会话用户态（昵称/头像/性别全站可见）
      await refresh();
      if (!profile) void loadProfile({ silent: true });
      return { ok: true };
    } catch {
      toast.error("网络异常，保存未成功");
      return { ok: false };
    }
  };

  /** 带互斥锁的保存入口（ref 锁：state 闭包在连续事件里可能读到旧值） */
  const patchProfile = async (
    body: ProfilePatchBody,
    field: string
  ): Promise<{ ok: boolean; errorCode?: string }> => {
    if (savingRef.current) return { ok: false };
    savingRef.current = true;
    setSaving(field);
    try {
      return await requestProfilePatch(body);
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || savingRef.current) return;
    // 上传与 PATCH 同一把锁、同一个 saving 态：避免上传完成到 PATCH 之间出现空窗
    savingRef.current = true;
    setSaving("avatar");
    try {
      const url = await uploadImage(file, file.name || "avatar.jpg", { kind: "avatar" });
      await requestProfilePatch({ avatar: url });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "头像上传未成功，请稍后再试");
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  };

  // 空串（历史脏数据/无昵称）同样回退，避免面板标题显示空白
  const displayName = profile?.nickname || user.name || "朋友";
  // 空串同样回退到会话字段（?? 不跳过 ""，主站清除头像时避免展示破图）
  const displayAvatar = profile?.avatar || user.avatar || null;
  // 头像 URL 失效（历史文件被清理/远端 404）时回退默认图，避免展示破图
  const avatarSrc = displayAvatar || "/images/default-avatar.png";
  const hasCustomAvatar = Boolean(displayAvatar) && !avatarLoadError;
  const avatarInitial = Array.from(displayName.trim())[0] ?? "友";
  useEffect(() => {
    setAvatarLoadError(false);
  }, [displayAvatar]);
  // 性别：BFF 资料优先（含主站 claim）；资料未加载/字段缺失（undefined）时回退会话字段，null = 保密
  const genderValue = profile?.gender !== undefined ? profile.gender ?? null : user.gender ?? null;
  const genderLabel = genderValue === "male" ? "男" : genderValue === "female" ? "女" : "保密";
  const saveNickname = async (nickname: string) => {
    if (nickname === (profile?.nickname || user.name || "")) {
      changeSubView("main");
      return;
    }
    const result = await patchProfile({ nickname }, "nickname");
    if (result.ok) changeSubView("main");
  };

  /** 性别：三态（男/女/保密，null=保密） */
  const saveGender = async (value: "male" | "female" | null) => {
    if (value === genderValue) {
      changeSubView("main");
      return;
    }
    const result = await patchProfile({ gender: value }, "gender");
    if (result.ok) changeSubView("main");
  };

  /** 生日：仅未设置时可设置（主站设置后锁定，失败原因由 BFF 透传 toast） */
  const saveBirthday = async (birthday: string) => {
    const result = await patchProfile({ birthday }, "birthday");
    if (result.ok) {
      setBirthdayLockedHint(false);
      changeSubView("main");
    } else {
      if (result.errorCode === "birthday_locked") {
        setBirthdayLockedHint(true);
      }
      void loadProfile();
    }
  };
  // 手机号：换绑后的本地覆盖优先；否则 BFF 打码返回；回退会话字段时同样打码（会话里的 phoneNumber 是完整号码）
  const phoneLabel =
    phoneOverride ||
    maskPhoneForDisplay(profile?.phone || user.phone) ||
    (profileLoading ? "加载中..." : "未绑定");
  const officialCacheAvailable = Boolean(profile?.officialSyncedAt);
  const officialFieldsKnown = officialStatus === "ok" || officialCacheAvailable;
  const officialFieldsLoading =
    profileLoading ||
    (!officialCacheAvailable &&
      (officialLoading || (officialStatus === "unknown" && !profileError)));
  const officialFieldsUnavailable = !officialFieldsKnown && !officialFieldsLoading;
  const officialUnavailableText =
    officialStatus === "unauthorized" ? "请重新登录" : "暂时无法获取";
  const effectiveMembershipLevel = profile?.membershipLevel ?? user.membershipLevel ?? "";
  const durationLabel =
    saving === "avatar"
      ? "上传中..."
      : profile?.accountCreatedAt
        ? formatAccountDuration(profile.accountCreatedAt)
        : profileError
          ? "加载失败"
          : officialFieldsLoading
            ? "加载中..."
            : officialFieldsUnavailable
              ? officialUnavailableText
              : "暂无数据";
  // 密码：已设置/未设置；官方资料加载中/失败时明确区分，不再用 — 混淆未知与未设置
  const passwordLabel =
    passwordOverride === true
      ? "已设置"
      : typeof profile?.hasPassword === "boolean"
        ? profile.hasPassword
          ? "已设置"
          : "未设置"
        : profileError
          ? "加载失败"
          : officialFieldsLoading
            ? "加载中..."
            : officialFieldsUnavailable
              ? officialUnavailableText
              : "暂不可用";
  // 收货地址：挂载时轻量拉一次数量（地址簿很小）；展开区增删改后会回报最新数量
  const addressLabel = addressCountLoading
    ? "加载中..."
    : addressCount === null
      ? "—"
      : addressCount > 0
        ? "已设置"
        : "未设置";

  const subViewTitle =
    subView === "address"
      ? "收货地址"
      : subView === "phone"
        ? "绑定手机号"
        : subView === "password"
          ? "密码"
          : subView === "nickname"
            ? "昵称"
            : subView === "gender"
              ? "性别"
              : subView === "birthday"
                ? "生日"
                : subView === "notifications"
                  ? "通知设置"
                  : "个人信息";
  const birthdayDisplay = profile?.birthday
    ? profile.birthday.slice(0, 10)
    : birthdayLockedHint
      ? "日期暂不可见"
      : profileError
        ? "加载失败"
        : officialFieldsLoading
          ? "加载中..."
          : officialFieldsUnavailable
            ? officialUnavailableText
            : "未设置";
  const birthdayLocked = Boolean(profile?.birthday) || birthdayLockedHint;
  const subViewBackRow = (
    <div className="mb-4 hidden items-center md:flex">
      <button
        type="button"
        onClick={() => changeSubView("main")}
        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand-border/70 bg-brand-surface/70 px-3.5 text-[12px] font-normal text-brand-ink-soft transition-colors hover:border-brand-charcoal/20 hover:text-brand-charcoal cursor-pointer"
      >
        <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
        返回个人信息
      </button>
    </div>
  );

  return (
    <PanelShell title={subViewTitle} scrollRef={scrollRef}>
        {/* 会话过期（BFF 401）：本地 user 态未同步时的兜底引导 */}
        {sessionExpired && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-brand-warning/30 bg-brand-warning/10 px-4 py-3 text-[12px] text-brand-bronze-dark"
          >
            <span>登录状态已过期，资料信息可能不是最新</span>
            <button
              type="button"
              onClick={onRequestLogin}
              className="shrink-0 h-7 px-3 rounded-full border border-brand-warning/30 bg-card/70 text-[12px] hover:bg-card transition-colors cursor-pointer"
            >
              重新登录
            </button>
          </div>
        )}
        {!sessionExpired && profileError && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-brand-warning/30 bg-brand-warning/10 px-4 py-3 text-[12px] text-brand-bronze-dark"
          >
            <span>个人资料加载失败，请重试</span>
            <button
              type="button"
              onClick={() => void loadProfile()}
              disabled={profileLoading}
              aria-busy={profileLoading || undefined}
              className="inline-flex shrink-0 items-center gap-1 h-7 px-3 rounded-full border border-brand-warning/30 bg-card/70 text-[12px] hover:bg-card transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-60"
            >
              {profileLoading && <Spinner size="xs" className="text-brand-bronze-dark/70" />}
              {profileLoading ? "重试中..." : "重试"}
            </button>
          </div>
        )}
        {!sessionExpired && !profileError && officialStatus === "unauthorized" && !officialLoading && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-brand-warning/30 bg-brand-warning/10 px-4 py-3 text-[12px] text-brand-bronze-dark"
          >
            <span>主站登录状态已失效，部分资料可能不是最新</span>
            <button
              type="button"
              onClick={onRequestLogin}
              className="shrink-0 h-7 px-3 rounded-full border border-brand-warning/30 bg-card/70 text-[12px] hover:bg-card transition-colors cursor-pointer"
            >
              重新登录
            </button>
          </div>
        )}
        {!sessionExpired && !profileError && officialStatus === "unavailable" && (
          <div
            role="status"
            className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-brand-border/70 bg-brand-surface-warm/60 px-4 py-3 text-[12px] text-brand-ink-soft"
          >
            <span>
              {officialCacheAvailable
                ? "部分资料暂时无法同步，当前展示的是缓存"
                : "部分资料暂时无法获取"}
            </span>
            <button
              type="button"
              onClick={() => void loadOfficialProfile()}
              disabled={officialLoading}
              className="inline-flex shrink-0 items-center gap-1 h-7 px-3 rounded-full border border-brand-border/70 bg-card/70 text-[12px] text-brand-charcoal hover:bg-card transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-60"
            >
              {officialLoading && <Spinner size="xs" className="text-brand-bronze-dark/70" />}
              {officialLoading ? "重试中..." : "重试"}
            </button>
          </div>
        )}

        <AnimatePresence
          mode="wait"
          initial={false}
          onExitComplete={() => {
            if (pendingScrollRef.current !== null) {
              if (scrollRef.current) scrollRef.current.scrollTop = pendingScrollRef.current;
              pendingScrollRef.current = null;
            }
          }}
        >
        {subView !== "main" ? (
          <motion.div
            key={`subview-${subView}`}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1, transition: fadeEnter }}
            exit={{ opacity: 0, transition: fadeExit }}
          >
            {subViewBackRow}
            {subView === "nickname" && (
              <NicknameSection
                currentNickname={profile?.nickname || user.name || ""}
                saving={saving === "nickname"}
                onSave={saveNickname}
                onCancel={() => changeSubView("main")}
              />
            )}
            {subView === "gender" && (
              <GenderSection
                value={genderValue}
                saving={saving === "gender"}
                onSave={saveGender}
                onCancel={() => changeSubView("main")}
              />
            )}
            {subView === "birthday" && (
              <BirthdaySection
                initialDate={profile?.birthday ? profile.birthday.slice(0, 10) : null}
                locked={birthdayLocked}
                lockedDisplay={birthdayDisplay}
                saving={saving === "birthday"}
                onSave={saveBirthday}
                onCancel={() => changeSubView("main")}
              />
            )}
            {subView === "address" && (
              <AddressSection
                onSessionExpired={handleSessionExpired}
                onCountChange={(count) => {
                  setAddressCount(count);
                  setAddressCountLoading(false);
                }}
              />
            )}
            {subView === "phone" && (
              <PhoneSection
                hasRealPhone={phoneLabel !== "未绑定"}
                onUpdated={handlePhoneUpdated}
                onSessionExpired={handleSessionExpired}
                onCancel={() => changeSubView("main")}
              />
            )}
            {subView === "password" && (
              <PasswordSection
                hasPassword={passwordOverride === true ? true : profile?.hasPassword}
                onUpdated={handlePasswordUpdated}
                onSessionExpired={handleSessionExpired}
                onCancel={() => changeSubView("main")}
              />
            )}
            {subView === "notifications" && (
              <NotificationSection
                onSessionExpired={handleSessionExpired}
                onCancel={() => changeSubView("main")}
              />
            )}
          </motion.div>
        ) : (
        <motion.div
          key="profile-view"
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1, transition: fadeEnter }}
          exit={{ opacity: 0, transition: fadeExit }}
        >
        {/* 头像区域：点击更换头像（上传 OSS 后 PATCH 主站资料） */}
        <div className="mb-4 flex items-center gap-4 md:mb-5 md:gap-6">
          <div className="group relative shrink-0">
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              disabled={saving !== null}
              aria-label="更换头像"
              className="relative flex h-[68px] w-[68px] items-center justify-center rounded-full border border-white/85 bg-white/70 p-[2px] shadow-[0_2px_6px_rgba(23,62,85,0.09)] transition-transform group-hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2 motion-reduce:transform-none md:h-20 md:w-20 cursor-pointer disabled:cursor-wait"
            >
              <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[linear-gradient(135deg,#F4EBDF_0%,#E9DDCB_100%)]">
                {hasCustomAvatar ? (
                  <LoadingImage
                    src={avatarSrc}
                    alt=""
                    fill
                    unoptimized
                    skeletonClassName="bg-transparent"
                    spinnerClassName="text-brand-bronze-dark/70"
                    onError={() => setAvatarLoadError(true)}
                    className="object-cover"
                  />
                ) : (
                  <span className="select-none text-[26px] font-medium leading-none text-brand-charcoal/75 md:text-[30px]">
                    {avatarInitial}
                  </span>
                )}
                <span className="absolute inset-0 flex items-center justify-center rounded-full bg-transparent transition-colors group-hover:bg-black/20 group-focus-visible:bg-black/20 motion-reduce:transition-none">
                  {saving === "avatar" && (
                    <Loader2 className="h-5 w-5 animate-spin text-white" />
                  )}
                </span>
              </span>
            </button>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*,.heic,.heif,.avif"
              className="hidden"
              onChange={handleAvatarChange}
            />
            {saving !== "avatar" && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] border-white bg-brand-charcoal/85 text-white shadow-[0_1px_2px_rgba(23,62,85,0.14)]"
              >
                <Camera className="h-2.5 w-2.5" strokeWidth={1.8} />
              </span>
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[16px] font-medium leading-snug tracking-[0.01em] text-brand-charcoal">{displayName}</p>
              <button
                type="button"
                onClick={() => onNavigateVip?.()}
                title="前往会员中心"
                aria-label={`${LEVEL_LABELS[effectiveMembershipLevel] ?? "普通会员"}，前往会员中心`}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10.5px] font-normal tracking-[0.02em] transition-[filter,transform] hover:brightness-[0.97] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/20 ${
                  LEVEL_PILL_STYLES[effectiveMembershipLevel || "REGULAR"] ?? LEVEL_PILL_STYLES.REGULAR
                }`}
              >
                {LEVEL_LABELS[effectiveMembershipLevel] ?? "普通会员"}
                <ChevronRight className="h-3 w-3 opacity-55" strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 text-[12px] font-light tracking-[0.01em] text-brand-ink-soft">
              注册时长
              <span className="ml-1.5 inline-flex items-center gap-1 font-normal text-brand-charcoal">
                {durationLabel === "加载中..." && (
                  <Spinner size="xs" className="text-brand-bronze-dark/70" />
                )}
                {durationLabel}
              </span>
            </p>
          </div>
        </div>

        {/* 信息分组卡片：与收货地址页一致的暖色圆角卡风格 */}
        <div className="space-y-4">
          <section>
            <h3 className="mb-2 px-4 text-[12.5px] font-normal tracking-[0.02em] text-brand-ink-soft">
              基本资料
            </h3>
            <div className="flex flex-col gap-0.5 rounded-[24px] bg-brand-surface-warm/70 p-1">
          {/* 昵称 */}
          <div className="group rounded-[18px] transition-colors">
            <button
              type="button"
              onClick={() => changeSubView("nickname")}
              className="flex w-full items-center justify-between gap-3 rounded-[18px] px-3 py-3.5 text-left transition-colors hover:bg-white/45 active:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3 md:gap-6">
                <div className="w-[4.5rem] shrink-0 md:w-20">
                  <p className="text-left text-[13.5px] font-light tracking-[0.02em] text-brand-ink-soft">昵称</p>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-brand-charcoal">{displayName}</p>
                </div>
              </div>
              <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft/75 transition-colors group-hover:border-brand-charcoal/35 group-hover:text-brand-charcoal">
                <ChevronRight className="size-3.5" strokeWidth={1.8} />
              </span>
            </button>
          </div>

          {/* 性别 */}
          <div className="group rounded-[18px] transition-colors">
            <button
              type="button"
              onClick={() => changeSubView("gender")}
              className="flex w-full items-center justify-between gap-3 rounded-[18px] px-3 py-3.5 text-left transition-colors hover:bg-white/45 active:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3 md:gap-6">
                <div className="w-[4.5rem] shrink-0 md:w-20">
                  <p className="text-left text-[13.5px] font-light tracking-[0.02em] text-brand-ink-soft">性别</p>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-brand-charcoal">{genderLabel}</p>
                </div>
              </div>
              <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft/75 transition-colors group-hover:border-brand-charcoal/35 group-hover:text-brand-charcoal">
                <ChevronRight className="size-3.5" strokeWidth={1.8} />
              </span>
            </button>
          </div>

          {/* 生日 */}
          <div className="group rounded-[18px] transition-colors">
            <button
              type="button"
              onClick={() => changeSubView("birthday")}
              className="flex w-full items-center justify-between gap-3 rounded-[18px] px-3 py-3.5 text-left transition-colors hover:bg-white/45 active:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3 md:gap-6">
                <div className="w-[4.5rem] shrink-0 md:w-20">
                  <p className="text-left text-[13.5px] font-light tracking-[0.02em] text-brand-ink-soft">生日</p>
                </div>
                <div className="flex min-w-0 items-center gap-1.5">
                  {birthdayLocked && (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-brand-ink-soft/70" strokeWidth={1.6} />
                  )}
                  <p className="inline-flex items-center gap-1 truncate text-[14px] font-medium text-brand-charcoal">
                    {birthdayDisplay === "加载中..." && (
                      <Spinner size="xs" className="text-brand-bronze-dark/70" />
                    )}
                    {birthdayDisplay}
                  </p>
                </div>
              </div>
              <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft/75 transition-colors group-hover:border-brand-charcoal/35 group-hover:text-brand-charcoal">
                <ChevronRight className="size-3.5" strokeWidth={1.8} />
              </span>
            </button>
          </div>

            </div>
          </section>

          <section>
            <h3 className="mb-2 px-4 text-[12.5px] font-normal tracking-[0.02em] text-brand-ink-soft">
              账号安全
            </h3>
            <div className="flex flex-col gap-0.5 rounded-[24px] bg-brand-surface-warm/70 p-1">
          {/* 绑定手机号：进入独立子视图换绑（双向短信验证，成功后需重新登录） */}
          <div className="group rounded-[18px] transition-colors">
            <button
              type="button"
              onClick={() => changeSubView("phone")}
              className="flex w-full items-center justify-between gap-3 rounded-[18px] px-3 py-3.5 text-left transition-colors hover:bg-white/45 active:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3 md:gap-6">
                <div className="w-[4.5rem] shrink-0 md:w-20">
                  <p className="text-left text-[13.5px] font-light tracking-[0.02em] text-brand-ink-soft">绑定手机号</p>
                </div>
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1 truncate text-[14px] font-medium text-brand-charcoal">
                    {phoneLabel === "加载中..." && (
                      <Spinner size="xs" className="text-brand-bronze-dark/70" />
                    )}
                    {phoneLabel}
                  </p>
                </div>
              </div>
              <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft/75 transition-colors group-hover:border-brand-charcoal/35 group-hover:text-brand-charcoal">
                <ChevronRight className="size-3.5" strokeWidth={1.8} />
              </span>
            </button>
          </div>

          {/* 密码：进入独立子视图修改/首次设置 */}
          <div className="group rounded-[18px] transition-colors">
            <button
              type="button"
              onClick={() => changeSubView("password")}
              className="flex w-full items-center justify-between gap-3 rounded-[18px] px-3 py-3.5 text-left transition-colors hover:bg-white/45 active:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3 md:gap-6">
                <div className="w-[4.5rem] shrink-0 md:w-20">
                  <p className="text-left text-[13.5px] font-light tracking-[0.02em] text-brand-ink-soft">密码</p>
                </div>
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1 truncate text-[14px] font-medium text-brand-charcoal">
                    {passwordLabel === "加载中..." && (
                      <Spinner size="xs" className="text-brand-bronze-dark/70" />
                    )}
                    {passwordLabel}
                  </p>
                </div>
              </div>
              <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft/75 transition-colors group-hover:border-brand-charcoal/35 group-hover:text-brand-charcoal">
                <ChevronRight className="size-3.5" strokeWidth={1.8} />
              </span>
            </button>
          </div>

            </div>
          </section>

          <section>
            <h3 className="mb-2 px-4 text-[12.5px] font-normal tracking-[0.02em] text-brand-ink-soft">
              通知设置
            </h3>
            <div className="flex flex-col gap-0.5 rounded-[24px] bg-brand-surface-warm/70 p-1">
              <div className="group rounded-[18px] transition-colors">
                <button
                  type="button"
                  onClick={() => changeSubView("notifications")}
                  className="flex w-full items-center justify-between gap-3 rounded-[18px] px-3 py-3.5 text-left transition-colors hover:bg-white/45 active:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-3 md:gap-6">
                    <div className="w-[4.5rem] shrink-0 md:w-20">
                      <p className="text-left text-[13.5px] font-light tracking-[0.02em] text-brand-ink-soft">通知偏好</p>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-medium text-brand-charcoal">2 项服务通知</p>
                    </div>
                  </div>
                  <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft/75 transition-colors group-hover:border-brand-charcoal/35 group-hover:text-brand-charcoal">
                    <ChevronRight className="size-3.5" strokeWidth={1.8} />
                  </span>
                </button>
              </div>
            </div>
          </section>

          <section>
            <h3 className="mb-2 px-4 text-[12.5px] font-normal tracking-[0.02em] text-brand-ink-soft">
              收货信息
            </h3>
            <div className="flex flex-col gap-0.5 rounded-[24px] bg-brand-surface-warm/70 p-1">
          {/* 收货地址：进入独立子视图管理（整面淡出/淡入） */}
          <div className="group rounded-[18px] transition-colors">
            <button
              type="button"
              onClick={() => changeSubView("address")}
              className="flex w-full items-center justify-between gap-3 rounded-[18px] px-3 py-3.5 text-left transition-colors hover:bg-white/45 active:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3 md:gap-6">
                <div className="w-[4.5rem] shrink-0 md:w-20">
                  <p className="text-left text-[13.5px] font-light tracking-[0.02em] text-brand-ink-soft">收货地址</p>
                </div>
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1 truncate text-[14px] font-medium text-brand-charcoal">
                    {addressCountLoading && (
                      <Spinner size="xs" className="text-brand-bronze-dark/70" />
                    )}
                    {addressLabel}
                  </p>
                </div>
              </div>
              <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft/75 transition-colors group-hover:border-brand-charcoal/35 group-hover:text-brand-charcoal">
                <ChevronRight className="size-3.5" strokeWidth={1.8} />
              </span>
            </button>
          </div>
            </div>
          </section>
        </div>

        {/* 移动端退出登录（桌面端在用户中心侧边栏）；上下留白均为 24px（含 PanelShell 底部 pb-3） */}
        <div className="mt-6 pb-3 md:hidden">
          <button
            type="button"
            onClick={onRequestLogout}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-full text-[13.5px] font-normal tracking-[0.02em] text-brand-ink-soft transition-colors hover:bg-brand-surface-warm/55 hover:text-brand-charcoal active:bg-brand-surface-warm/70 cursor-pointer"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.6} />
            退出登录
          </button>
        </div>
        </motion.div>
        )}
        </AnimatePresence>
    </PanelShell>
  );
}
