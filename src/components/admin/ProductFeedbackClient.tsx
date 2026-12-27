"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, MessageSquare, RefreshCw, Star } from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { parseAdminErrorResponse } from "@/lib/admin-error";
import { downloadAdminExport } from "@/lib/admin-export-client";
import { isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/components/ui/Toast";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { PageHeader, PanelCard } from "@/components/admin";

interface FeedbackItem {
    id: string;
    rating: number;
    skinFeel: string | null;
    effect: string | null;
    repurchase: boolean | null;
    note: string | null;
    noteRestricted: boolean;
    createdAt: string;
    sessionId: string | null;
    product: { id: string; name: string; category: string };
    user: { id: string; name: string | null; email: string | null; phoneNumber: string | null };
}

interface FeedbackData {
    items: FeedbackItem[];
    summary: { total: number; averageRating: number | null };
    pagination: { page: number; limit: number; total: number; totalPages: number };
    noteRestricted: boolean;
}

const SKIN_FEEL_LABELS: Record<string, string> = {
    light: "清爽",
    moist: "滋润",
    sticky: "略黏",
    irritating: "有刺激",
};
const EFFECT_LABELS: Record<string, string> = {
    improved: "改善明显",
    slight: "略有改善",
    none: "没有变化",
    worse: "变差",
};
const RATING_OPTIONS = [
    { value: "all", label: "全部评分" },
    { value: "5", label: "5 星" },
    { value: "4", label: "4 星" },
    { value: "3", label: "3 星" },
    { value: "2", label: "2 星" },
    { value: "1", label: "1 星" },
];

export default function ProductFeedbackClient({ role }: { role: string }) {
    const toast = useToast();
    const isSuper = isSuperAdmin(role);
    const [keywordInput, setKeywordInput] = useState("");
    const [keyword, setKeyword] = useState("");
    const [rating, setRating] = useState("all");
    const [page, setPage] = useState(1);
    const [data, setData] = useState<FeedbackData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [exporting, setExporting] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const params = new URLSearchParams({ page: String(page), limit: "20" });
            if (keyword) params.set("q", keyword);
            if (rating !== "all") params.set("rating", rating);
            const res = await adminFetch(`/api/admin/product-feedback?${params}`);
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "加载商品反馈失败"));
            }
            setData(await res.json().then((payload) => payload.data));
        } catch (err) {
            setError(err instanceof Error ? err.message : "加载商品反馈失败");
        } finally {
            setLoading(false);
        }
    }, [page, keyword, rating]);

    const handleExport = async () => {
        if (!isSuper || exporting) return;
        setExporting(true);
        try {
            const params: Record<string, string> = {};
            if (keyword) params.q = keyword;
            if (rating !== "all") params.rating = rating;
            const result = await downloadAdminExport("product-feedback", params);
            if (result.truncated) {
                toast.warning(`导出已达到 ${result.rowLimit || "上限"} 条上限，结果已截断`);
            } else {
                toast.success("商品反馈已导出");
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "导出失败");
        } finally {
            setExporting(false);
        }
    };

    useEffect(() => {
        void load();
    }, [load]);

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                title="商品反馈"
                description={`查看用户对推荐产品的评分与使用感受${data ? ` · 共 ${data.summary.total} 条 · 平均 ${data.summary.averageRating ?? "—"} 星` : ""}`}
                actions={
                    <>
                        {isSuper && (
                            <Button
                                variant="outline"
                                size="sm"
                                leftIcon={<Download className="h-4 w-4" />}
                                onClick={handleExport}
                                loading={exporting}
                            >
                                导出 CSV
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            size="sm"
                            leftIcon={<RefreshCw className="h-4 w-4" />}
                            onClick={load}
                            loading={loading}
                        >
                            刷新
                        </Button>
                    </>
                }
            />

            <PanelCard>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <form
                        className="relative min-w-[200px] flex-1"
                        onSubmit={(event) => {
                            event.preventDefault();
                            setPage(1);
                            setKeyword(keywordInput.trim());
                        }}
                    >
                        <Input
                            aria-label="搜索产品名称或产品 ID"
                            placeholder="搜索产品名称或产品 ID（回车应用）"
                            value={keywordInput}
                            onChange={(event) => setKeywordInput(event.target.value)}
                        />
                    </form>
                    <div className="w-full sm:w-40">
                        <Select
                            aria-label="按评分筛选"
                            options={RATING_OPTIONS}
                            value={rating}
                            onChange={(event) => {
                                setPage(1);
                                setRating(event.target.value);
                            }}
                        />
                    </div>
                </div>
                {role !== "super_admin" && (
                    <p className="mt-3 text-xs text-muted-foreground">
                        反馈备注可能包含健康/个人信息，仅超级管理员可查看原文。
                    </p>
                )}
            </PanelCard>

            {error ? (
                <PanelCard>
                    <Empty
                        title="加载商品反馈失败"
                        description={error}
                        action={
                            <Button variant="outline" size="sm" onClick={load}>
                                重试
                            </Button>
                        }
                    />
                </PanelCard>
            ) : !data || data.items.length === 0 ? (
                <PanelCard>
                    <Empty
                        icon={<MessageSquare className="h-8 w-8 text-muted-foreground" />}
                        title={loading ? "加载中..." : "暂无商品反馈"}
                        className="py-10"
                    />
                </PanelCard>
            ) : (
                <>
                    <div className="flex flex-col gap-3">
                        {data.items.map((item) => (
                            <PanelCard key={item.id}>
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="font-medium text-foreground">{item.product.name}</p>
                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                            {item.product.category} ·{" "}
                                            {item.user.name || item.user.email || item.user.phoneNumber || item.user.id}
                                            {" · "}
                                            {new Date(item.createdAt).toLocaleString("zh-CN", { hour12: false })}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-0.5" aria-label={`评分 ${item.rating} 星`}>
                                        {Array.from({ length: 5 }).map((_, index) => (
                                            <Star
                                                key={index}
                                                className={
                                                    index < item.rating
                                                        ? "h-4 w-4 fill-brand-warning text-brand-bronze-dark"
                                                        : "h-4 w-4 text-muted-foreground/40"
                                                }
                                            />
                                        ))}
                                    </div>
                                </div>
                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                    {item.skinFeel && (
                                        <Badge variant="secondary">
                                            肤感：{SKIN_FEEL_LABELS[item.skinFeel] || item.skinFeel}
                                        </Badge>
                                    )}
                                    {item.effect && (
                                        <Badge variant="secondary">
                                            效果：{EFFECT_LABELS[item.effect] || item.effect}
                                        </Badge>
                                    )}
                                    {item.repurchase !== null && (
                                        <Badge variant={item.repurchase ? "success" : "warning"}>
                                            {item.repurchase ? "愿意回购" : "不考虑回购"}
                                        </Badge>
                                    )}
                                    {item.sessionId && (
                                        <span className="font-mono text-[11px] text-muted-foreground">
                                            会话 {item.sessionId}
                                        </span>
                                    )}
                                </div>
                                {item.noteRestricted ? (
                                    <p className="mt-2 text-xs text-muted-foreground">
                                        备注已填写（仅超级管理员可见）
                                    </p>
                                ) : item.note ? (
                                    <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-brand-charcoal/[0.02] px-3 py-2 text-sm text-foreground/80">
                                        {item.note}
                                    </p>
                                ) : null}
                            </PanelCard>
                        ))}
                    </div>
                    {data.pagination.totalPages > 1 && (
                        <Pagination
                            page={data.pagination.page}
                            pageSize={data.pagination.limit}
                            total={data.pagination.total}
                            onChange={setPage}
                        />
                    )}
                </>
            )}
        </div>
    );
}
