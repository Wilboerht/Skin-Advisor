"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, RotateCcw, UserX } from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { parseAdminErrorResponse } from "@/lib/admin-error";
import { isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/components/ui/Toast";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import {
    DataTable,
    PageHeader,
    PanelCard,
    type Column,
} from "@/components/admin";

interface TombstoneItem {
    userId: string;
    deletedAt: string;
    deletedBy: string | null;
    operatorName: string | null;
}

interface PaginationData {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
}

function formatDateTime(value: string) {
    return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

export default function DeletedUsersClient({ role }: { role: string }) {
    const toast = useToast();
    const isSuper = isSuperAdmin(role);
    const [items, setItems] = useState<TombstoneItem[]>([]);
    const [pagination, setPagination] = useState<PaginationData | null>(null);
    const [page, setPage] = useState(1);
    const [searchInput, setSearchInput] = useState("");
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [clearTarget, setClearTarget] = useState<TombstoneItem | null>(null);
    const [clearing, setClearing] = useState(false);

    const load = useCallback(async () => {
        if (!isSuper) {
            setLoading(false);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const params = new URLSearchParams({
                page: String(page),
                limit: "20",
            });
            if (search) params.set("search", search);
            const res = await adminFetch(`/api/admin/deleted-users?${params}`);
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "加载已删除用户失败"));
            }
            const data = await res.json();
            setItems(Array.isArray(data.data) ? data.data : []);
            setPagination(data.pagination ?? null);
        } catch (err) {
            setError(err instanceof Error ? err.message : "加载已删除用户失败");
        } finally {
            setLoading(false);
        }
    }, [isSuper, page, search]);

    useEffect(() => {
        void load();
    }, [load]);

    const handleClear = async () => {
        if (!clearTarget || clearing) return;
        setClearing(true);
        try {
            const res = await adminFetch(
                `/api/admin/deleted-users/${encodeURIComponent(clearTarget.userId)}`,
                { method: "DELETE" },
            );
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "解除删除限制失败"));
            }
            toast.success("已解除删除限制，该用户下次登录将重新建档");
            setClearTarget(null);
            await load();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "解除删除限制失败");
        } finally {
            setClearing(false);
        }
    };

    if (!isSuper) {
        return (
            <div className="flex flex-col gap-5">
                <PageHeader title="已删除用户" description="管理端删除用户墓碑记录" />
                <PanelCard>
                    <Empty
                        icon={<UserX className="h-8 w-8 text-muted-foreground" />}
                        title="仅超级管理员可访问"
                        description="解除删除限制属于高风险操作，请联系超级管理员。"
                        className="py-10"
                    />
                </PanelCard>
            </div>
        );
    }

    const columns: Column<TombstoneItem>[] = [
        {
            key: "userId",
            title: "用户 ID",
            render: (_, item) => (
                <span className="block max-w-[280px] truncate font-mono text-xs text-foreground" title={item.userId}>
                    {item.userId}
                </span>
            ),
        },
        {
            key: "deletedAt",
            title: "删除时间",
            width: "180px",
            render: (_, item) => (
                <span className="whitespace-nowrap text-sm text-foreground/75">
                    {formatDateTime(item.deletedAt)}
                </span>
            ),
        },
        {
            key: "operatorName",
            title: "操作人",
            width: "140px",
            render: (_, item) => (
                <span className="truncate text-sm text-foreground/75">
                    {item.operatorName || "—"}
                </span>
            ),
        },
        {
            key: "actions",
            title: "操作",
            width: "120px",
            align: "right",
            render: (_, item) => (
                <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                    onClick={() => setClearTarget(item)}
                >
                    解除限制
                </Button>
            ),
        },
    ];

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                title="已删除用户"
                description={`管理端删除用户后的墓碑记录${pagination ? ` · 共 ${pagination.total} 条` : ""}`}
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

            <div className="flex items-start gap-3 rounded-xl border border-brand-warning/30 bg-brand-warning/10 px-4 py-3 text-sm text-brand-bronze-dark">
                <Badge variant="warning" size="sm">说明</Badge>
                <p>
                    删除用户时其本地业务数据（报告、日记、反馈等）已物理清理；墓碑仅用于阻止下次
                    SSO 登录自动重建账号。解除限制后该用户下次访问会重新建档（历史数据不可恢复）。
                </p>
            </div>

            <PanelCard>
                <form
                    className="flex flex-col gap-3 sm:flex-row sm:items-center"
                    onSubmit={(event) => {
                        event.preventDefault();
                        setPage(1);
                        setSearch(searchInput.trim());
                    }}
                >
                    <div className="relative min-w-[220px] flex-1">
                        <Input
                            aria-label="搜索用户 ID"
                            placeholder="按用户 ID 搜索（回车应用）"
                            value={searchInput}
                            onChange={(event) => setSearchInput(event.target.value)}
                        />
                    </div>
                    <Button type="submit" size="sm" variant="outline">
                        搜索
                    </Button>
                    {search && (
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                                setSearchInput("");
                                setSearch("");
                                setPage(1);
                            }}
                        >
                            清除
                        </Button>
                    )}
                </form>
            </PanelCard>

            {error ? (
                <PanelCard>
                    <Empty
                        title="加载已删除用户失败"
                        description={error}
                        action={
                            <Button variant="outline" size="sm" onClick={load}>
                                重试
                            </Button>
                        }
                    />
                </PanelCard>
            ) : (
                <>
                    <DataTable
                        columns={columns}
                        tableLayout="fixed"
                        minWidth="720px"
                        data={items}
                        loading={loading}
                        rowKey="userId"
                        emptyText={search ? `没有匹配「${search}」的删除记录` : "暂无已删除用户记录"}
                        mobileCard={(item) => (
                            <div className="space-y-2">
                                <p className="break-all font-mono text-xs text-foreground">{item.userId}</p>
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                                    <span>删除时间：{formatDateTime(item.deletedAt)}</span>
                                    <span>操作人：{item.operatorName || "—"}</span>
                                </div>
                                <div className="flex justify-end border-t border-border/80 pt-2">
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                                        onClick={() => setClearTarget(item)}
                                    >
                                        解除限制
                                    </Button>
                                </div>
                            </div>
                        )}
                    />
                    {pagination && pagination.totalPages > 1 && (
                        <Pagination
                            page={pagination.page}
                            pageSize={pagination.limit}
                            total={pagination.total}
                            onChange={setPage}
                        />
                    )}
                </>
            )}

            <ConfirmModal
                isOpen={!!clearTarget}
                onClose={() => setClearTarget(null)}
                onConfirm={handleClear}
                title="解除删除限制"
                message={`确定解除用户「${clearTarget?.userId ?? ""}」的删除限制吗？解除后该用户下次访问测肤子站会重新创建账号（历史数据无法恢复）。`}
                confirmText="确认解除"
                cancelText="取消"
                variant="warning"
                loading={clearing}
            />
        </div>
    );
}
