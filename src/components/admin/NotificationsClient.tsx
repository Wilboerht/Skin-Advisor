"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, RefreshCw } from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { parseAdminErrorResponse } from "@/lib/admin-error";
import { isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/components/ui/Toast";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Pagination } from "@/components/ui/Pagination";
import { PageHeader, PanelCard, StatStrip, type StatStripItem } from "@/components/admin";

interface Backlog {
    pending: number;
    processing: number;
    retry: number;
    accepted: number;
    delivered: number;
    dead: number;
    cancelled: number;
    oldestDeadAt: string | null;
}

interface DeadTask {
    id: string;
    type: string;
    userId: string;
    sessionId: string | null;
    attempts: number;
    lastHttpStatus: number | null;
    lastError: string | null;
    payload?: unknown;
    updatedAt: string;
}

interface DeadPagination {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
}

const TYPE_LABELS: Record<string, string> = {
    report_ready: "报告完成通知",
    lifecycle_day1: "报告回顾提醒",
    lifecycle_day3: "产品护肤建议",
    lifecycle_day7: "使用反馈邀请",
    season_change: "换季护肤推荐",
    retest: "定期复测提醒",
};

function formatTime(value: string) {
    try {
        return new Date(value).toLocaleString("zh-CN", { hour12: false });
    } catch {
        return value;
    }
}

export default function NotificationsClient({ role }: { role: string }) {
    const toast = useToast();
    const isSuper = isSuperAdmin(role);
    const [backlog, setBacklog] = useState<Backlog | null>(null);
    const [deadTasks, setDeadTasks] = useState<DeadTask[]>([]);
    const [deadPagination, setDeadPagination] = useState<DeadPagination | null>(null);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [submitting, setSubmitting] = useState<string | null>(null);
    const [confirmAll, setConfirmAll] = useState(false);
    const [cleanupLoading, setCleanupLoading] = useState(false);
    const [confirmCleanup, setConfirmCleanup] = useState(false);
    const [cleanupSummary, setCleanupSummary] = useState<string | null>(null);

    const load = useCallback(async () => {
        if (!isSuper) return;
        setLoading(true);
        setError("");
        try {
            const res = await adminFetch(`/api/admin/notifications?page=${page}&limit=20`);
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "加载通知队列失败"));
            }
            const data = await res.json();
            setBacklog(data.backlog ?? null);
            setDeadTasks(Array.isArray(data.deadTasks) ? data.deadTasks : []);
            setDeadPagination(data.deadPagination ?? null);
            setSelectedIds([]);
        } catch (err) {
            setError(err instanceof Error ? err.message : "加载通知队列失败");
        } finally {
            setLoading(false);
        }
    }, [isSuper, page]);

    useEffect(() => {
        void load();
    }, [load]);

    const requeue = async (mode: "ids" | "all" | "single", singleId?: string) => {
        if (submitting) return;
        if (mode === "ids" && selectedIds.length === 0) return;
        if (mode === "single" && !singleId) return;
        setSubmitting(mode === "single" ? (singleId as string) : mode);
        try {
            const res = await adminFetch("/api/admin/notifications", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(
                    mode === "all"
                        ? { all: true }
                        : mode === "single"
                          ? { ids: [singleId] }
                          : { ids: selectedIds },
                ),
            });
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "重放通知任务失败"));
            }
            const data = await res.json();
            toast.success(`已重新入队 ${data.requeued ?? 0} 条通知任务`);
            await load();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "重放通知任务失败");
        } finally {
            setSubmitting(null);
            setConfirmAll(false);
        }
    };

    const runCleanup = async () => {
        if (cleanupLoading) return;
        setConfirmCleanup(false);
        setCleanupLoading(true);
        try {
            const res = await adminFetch("/api/admin/cleanup-guests", { method: "POST" });
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "清理过期游客数据失败"));
            }
            const data = await res.json() as {
                message?: string;
                data?: { dbStats?: { sessions?: number; testRecords?: number } };
            };
            const sessions = data.data?.dbStats?.sessions ?? 0;
            const testRecords = data.data?.dbStats?.testRecords ?? 0;
            const summary = `已清理 ${sessions} 条过期游客会话、${testRecords} 条测试额度记录`;
            setCleanupSummary(summary);
            toast.success(summary);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "清理过期游客数据失败");
        } finally {
            setCleanupLoading(false);
        }
    };

    if (!isSuper) {
        return (
            <div className="flex flex-col gap-5">
                <PageHeader title="通知运维" description="通知队列积压与死信重放" />
                <PanelCard>
                    <Empty title="仅超级管理员可访问" description="通知重放属于高风险运维操作，请联系超级管理员。" />
                </PanelCard>
            </div>
        );
    }

    const items: StatStripItem[] = backlog
        ? [
              { label: "待发送", value: backlog.pending.toLocaleString("zh-CN") },
              { label: "重试中", value: backlog.retry.toLocaleString("zh-CN") },
              { label: "处理中", value: backlog.processing.toLocaleString("zh-CN") },
              {
                  label: "永久失败 (DEAD)",
                  value: backlog.dead.toLocaleString("zh-CN"),
                  muted: backlog.dead === 0,
              },
              { label: "已受理", value: backlog.accepted.toLocaleString("zh-CN") },
              { label: "已送达", value: backlog.delivered.toLocaleString("zh-CN") },
              { label: "已取消", value: backlog.cancelled.toLocaleString("zh-CN") },
              {
                  label: "最早死信时间",
                  value: backlog.oldestDeadAt ? formatTime(backlog.oldestDeadAt) : "—",
                  muted: !backlog.oldestDeadAt,
              },
          ]
        : [];

    const allSelected = deadTasks.length > 0 && selectedIds.length === deadTasks.length;

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                title="通知运维"
                description="通知发送队列积压、死信任务查看与重放（仅超级管理员）"
                actions={
                    <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<RefreshCw className="h-4 w-4" />}
                        onClick={load}
                        loading={loading}
                    >
                        刷新
                    </Button>
                }
            />

            {error && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-danger/30 bg-brand-danger/10 px-4 py-3 text-sm text-brand-danger-strong">
                    <span>{error}</span>
                    <Button variant="outline" size="sm" onClick={load}>
                        重试
                    </Button>
                </div>
            )}

            <PanelCard title="队列概览">
                {loading && !backlog ? (
                    <p className="text-sm text-muted-foreground">加载中...</p>
                ) : backlog ? (
                    <StatStrip items={items} layout="grid" className="sm:grid-cols-4" />
                ) : (
                    <p className="text-sm text-muted-foreground">暂无数据</p>
                )}
            </PanelCard>

            <PanelCard
                title={`死信任务（展示 ${deadTasks.length}${
                    (deadPagination?.total ?? backlog?.dead ?? 0) > deadTasks.length
                        ? ` / 共 ${deadPagination?.total ?? backlog?.dead}`
                        : ""
                }）`}
                action={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={selectedIds.length === 0 || submitting !== null}
                            loading={submitting === "ids"}
                            onClick={() => requeue("ids")}
                        >
                            重放选中（{selectedIds.length}）
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={deadTasks.length === 0 || submitting !== null}
                            loading={submitting === "all"}
                            onClick={() => setConfirmAll(true)}
                        >
                            全部重放
                        </Button>
                    </div>
                }
            >
                {deadTasks.length === 0 ? (
                    <Empty
                        icon={<BellRing className="h-8 w-8 text-brand-success" />}
                        title="暂无死信任务"
                        description="通知发送队列运行正常"
                        className="py-8"
                    />
                ) : (
                    <div className="space-y-2">
                        <label className="flex cursor-pointer items-center gap-2 px-1 text-xs text-muted-foreground">
                            <input
                                type="checkbox"
                                checked={allSelected}
                                onChange={() =>
                                    setSelectedIds(allSelected ? [] : deadTasks.map((task) => task.id))
                                }
                                className="h-4 w-4 rounded border-border text-brand-primary focus:ring-brand-primary"
                            />
                            全选本页
                        </label>
                        <div className="divide-y divide-border/70 rounded-xl border border-border/80">
                            {deadTasks.map((task) => (
                                <div key={task.id} className="flex items-start gap-3 p-3 text-sm">
                                    <input
                                        type="checkbox"
                                        checked={selectedIds.includes(task.id)}
                                        onChange={() =>
                                            setSelectedIds((current) =>
                                                current.includes(task.id)
                                                    ? current.filter((id) => id !== task.id)
                                                    : [...current, task.id],
                                            )
                                        }
                                        aria-label={`选择任务 ${task.id}`}
                                        className="mt-1 h-4 w-4 rounded border-border text-brand-primary focus:ring-brand-primary"
                                    />
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Badge variant="secondary">
                                                {TYPE_LABELS[task.type] || task.type}
                                            </Badge>
                                            <span className="text-xs text-muted-foreground">
                                                尝试 {task.attempts} 次
                                            </span>
                                            {task.lastHttpStatus !== null && (
                                                <span className="text-xs text-muted-foreground">
                                                    HTTP {task.lastHttpStatus}
                                                </span>
                                            )}
                                            <span className="text-xs text-muted-foreground">
                                                {formatTime(task.updatedAt)}
                                            </span>
                                        </div>
                                        <p className="font-mono text-[11px] text-muted-foreground">
                                            user: {task.userId.slice(0, 16)}
                                            {task.sessionId ? ` · session: ${task.sessionId.slice(0, 16)}` : ""}
                                        </p>
                                        {task.lastError && (
                                            <p className="break-all text-xs text-brand-danger-strong">
                                                {task.lastError}
                                            </p>
                                        )}
                                        {task.payload !== undefined && task.payload !== null && (
                                            <details className="text-xs text-muted-foreground">
                                                <summary className="cursor-pointer select-none hover:text-foreground">
                                                    查看 payload
                                                </summary>
                                                <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-brand-charcoal/[0.03] p-2 font-mono text-[11px] leading-relaxed">
                                                    {JSON.stringify(task.payload, null, 2)}
                                                </pre>
                                            </details>
                                        )}
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        loading={submitting === task.id}
                                        disabled={submitting !== null}
                                        onClick={() => requeue("single", task.id)}
                                    >
                                        重放
                                    </Button>
                                </div>
                            ))}
                        </div>
                        {deadPagination && deadPagination.totalPages > 1 && (
                            <Pagination
                                page={deadPagination.page}
                                pageSize={deadPagination.limit}
                                total={deadPagination.total}
                                onChange={setPage}
                            />
                        )}
                    </div>
                )}
            </PanelCard>

            <PanelCard
                title="系统维护"
                action={
                    <Button
                        size="sm"
                        variant="outline"
                        loading={cleanupLoading}
                        onClick={() => setConfirmCleanup(true)}
                    >
                        清理过期游客数据
                    </Button>
                }
            >
                <p className="text-sm text-muted-foreground">
                    物理清理已过期且未绑定用户的游客测肤会话与额度预占记录（等价于定时任务
                    cleanup-guests）。操作仅超级管理员可执行并写入审计日志。
                </p>
                {cleanupSummary && (
                    <p className="mt-2 text-xs text-brand-success">{cleanupSummary}</p>
                )}
            </PanelCard>

            <ConfirmModal
                isOpen={confirmAll}
                onClose={() => setConfirmAll(false)}
                onConfirm={() => requeue("all")}
                title="全部重放死信"
                message={`确定将最多 500 条 DEAD 通知任务重新入队吗？重放后若用户已关闭对应通知将自动取消。`}
                confirmText="确认重放"
                variant="warning"
                loading={submitting === "all"}
            />

            <ConfirmModal
                isOpen={confirmCleanup}
                onClose={() => setConfirmCleanup(false)}
                onConfirm={runCleanup}
                title="清理过期游客数据"
                message="确定立即清理所有已过期且未绑定用户的游客测肤数据吗？此操作不可恢复。"
                confirmText="确认清理"
                variant="warning"
                loading={cleanupLoading}
            />
        </div>
    );
}
