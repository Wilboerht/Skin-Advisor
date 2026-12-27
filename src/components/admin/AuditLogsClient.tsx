"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Download, Eye, RefreshCw } from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { DatePicker } from "@/components/ui/DatePicker";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { formatBeijingDateTime, todayKeyShanghai } from "@/lib/time";
import {
    DataTable,
    IconButton,
    PageHeader,
    PanelCard,
    type Column,
} from "@/components/admin";
import { LogDetailModal } from "./LogDetailModal";

interface AuditLog {
    id: string;
    adminId: string | null;
    admin: { username: string; name: string | null } | null;
    action: string;
    resource: string;
    resourceId: string | null;
    details: Record<string, unknown> | null;
    ip: string | null;
    userAgent: string | null;
    createdAt: string;
}

interface AdminOption {
    id: string;
    username: string;
    name: string | null;
}

interface FilterOptions {
    admins: AdminOption[];
    actions: string[];
    resources: string[];
}

const ACTION_LABELS: Record<string, string> = {
    login: "登录",
    logout: "登出",
    login_failed: "登录失败",
    login_sso: "子站 SSO 登录",
    login_sso_blocked_totp: "SSO 登录被 TOTP 拦截",
    login_break_glass: "应急账号登录",
    login_break_glass_failed: "应急登录失败",
    admin_sso_sync_revoke: "同步主站会话",
    admin_sso_sync_update: "同步主站账号",
    admin_sso_admin_revoke: "主站权限变更撤销会话",
    admin_sso_logout_revoke: "主站登出撤销会话",
    create: "创建",
    update: "更新",
    delete: "删除",
    export: "数据导出",
    requeue: "重放通知任务",
    cleanup_guests: "清理过期游客",
    delete_tombstone: "解除已删除用户限制",
    batch_delete: "批量删除",
    batch_activate: "批量上架",
    batch_deactivate: "批量下架",
    batch_feature: "批量推荐",
    batch_unfeature: "批量取消精选",
    ship: "发货",
    reward_approved: "奖励通过",
    reward_rejected: "奖励拒绝",
};

const TIME_PRESETS = [
    { value: "all", label: "全部时间" },
    { value: "today", label: "今天" },
    { value: "7days", label: "最近 7 天" },
    { value: "30days", label: "最近 30 天" },
    { value: "custom", label: "自定义" },
];

function getDateRange(preset: string) {
    // 筛选与 API 一致：按北京时间日界计算，避免管理员在非 UTC+8 时区时「今天」错位
    const today = todayKeyShanghai();
    const shiftDay = (key: string, days: number) => {
        const date = new Date(`${key}T00:00:00.000Z`);
        date.setUTCDate(date.getUTCDate() - days);
        return date.toISOString().slice(0, 10);
    };
    if (preset === "today") return { start: today, end: today };
    if (preset === "7days") return { start: shiftDay(today, 6), end: today };
    if (preset === "30days") return { start: shiftDay(today, 29), end: today };
    return { start: "", end: "" };
}

function formatTime(value: string) {
    return formatBeijingDateTime(value);
}

function actionVariant(
    action: string,
): "default" | "success" | "warning" | "danger" | "primary" {
    if (
        action.includes("failed") ||
        action === "delete" ||
        action === "batch_delete"
    )
        return "danger";
    if (action === "login" || action === "create" || action === "ship")
        return "success";
    if (action === "update" || action === "batch_activate") return "primary";
    if (action === "login_sso_blocked_totp" || action === "reward_rejected")
        return "warning";
    return "default";
}

export default function AuditLogsClient({ role }: { role: string }) {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const toast = useToast();

    const page = Math.max(1, Number(searchParams.get("page") || 1) || 1);
    const selectedAdmin = searchParams.get("adminId") || "all";
    const selectedAction = searchParams.get("action") || "all";
    const selectedResource = searchParams.get("resource") || "all";
    const timePreset = searchParams.get("timePreset") || "all";
    const startDate = searchParams.get("startDate") || "";
    const endDate = searchParams.get("endDate") || "";
    const sort = searchParams.get("sort") || "createdAt";
    const order: "asc" | "desc" = searchParams.get("order") === "asc" ? "asc" : "desc";

    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [exporting, setExporting] = useState(false);
    const [pagination, setPagination] = useState({
        page: 1,
        limit: 30,
        total: 0,
        totalPages: 1,
    });
    const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
    const [filterOptions, setFilterOptions] = useState<FilterOptions>({
        admins: [],
        actions: [],
        resources: [],
    });

    const updateParams = useCallback(
        (updates: Record<string, string | null>) => {
            const params = new URLSearchParams(searchParams.toString());
            Object.entries(updates).forEach(([key, value]) => {
                if (value === null || value === "" || value === "all")
                    params.delete(key);
                else params.set(key, value);
            });
            if (!("page" in updates)) params.delete("page");
            router.push(`${pathname}${params.toString() ? `?${params}` : ""}`);
        },
        [pathname, router, searchParams],
    );

    const abortRef = useRef<AbortController | null>(null);
    const requestSeqRef = useRef(0);

    const fetchLogs = useCallback(async () => {
        const seq = ++requestSeqRef.current;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setLoading(true);
        setLoadError("");
        try {
            const params = new URLSearchParams({
                page: String(page),
                limit: "30",
                sort,
                order,
            });
            if (selectedAdmin !== "all") params.set("adminId", selectedAdmin);
            if (selectedAction !== "all") params.set("action", selectedAction);
            if (selectedResource !== "all")
                params.set("resource", selectedResource);
            if (timePreset === "custom") {
                if (startDate) params.set("startDate", startDate);
                if (endDate) params.set("endDate", endDate);
            } else if (timePreset !== "all") {
                const range = getDateRange(timePreset);
                if (range.start) params.set("startDate", range.start);
                if (range.end) params.set("endDate", range.end);
            }

            const response = await adminFetch(
                `/api/admin/audit-logs?${params}`,
                { signal: controller.signal },
            );
            const data = await response.json();
            // 旧请求晚到不能覆盖新筛选条件的结果
            if (seq !== requestSeqRef.current) return;
            if (!response.ok || !data.success)
                throw new Error(data.error || "加载审计日志失败");
            setLogs(data.data);
            setPagination(data.pagination);
            if (data.filters) setFilterOptions(data.filters);
            setLoadError("");
        } catch (error) {
            if (controller.signal.aborted || seq !== requestSeqRef.current) return;
            const message =
                error instanceof Error ? error.message : "加载审计日志失败";
            setLoadError(message);
            toast.error(message);
        } finally {
            if (seq === requestSeqRef.current) setLoading(false);
        }
    }, [
        page,
        selectedAdmin,
        selectedAction,
        selectedResource,
        timePreset,
        startDate,
        endDate,
        sort,
        order,
        toast,
    ]);

    useEffect(() => {
        fetchLogs();
    }, [fetchLogs]);

    useEffect(() => () => abortRef.current?.abort(), []);

    const handleExport = async () => {
        setExporting(true);
        if (timePreset === "custom" && startDate && endDate && startDate > endDate) {
            toast.error("开始日期不能晚于结束日期");
            return;
        }
        try {
            const params = new URLSearchParams({ type: "audit-logs" });
            if (selectedAdmin !== "all") params.set("adminId", selectedAdmin);
            if (selectedAction !== "all") params.set("action", selectedAction);
            if (selectedResource !== "all")
                params.set("resource", selectedResource);
            if (timePreset === "custom") {
                if (startDate) params.set("startDate", startDate);
                if (endDate) params.set("endDate", endDate);
            } else if (timePreset !== "all") {
                const range = getDateRange(timePreset);
                if (range.start) params.set("startDate", range.start);
                if (range.end) params.set("endDate", range.end);
            }
            const response = await adminFetch(`/api/admin/export?${params}`);
            if (!response.ok) {
                const payload = await response.json().catch(() => null) as { error?: string | { message?: string } } | null;
                const message = typeof payload?.error === "string"
                    ? payload.error
                    : payload?.error?.message || "导出失败";
                throw new Error(message);
            }
            const truncated =
                response.headers.get("X-Export-Truncated") === "true";
            const exportLimit =
                response.headers.get("X-Export-Row-Limit") || "上限";
            const blob = await response.blob();
            const disposition =
                response.headers.get("Content-Disposition") || "";
            const filename =
                disposition.match(/filename="([^"]+)"/i)?.[1] ||
                `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            if (truncated) {
                toast.error(
                    `导出已达到 ${exportLimit} 条上限，请缩小筛选范围后重试`,
                );
            } else {
                toast.success("导出完成");
            }
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "导出失败");
        } finally {
            setExporting(false);
        }
    };

    const hasFilters =
        selectedAdmin !== "all" ||
        selectedAction !== "all" ||
        selectedResource !== "all" ||
        timePreset !== "all";

    const columns: Column<AuditLog>[] = [
        {
            key: "createdAt",
            title: "时间",
            width: "176px",
            sortable: true,
            render: (_, log) => (
                <span className="whitespace-nowrap text-sm tabular-nums text-foreground/75">
                    {formatTime(log.createdAt)}
                </span>
            ),
        },
        {
            key: "admin",
            title: "操作人",
            width: "140px",
            sortable: true,
            render: (_, log) => (
                <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                        {log.admin?.name || log.admin?.username || "系统"}
                    </p>
                    {log.ip && (
                        <p className="truncate font-mono text-xs text-muted-foreground">
                            {log.ip}
                        </p>
                    )}
                </div>
            ),
        },
        {
            key: "action",
            title: "操作",
            width: "150px",
            sortable: true,
            render: (_, log) => (
                <Badge variant={actionVariant(log.action)}>
                    {ACTION_LABELS[log.action] || log.action}
                </Badge>
            ),
        },
        {
            key: "resource",
            title: "资源",
            sortable: true,
            render: (_, log) => (
                <div className="min-w-0">
                    <p className="truncate text-sm text-foreground">
                        {log.resource}
                    </p>
                    {log.resourceId && (
                        <p className="truncate font-mono text-xs text-muted-foreground">
                            {log.resourceId.slice(0, 12)}
                        </p>
                    )}
                </div>
            ),
        },
        {
            key: "actions",
            title: "详情",
            width: "72px",
            align: "right",
            render: (_, log) =>
                log.details ? (
                    <IconButton
                        label="查看日志详情"
                        onClick={() => setSelectedLog(log)}
                    >
                        <Eye className="h-4 w-4" />
                    </IconButton>
                ) : null,
        },
    ];

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                title="安全审计"
                description={`查看管理员操作记录${pagination.total > 0 ? ` · 共 ${pagination.total} 条` : ""}`}
                actions={
                    <>
                        {isSuperAdmin(role) && (
                            <Button
                                variant="outline"
                                size="sm"
                                leftIcon={<Download className="h-4 w-4" />}
                                onClick={handleExport}
                                loading={exporting}
                                disabled={logs.length === 0}
                            >
                                导出记录
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            size="sm"
                            leftIcon={<RefreshCw className="h-4 w-4" />}
                            onClick={fetchLogs}
                            loading={loading}
                        >
                            刷新
                        </Button>
                    </>
                }
            />

            <PanelCard>
                <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
                    <div className="grid flex-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <Select
                            aria-label="按时间范围筛选"
                            options={TIME_PRESETS}
                            value={timePreset}
                            onChange={(event) => {
                                const value = event.target.value;
                                updateParams({
                                    timePreset: value === "all" ? null : value,
                                    startDate: null,
                                    endDate: null,
                                });
                            }}
                        />
                        <Select
                            aria-label="按管理员筛选"
                            options={[
                                { value: "all", label: "全部管理员" },
                                ...filterOptions.admins.map((admin) => ({
                                    value: admin.id,
                                    label: admin.name || admin.username,
                                })),
                            ]}
                            value={selectedAdmin}
                            onChange={(event) =>
                                updateParams({ adminId: event.target.value })
                            }
                        />
                        <Select
                            aria-label="按操作类型筛选"
                            options={[
                                { value: "all", label: "全部操作" },
                                ...filterOptions.actions.map((action) => ({
                                    value: action,
                                    label: ACTION_LABELS[action] || action,
                                })),
                            ]}
                            value={selectedAction}
                            onChange={(event) =>
                                updateParams({ action: event.target.value })
                            }
                        />
                        <Select
                            aria-label="按资源类型筛选"
                            options={[
                                { value: "all", label: "全部资源" },
                                ...filterOptions.resources.map((resource) => ({
                                    value: resource,
                                    label: resource,
                                })),
                            ]}
                            value={selectedResource}
                            onChange={(event) =>
                                updateParams({ resource: event.target.value })
                            }
                        />
                    </div>
                    {hasFilters && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                                updateParams({
                                    timePreset: null,
                                    startDate: null,
                                    endDate: null,
                                    adminId: null,
                                    action: null,
                                    resource: null,
                                })
                            }
                        >
                            清除筛选
                        </Button>
                    )}
                </div>

                {timePreset === "custom" && (
                    <div className="mt-3 grid gap-3 border-t border-border/80 pt-3 sm:grid-cols-2">
                        <DatePicker
                            label="开始日期"
                            value={startDate}
                            onChange={(value) =>
                                updateParams({ startDate: value || null })
                            }
                        />
                        <DatePicker
                            label="结束日期"
                            value={endDate}
                            onChange={(value) =>
                                updateParams({ endDate: value || null })
                            }
                        />
                        {startDate && endDate && startDate > endDate && (
                            <p className="text-xs text-brand-danger-strong sm:col-span-2">
                                开始日期不能晚于结束日期
                            </p>
                        )}
                    </div>
                )}
            </PanelCard>

            {loadError && (
                <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-danger/30 bg-brand-danger/10 px-4 py-3 text-sm text-brand-danger-strong"
                    role="alert"
                >
                    <span className="flex min-w-0 items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span className="min-w-0">{loadError}</span>
                    </span>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={fetchLogs}
                        loading={loading}
                    >
                        重试
                    </Button>
                </div>
            )}

            <DataTable
                columns={columns}
                tableLayout="fixed"
                minWidth="900px"
                data={logs}
                loading={loading}
                rowKey="id"
                sortBy={sort}
                sortOrder={order}
                onSort={(key, nextOrder) =>
                    updateParams({ sort: key, order: nextOrder })
                }
                emptyText="暂无审计日志"
                mobileCard={(log) => (
                    <button
                        type="button"
                        className="w-full text-left"
                        onClick={() => log.details && setSelectedLog(log)}
                        disabled={!log.details}
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-foreground">
                                    {log.admin?.name ||
                                        log.admin?.username ||
                                        "系统"}
                                </p>
                                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                    {log.resource}
                                    {log.resourceId
                                        ? ` · ${log.resourceId.slice(0, 8)}`
                                        : ""}
                                </p>
                            </div>
                            <Badge variant={actionVariant(log.action)}>
                                {ACTION_LABELS[log.action] || log.action}
                            </Badge>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span>{formatTime(log.createdAt)}</span>
                            {log.ip && (
                                <span className="font-mono">{log.ip}</span>
                            )}
                        </div>
                    </button>
                )}
            />

            {pagination.total > 0 && (
                <Pagination
                    page={pagination.page}
                    pageSize={pagination.limit}
                    total={pagination.total}
                    onChange={(nextPage) =>
                        updateParams({ page: String(nextPage) })
                    }
                />
            )}

            <LogDetailModal
                isOpen={!!selectedLog}
                onClose={() => setSelectedLog(null)}
                log={selectedLog}
            />
        </div>
    );
}
