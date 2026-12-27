"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    AlertCircle,
    Clock,
    Loader2,
    RotateCcw,
    Settings,
    Smartphone,
    User as UserIcon,
} from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { parseAdminErrorResponse } from "@/lib/admin-error";
import { useToast } from "@/components/ui/Toast";
import { AdminModal } from "@/components/ui/AdminModal";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Input } from "@/components/ui/Input";
import { isDisabledUser } from "@/lib/permissions";

interface UserDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    userId: string | null;
    onUpdate?: () => void;
}

interface SessionSummary {
    createdAt: string;
    deviceType?: string | null;
    province?: string | null;
    completedAt?: string | null;
}

interface UsageSummary {
    level: string | null;
    totalUsed: number;
    todayUsed: number;
    quota: {
        lifetimeLimit: number | null;
        dailyLimit: number | null;
        unlimited: boolean;
    };
    remaining: number | null;
    lifetimeRemaining: number | null;
    dailyRemaining: number | null;
}

interface UserDetail {
    id: string;
    email: string;
    phoneNumber?: string;
    name: string | null;
    role: string;
    previousRole?: string | null;
    localDisabled?: boolean;
    mainStatusDisabled?: boolean;
    membershipLevel?: string | null;
    totalSpent?: number;
    dailyTestLimit: number;
    dailyTestLimitCustomized?: boolean;
    createdAt: string;
    advisorSessions: SessionSummary[];
    _count?: {
        advisorSessions?: number;
    };
    usage?: UsageSummary | null;
}

const ROLE_LABELS: Record<string, string> = {
    super_admin: "超级管理员",
    admin: "管理员",
    user: "普通用户",
    disabled: "已禁用",
};

const LEVEL_LABELS: Record<string, string> = {
    REGULAR: "普通会员",
    SILVER: "银卡会员",
    GOLD: "金卡会员",
    DIAMOND: "钻石会员",
    ADVANCED: "金卡会员（历史）",
};

function formatDateTime(value: string) {
    return new Date(value).toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function describeEffectiveQuota(user: UserDetail): string {
    const usage = user.usage;
    if (usage) {
        if (usage.remaining === null && usage.quota.lifetimeLimit === null && usage.quota.dailyLimit === null) {
            return "不限次";
        }
        const parts: string[] = [];
        if (usage.quota.dailyLimit !== null) parts.push(`每日 ${usage.quota.dailyLimit} 次`);
        if (usage.quota.lifetimeLimit !== null) {
            parts.push(`累计 ${usage.quota.lifetimeLimit} 次（${usage.quota.unlimited ? "不限累计" : "终身总量"}）`);
        } else if (!usage.quota.unlimited && user.dailyTestLimitCustomized) {
            parts.push("已解除终身总量限制");
        }
        if (usage.quota.unlimited && usage.quota.lifetimeLimit === null) parts.push("总量不限");
        return parts.join(" · ") || "—";
    }
    if (user.dailyTestLimitCustomized) return `管理员自定义每日 ${user.dailyTestLimit} 次`;
    return "按会员等级默认额度";
}

function isQuotaCustomized(user: UserDetail): boolean {
    return user.dailyTestLimitCustomized === true;
}

export function UserDetailModal({
    isOpen,
    onClose,
    userId,
    onUpdate,
}: UserDetailModalProps) {
    const [user, setUser] = useState<UserDetail | null>(null);
    const [loading, setLoading] = useState(false);
    const [fetchError, setFetchError] = useState("");
    const [editingLimit, setEditingLimit] = useState(false);
    const [limitInput, setLimitInput] = useState("10");
    const [limitError, setLimitError] = useState("");
    const [saving, setSaving] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
    const [showResetConfirm, setShowResetConfirm] = useState(false);
    const toast = useToast();
    const abortRef = useRef<AbortController | null>(null);

    const currentLimitText = user ? String(user.dailyTestLimit ?? 10) : "10";
    const limitDirty = editingLimit && limitInput.trim() !== currentLimitText;

    const fetchUserDetails = useCallback(() => {
        if (!userId) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setLoading(true);
        setFetchError("");
        adminFetch(`/api/admin/users/${userId}`, { signal: controller.signal })
            .then(async (res) => {
                if (!res.ok) {
                    const message =
                        res.status === 404
                            ? "用户不存在或已删除"
                            : await parseAdminErrorResponse(res, "加载用户详情失败，请稍后重试");
                    throw new Error(message);
                }
                return res.json();
            })
            .then((data: UserDetail) => {
                setUser(data);
                setLimitInput(String(data.dailyTestLimit ?? 10));
                setEditingLimit(false);
                setLimitError("");
            })
            .catch((error) => {
                if (error instanceof Error && error.name === "AbortError") return;
                setUser(null);
                setFetchError(error instanceof Error ? error.message : "加载用户详情失败，请稍后重试");
            })
            .finally(() => {
                if (abortRef.current === controller) abortRef.current = null;
                setLoading(false);
            });
    }, [userId]);

    useEffect(() => {
        if (isOpen && userId) {
            fetchUserDetails();
        } else {
            abortRef.current?.abort();
            abortRef.current = null;
            setUser(null);
            setFetchError("");
            setEditingLimit(false);
            setLimitError("");
            setShowUnsavedConfirm(false);
            setShowResetConfirm(false);
        }
        return () => abortRef.current?.abort();
    }, [isOpen, userId, fetchUserDetails]);

    const handleSaveLimit = async () => {
        if (!user || saving) return;
        const trimmed = limitInput.trim();
        if (!/^\d+$/.test(trimmed)) {
            setLimitError("请输入 0-9999 的整数");
            return;
        }
        const next = Number(trimmed);
        if (!Number.isInteger(next) || next < 0 || next > 9999) {
            setLimitError("请输入 0-9999 的整数");
            return;
        }
        setLimitError("");
        setSaving(true);
        try {
            const res = await adminFetch(`/api/admin/users/${user.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ dailyTestLimit: next }),
            });
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "保存失败"));
            }
            const updated = await res.json();
            setUser((prev) =>
                prev
                    ? {
                        ...prev,
                        dailyTestLimit: updated.dailyTestLimit,
                        dailyTestLimitCustomized: updated.dailyTestLimitCustomized,
                        role: updated.role ?? prev.role,
                        localDisabled: updated.localDisabled ?? prev.localDisabled,
                        mainStatusDisabled: updated.mainStatusDisabled ?? prev.mainStatusDisabled,
                    }
                    : prev,
            );
            setEditingLimit(false);
            toast.success("每日测试额度已更新");
            onUpdate?.();
            fetchUserDetails();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "保存失败");
        } finally {
            setSaving(false);
        }
    };

    const handleResetLimit = async () => {
        if (!user || resetting) return;
        setShowResetConfirm(false);
        setResetting(true);
        try {
            const res = await adminFetch(`/api/admin/users/${user.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ resetDailyTestLimit: true }),
            });
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "恢复默认额度失败"));
            }
            const updated = await res.json();
            setUser((prev) =>
                prev
                    ? {
                        ...prev,
                        dailyTestLimit: updated.dailyTestLimit,
                        dailyTestLimitCustomized: updated.dailyTestLimitCustomized,
                    }
                    : prev,
            );
            setLimitInput(String(updated.dailyTestLimit ?? 10));
            setEditingLimit(false);
            setLimitError("");
            toast.success("已恢复会员默认额度");
            onUpdate?.();
            fetchUserDetails();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "恢复默认额度失败");
        } finally {
            setResetting(false);
        }
    };

    const handleClose = useCallback(() => {
        if (limitDirty) {
            setShowUnsavedConfirm(true);
            return;
        }
        onClose();
    }, [limitDirty, onClose]);

    const disabledBadge = (() => {
        if (!user) return null;
        if (user.mainStatusDisabled) return { label: "主站封禁", variant: "danger" as const };
        if (user.localDisabled) return { label: "子站禁用", variant: "danger" as const };
        if (isDisabledUser(user.role)) return { label: "已禁用", variant: "danger" as const };
        return { label: "活跃", variant: "success" as const };
    })();

    return (
        <>
            <AdminModal
                isOpen={isOpen}
                onClose={handleClose}
                title="用户详情"
                titleId="user-detail-modal-title"
                subtitle={user?.email || user?.phoneNumber || undefined}
                maxWidth="lg"
                disabled={saving || resetting}
                headerIcon={
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-primary/10 text-brand-primary">
                        <UserIcon className="h-5 w-5" />
                    </div>
                }
            >
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-12">
                        <Loader2 className="h-7 w-7 animate-spin text-brand-primary" />
                        <p className="mt-3 text-sm text-muted-foreground">
                            正在加载用户详情...
                        </p>
                    </div>
                ) : fetchError ? (
                    <Empty
                        title="加载用户详情失败"
                        description={fetchError}
                        className="py-10"
                        action={
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={fetchUserDetails}
                            >
                                重试
                            </Button>
                        }
                    />
                ) : !user ? (
                    <Empty title="用户不存在" className="py-10" />
                ) : (
                    <div className="space-y-5">
                        <div className="rounded-xl border border-border/80 bg-brand-charcoal/[0.02] p-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <h2 className="truncate text-lg font-semibold text-foreground">
                                        {user.name || "未命名用户"}
                                    </h2>
                                    <p className="mt-1 truncate text-sm text-muted-foreground">
                                        {user.email || user.phoneNumber || "未绑定联系方式"}
                                    </p>
                                </div>
                                {disabledBadge && (
                                    <Badge variant={disabledBadge.variant}>
                                        {disabledBadge.label}
                                    </Badge>
                                )}
                            </div>
                            <dl className="mt-4 grid gap-x-6 gap-y-3 border-t border-border/80 pt-4 text-sm sm:grid-cols-2">
                                <div className="min-w-0">
                                    <dt className="text-xs text-muted-foreground">
                                        账号角色
                                    </dt>
                                    <dd className="mt-0.5 text-foreground">
                                        {ROLE_LABELS[user.role] || user.role || "—"}
                                    </dd>
                                </div>
                                <div className="min-w-0">
                                    <dt className="text-xs text-muted-foreground">
                                        注册时间
                                    </dt>
                                    <dd className="mt-0.5 text-foreground">
                                        {formatDateTime(user.createdAt)}
                                    </dd>
                                </div>
                                <div className="min-w-0">
                                    <dt className="text-xs text-muted-foreground">
                                        会员等级
                                    </dt>
                                    <dd className="mt-0.5 text-foreground">
                                        {user.membershipLevel
                                            ? LEVEL_LABELS[user.membershipLevel] || user.membershipLevel
                                            : "普通会员"}
                                        {typeof user.totalSpent === "number" && user.totalSpent > 0
                                            ? ` · 累计消费 ¥${user.totalSpent}`
                                            : ""}
                                    </dd>
                                </div>
                                <div className="min-w-0 sm:col-span-2">
                                    <dt className="text-xs text-muted-foreground">
                                        用户 ID
                                    </dt>
                                    <dd
                                        className="mt-0.5 truncate font-mono text-xs text-foreground/75"
                                        title={user.id}
                                    >
                                        {user.id}
                                    </dd>
                                </div>
                            </dl>
                            {(user.mainStatusDisabled || user.localDisabled) && (
                                <p className="mt-3 flex items-start gap-2 rounded-lg border border-brand-warning/30 bg-brand-warning/10 px-3 py-2 text-xs leading-relaxed text-brand-bronze-dark">
                                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                    <span>
                                        {user.mainStatusDisabled && "该账号已被主站封禁，子站无法启用。"}
                                        {user.localDisabled && "该账号已被子站管理员禁用。"}
                                    </span>
                                </p>
                            )}
                        </div>

                        <section className="rounded-xl border border-border/80 bg-card p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
                                        <Settings className="h-4 w-4 text-muted-foreground" />
                                        每日测试额度
                                    </h3>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        {isQuotaCustomized(user)
                                            ? "当前使用管理员自定义额度（覆盖会员默认规则，0 表示禁止测试）。"
                                            : "当前未自定义，按会员等级默认额度计算。"}
                                    </p>
                                </div>
                                {editingLimit ? (
                                    <div className="flex flex-col items-end gap-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Input
                                                type="number"
                                                min={0}
                                                max={9999}
                                                value={limitInput}
                                                disabled={saving}
                                                onChange={(event) => {
                                                    setLimitInput(event.target.value);
                                                    setLimitError("");
                                                }}
                                                onKeyDown={(event) => {
                                                    if (event.key === "Enter") {
                                                        event.preventDefault();
                                                        void handleSaveLimit();
                                                    }
                                                    if (event.key === "Escape") {
                                                        setEditingLimit(false);
                                                        setLimitInput(currentLimitText);
                                                        setLimitError("");
                                                    }
                                                }}
                                                className="w-24"
                                                aria-label="每日测试额度"
                                                aria-invalid={Boolean(limitError)}
                                            />
                                            <Button
                                                size="sm"
                                                onClick={handleSaveLimit}
                                                loading={saving}
                                                disabled={!limitDirty}
                                            >
                                                保存
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => {
                                                    setEditingLimit(false);
                                                    setLimitInput(currentLimitText);
                                                    setLimitError("");
                                                }}
                                                disabled={saving}
                                            >
                                                取消
                                            </Button>
                                        </div>
                                        {limitError && (
                                            <p className="text-xs text-brand-danger-strong">{limitError}</p>
                                        )}
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap items-center gap-3">
                                        <span className="font-mono text-xl font-semibold tabular-nums text-foreground">
                                            {user.dailyTestLimit ?? 10}
                                        </span>
                                        <span className="text-sm text-muted-foreground">
                                            次/天
                                        </span>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => {
                                                setLimitInput(currentLimitText);
                                                setEditingLimit(true);
                                            }}
                                        >
                                            修改
                                        </Button>
                                        {isQuotaCustomized(user) && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                                                onClick={() => setShowResetConfirm(true)}
                                                loading={resetting}
                                            >
                                                恢复默认
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </div>
                            <dl className="mt-4 grid gap-3 border-t border-border/80 pt-4 text-xs sm:grid-cols-3">
                                <div>
                                    <dt className="text-muted-foreground">当前生效额度</dt>
                                    <dd className="mt-0.5 font-medium text-foreground">
                                        {describeEffectiveQuota(user)}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-muted-foreground">今日已用</dt>
                                    <dd className="mt-0.5 font-medium text-foreground">
                                        {user.usage ? `${user.usage.todayUsed} 次` : "—"}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-muted-foreground">累计已用</dt>
                                    <dd className="mt-0.5 font-medium text-foreground">
                                        {user.usage ? `${user.usage.totalUsed} 次` : "—"}
                                    </dd>
                                </div>
                            </dl>
                        </section>

                        <section className="rounded-xl border border-border/80 bg-card p-4">
                            <div className="mb-3 flex items-center justify-between gap-3">
                                <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
                                    <Clock className="h-4 w-4 text-muted-foreground" />
                                    最近测肤
                                </h3>
                                <span className="text-xs text-muted-foreground">
                                    共{" "}
                                    {user._count?.advisorSessions ??
                                        user.advisorSessions.length}{" "}
                                    次
                                </span>
                            </div>
                            {user.advisorSessions.length === 0 ? (
                                <Empty title="暂无测肤记录" className="py-6" />
                            ) : (
                                <div className="divide-y divide-border/70">
                                    {user.advisorSessions
                                        .slice(0, 5)
                                        .map((session) => (
                                            <div
                                                key={`${session.createdAt}-${session.completedAt ?? "pending"}`}
                                                className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                                            >
                                                <div className="min-w-0">
                                                    <p className="text-sm text-foreground">
                                                        {formatDateTime(
                                                            session.createdAt,
                                                        )}
                                                    </p>
                                                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                                                        {session.deviceType ===
                                                        "mobile" ? (
                                                            <Smartphone className="h-3 w-3" />
                                                        ) : session.deviceType ? (
                                                            "桌面端"
                                                        ) : (
                                                            "未知设备"
                                                        )}
                                                        <span>·</span>
                                                        {session.province ||
                                                            "未知位置"}
                                                    </p>
                                                </div>
                                                <Badge
                                                    variant={
                                                        session.completedAt
                                                            ? "success"
                                                            : "warning"
                                                    }
                                                >
                                                    {session.completedAt
                                                        ? "已完成"
                                                        : "进行中"}
                                                </Badge>
                                            </div>
                                        ))}
                                </div>
                            )}
                        </section>
                    </div>
                )}
            </AdminModal>

            <ConfirmModal
                isOpen={showUnsavedConfirm}
                onClose={() => setShowUnsavedConfirm(false)}
                onConfirm={() => {
                    setShowUnsavedConfirm(false);
                    onClose();
                }}
                title="未保存的修改"
                message="测试额度尚未保存，确定要关闭吗？"
                confirmText="放弃修改"
                cancelText="继续编辑"
                variant="warning"
            />

            <ConfirmModal
                isOpen={showResetConfirm}
                onClose={() => setShowResetConfirm(false)}
                onConfirm={handleResetLimit}
                title="恢复会员默认额度"
                message="将清除管理员自定义额度，改为按会员等级默认规则计算。确定继续吗？"
                confirmText="确认恢复"
                cancelText="取消"
                variant="warning"
                loading={resetting}
            />
        </>
    );
}
