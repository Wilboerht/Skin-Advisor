"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlaskConical, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { extractAdminErrorMessage, parseAdminErrorResponse } from "@/lib/admin-error";
import { cn } from "@/lib/utils";
import { isSuperAdmin } from "@/lib/permissions";
import { needsRecommendationConfig } from "@/lib/product-readiness";
import { ruleMatches, resolveMatchingRules } from "@/lib/recommendations/rules";
import { SKIN_TYPE_OPTIONS } from "@/types/product";
import {
    RECOMMENDATION_CONCERNS,
    RECOMMENDATION_CONCERN_KEYS,
    RECOMMENDATION_PERSONAS,
    RECOMMENDATION_PERSONA_KEYS,
} from "@/lib/recommendation-constants";
import { useToast } from "@/components/ui/Toast";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { Textarea } from "@/components/ui/Textarea";
import { AdminModal } from "@/components/ui/AdminModal";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import {
    DataTable,
    FormActions,
    IconButton,
    PageHeader,
    type Column,
} from "@/components/admin";

interface Product {
    id: string;
    name: string;
    category: string;
    active: boolean;
    keyIngredients?: unknown;
    benefits?: unknown;
    suitableSkinTypes?: unknown;
    recommendReasons?: unknown;
    sourceProductId?: string | null;
    sourceMissingAt?: string | null;
}

interface RecommendationRule {
    id: string;
    name: string;
    priority: number;
    conditions: Record<string, unknown>;
    message: string | null;
    active: boolean;
    productIds: string[];
    createdAt: string;
}

function concernLabel(value: string) {
    return RECOMMENDATION_CONCERNS.find((item) => item.value === value)?.label ?? value;
}

function conditionBadges(rule: RecommendationRule) {
    const conditions = rule.conditions as {
        skinType?: string[];
        concern?: string[];
        persona?: string[];
    };
    const items: {
        key: string;
        label: string;
        variant: "secondary" | "primary" | "warning";
    }[] = [];
    conditions.skinType?.forEach((value) =>
        items.push({
            key: `skin-${value}`,
            label:
                SKIN_TYPE_OPTIONS.find((option) => option.value === value)
                    ?.label ?? value,
            variant: "secondary",
        }),
    );
    conditions.concern?.forEach((value) =>
        items.push({
            key: `concern-${value}`,
            label: concernLabel(value),
            variant: "primary",
        }),
    );
    conditions.persona?.forEach((value) =>
        items.push({
            key: `persona-${value}`,
            label:
                RECOMMENDATION_PERSONAS.find((option) => option.value === value)
                    ?.label ?? value,
            variant: "warning",
        }),
    );
    return items;
}

const VALID_SKIN_TYPE_KEYS = new Set<string>(SKIN_TYPE_OPTIONS.map((item) => item.value));
const VALID_CONCERN_KEYS = new Set<string>(RECOMMENDATION_CONCERN_KEYS);
const VALID_PERSONA_KEYS = new Set<string>(RECOMMENDATION_PERSONA_KEYS);
const PRODUCT_PAGE_SIZE = 50;

export default function RecommendationRulesPage() {
    const toast = useToast();
    const [rules, setRules] = useState<RecommendationRule[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [productsLoading, setProductsLoading] = useState(false);
    const [productsHasMore, setProductsHasMore] = useState(false);
    const [productsLoadError, setProductsLoadError] = useState("");
    const [productPage, setProductPage] = useState(1);
    const [productReloadKey, setProductReloadKey] = useState(0);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [role, setRole] = useState("");
    const [showModal, setShowModal] = useState(false);
    const [editingRule, setEditingRule] = useState<RecommendationRule | null>(
        null,
    );
    const [submitting, setSubmitting] = useState(false);
    const [pendingToggleId, setPendingToggleId] = useState<string | null>(null);
    const [confirmClose, setConfirmClose] = useState(false);
    const [productSearch, setProductSearch] = useState("");
    const [productCategory, setProductCategory] = useState("all");
    const [onlyNeedsConfig, setOnlyNeedsConfig] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<RecommendationRule | null>(
        null,
    );
    const formSnapshotRef = useRef("");

    const [formName, setFormName] = useState("");
    const [formPriority, setFormPriority] = useState(0);
    const [formMessage, setFormMessage] = useState("");
    const [formActive, setFormActive] = useState(true);
    const [selectedSkinTypes, setSelectedSkinTypes] = useState<string[]>([]);
    const [selectedConcerns, setSelectedConcerns] = useState<string[]>([]);
    const [selectedPersonas, setSelectedPersonas] = useState<string[]>([]);
    const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
    const [selectedProducts, setSelectedProducts] = useState<Map<string, Product>>(
        new Map(),
    );
    // ===== 规则预览（试算）=====
    const [previewOpen, setPreviewOpen] = useState(false);
    const [previewSkinType, setPreviewSkinType] = useState<string>(
        SKIN_TYPE_OPTIONS[0].value,
    );
    const [previewConcerns, setPreviewConcerns] = useState<string[]>([]);
    const [previewPersona, setPreviewPersona] = useState<string>("");
    const [previewProductNames, setPreviewProductNames] = useState<Map<string, string>>(
        new Map(),
    );

    const fetchRules = useCallback(async () => {
        const res = await adminFetch("/api/admin/recommendation-rules");
        if (!res.ok) throw new Error(await parseAdminErrorResponse(res, "加载推荐规则失败"));
        setRules(await res.json());
    }, []);

    const loadData = useCallback(async () => {
        setLoading(true);
        setLoadError("");
        try {
            await fetchRules();
        } catch (error) {
            setLoadError(
                error instanceof Error ? error.message : "加载失败",
            );
        } finally {
            setLoading(false);
        }
    }, [fetchRules]);

    useEffect(() => {
        loadData();
        adminFetch("/api/admin/auth/me")
            .then((res) => (res.ok ? res.json() : null))
            .then((data: { user?: { role?: string } } | null) => {
                if (data?.user?.role) setRole(data.user.role);
            })
            .catch(() => {});
    }, [loadData]);

    // 产品选择器：服务端搜索 + 分页（避免一次性只加载前 500 个导致无法选择新产品）
    useEffect(() => {
        if (!showModal) return;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            setProductsLoading(true);
            setProductsLoadError("");
            try {
                const params = new URLSearchParams({
                    limit: String(PRODUCT_PAGE_SIZE),
                    page: String(productPage),
                });
                const keyword = productSearch.trim();
                if (keyword) params.set("search", keyword);
                const res = await adminFetch(`/api/admin/products?${params}`, {
                    signal: controller.signal,
                });
                if (!res.ok) {
                    throw new Error(await parseAdminErrorResponse(res, "加载产品失败"));
                }
                const data = await res.json();
                const list: Product[] = Array.isArray(data.products) ? data.products : [];
                setProducts((prev) => {
                    if (productPage === 1) return list;
                    const existing = new Set(prev.map((item) => item.id));
                    return [...prev, ...list.filter((item) => !existing.has(item.id))];
                });
                setProductsHasMore(
                    typeof data.pagination?.page === "number" &&
                    typeof data.pagination?.totalPages === "number"
                        ? data.pagination.page < data.pagination.totalPages
                        : false,
                );
            } catch (error) {
                if (error instanceof Error && error.name === "AbortError") return;
                setProductsLoadError(
                    error instanceof Error ? error.message : "加载产品失败",
                );
            } finally {
                if (!controller.signal.aborted) setProductsLoading(false);
            }
        }, productPage === 1 ? 300 : 0);
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [showModal, productSearch, productPage, productReloadKey]);

    const fetchSelectedProducts = useCallback(async (ids: string[]) => {
        if (ids.length === 0) return;
        try {
            const chunks: string[][] = [];
            for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
            const fetched: Product[] = [];
            for (const chunk of chunks) {
                const res = await adminFetch(
                    `/api/admin/products?ids=${encodeURIComponent(chunk.join(","))}`,
                );
                if (!res.ok) throw new Error("加载已选产品失败");
                const data = await res.json();
                if (Array.isArray(data.products)) fetched.push(...data.products);
            }
            setSelectedProducts((prev) => {
                const next = new Map(prev);
                for (const product of fetched) next.set(product.id, product);
                return next;
            });
        } catch {
            // 回显失败时仍按 ID 展示，允许取消勾选
        }
    }, []);

    const resetForm = () => {
        setFormName("");
        setFormPriority(0);
        setFormMessage("");
        setFormActive(true);
        setSelectedSkinTypes([]);
        setSelectedConcerns([]);
        setSelectedPersonas([]);
        setSelectedProductIds([]);
        setSelectedProducts(new Map());
        setProductSearch("");
        setProductCategory("all");
        setOnlyNeedsConfig(false);
        setProductPage(1);
        setProducts([]);
        setProductsHasMore(false);
        setProductsLoadError("");
        setEditingRule(null);
    };

    const snapshotForm = (values: {
        name: string;
        priority: number;
        message: string;
        active: boolean;
        skinTypes: string[];
        concerns: string[];
        personas: string[];
        productIds: string[];
    }) => {
        formSnapshotRef.current = JSON.stringify(values);
    };

    const isFormDirty = () =>
        formSnapshotRef.current !==
        JSON.stringify({
            name: formName,
            priority: formPriority,
            message: formMessage,
            active: formActive,
            skinTypes: selectedSkinTypes,
            concerns: selectedConcerns,
            personas: selectedPersonas,
            productIds: selectedProductIds,
        });

    const closeModal = () => {
        setShowModal(false);
        setConfirmClose(false);
        resetForm();
    };

    const requestCloseModal = () => {
        if (submitting) return;
        if (isFormDirty()) {
            setConfirmClose(true);
            return;
        }
        closeModal();
    };

    const openCreate = () => {
        resetForm();
        snapshotForm({
            name: "",
            priority: 0,
            message: "",
            active: true,
            skinTypes: [],
            concerns: [],
            personas: [],
            productIds: [],
        });
        setShowModal(true);
    };

    const openEdit = (rule: RecommendationRule) => {
        const conditions = rule.conditions as {
            skinType?: string[];
            concern?: string[];
            persona?: string[];
        };
        // 过滤历史遗留的无效条件 key，避免编辑保存时被服务端拒绝
        const skinTypes = (conditions.skinType || []).filter((value) =>
            VALID_SKIN_TYPE_KEYS.has(value),
        );
        const concerns = (conditions.concern || []).filter((value) =>
            VALID_CONCERN_KEYS.has(value),
        );
        const personas = (conditions.persona || []).filter((value) =>
            VALID_PERSONA_KEYS.has(value),
        );
        const productIds = rule.productIds || [];
        setEditingRule(rule);
        setFormName(rule.name);
        setFormPriority(rule.priority);
        setFormMessage(rule.message || "");
        setFormActive(rule.active);
        setSelectedSkinTypes(skinTypes);
        setSelectedConcerns(concerns);
        setSelectedPersonas(personas);
        setSelectedProductIds(productIds);
        setSelectedProducts(new Map());
        setProductSearch("");
        setProductCategory("all");
        setOnlyNeedsConfig(false);
        setProductPage(1);
        setProducts([]);
        void fetchSelectedProducts(productIds);
        snapshotForm({
            name: rule.name,
            priority: rule.priority,
            message: rule.message || "",
            active: rule.active,
            skinTypes,
            concerns,
            personas,
            productIds,
        });
        setShowModal(true);
    };

    const toggleSelection = (
        value: string,
        list: string[],
        setList: (values: string[]) => void,
    ) => {
        setList(
            list.includes(value)
                ? list.filter((item) => item !== value)
                : [...list, value],
        );
    };

    const toggleProductSelection = (product: Product) => {
        if (
            !selectedProductIds.includes(product.id) &&
            selectedProductIds.length >= 200
        ) {
            toast.error("最多关联 200 个产品");
            return;
        }
        setSelectedProductIds((current) =>
            current.includes(product.id)
                ? current.filter((id) => id !== product.id)
                : [...current, product.id],
        );
        setSelectedProducts((prev) => {
            const next = new Map(prev);
            if (next.has(product.id)) next.delete(product.id);
            else next.set(product.id, product);
            return next;
        });
    };

    const removeSelectedProduct = (productId: string) => {
        setSelectedProductIds((current) => current.filter((id) => id !== productId));
        setSelectedProducts((prev) => {
            const next = new Map(prev);
            next.delete(productId);
            return next;
        });
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!formName.trim()) {
            toast.error("请填写规则名称");
            return;
        }
        if (
            selectedSkinTypes.length === 0 &&
            selectedConcerns.length === 0 &&
            selectedPersonas.length === 0
        ) {
            toast.error("请至少选择一个适用条件");
            return;
        }

        setSubmitting(true);
        let saved = false;
        try {
            const body = {
                name: formName.trim(),
                priority: Number.isFinite(Number(formPriority))
                    ? Math.trunc(Number(formPriority))
                    : 0,
                conditions: {
                    ...(selectedSkinTypes.length > 0 && {
                        skinType: selectedSkinTypes,
                    }),
                    ...(selectedConcerns.length > 0 && {
                        concern: selectedConcerns,
                    }),
                    ...(selectedPersonas.length > 0 && {
                        persona: selectedPersonas,
                    }),
                },
                // 空字符串传 null，允许清空已有推荐语
                message: formMessage.trim() ? formMessage.trim() : null,
                active: formActive,
                productIds: selectedProductIds,
            };
            const url = editingRule
                ? `/api/admin/recommendation-rules/${editingRule.id}`
                : "/api/admin/recommendation-rules";
            const res = await adminFetch(url, {
                method: editingRule ? "PUT" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                const payload = await res.json().catch(() => null);
                throw new Error(extractAdminErrorMessage(payload, "保存失败"));
            }
            saved = true;
            closeModal();
            toast.success(editingRule ? "规则已更新" : "规则已创建");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "保存失败");
        } finally {
            setSubmitting(false);
        }

        if (saved) {
            try {
                await fetchRules();
            } catch {
                toast.error("规则已保存，但列表刷新失败，请手动重试");
            }
        }
    };

    const toggleActive = async (rule: RecommendationRule) => {
        if (pendingToggleId) return;
        const previous = rules;
        setPendingToggleId(rule.id);
        setRules((current) =>
            current.map((item) =>
                item.id === rule.id ? { ...item, active: !item.active } : item,
            ),
        );
        try {
            const res = await adminFetch(
                `/api/admin/recommendation-rules/${rule.id}`,
                {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ active: !rule.active }),
                },
            );
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "状态更新失败"));
            }
        } catch (error) {
            setRules(previous);
            toast.error(error instanceof Error ? error.message : "状态更新失败，请稍后重试");
        } finally {
            setPendingToggleId(null);
        }
    };

    const handleDelete = async () => {
        if (!deleteTarget) return;
        try {
            const res = await adminFetch(
                `/api/admin/recommendation-rules/${deleteTarget.id}`,
                {
                    method: "DELETE",
                },
            );
            if (!res.ok) {
                throw new Error(await parseAdminErrorResponse(res, "删除失败"));
            }
            setRules((current) =>
                current.filter((item) => item.id !== deleteTarget.id),
            );
            toast.success("规则已删除");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "删除失败，请稍后重试");
        } finally {
            setDeleteTarget(null);
        }
    };

    const preview = useMemo(() => {
        const activeRules = rules.filter((rule) => rule.active);
        const matchedRules = activeRules
            .filter((rule) =>
                ruleMatches(
                    rule.conditions,
                    previewSkinType,
                    previewConcerns,
                    previewPersona || undefined,
                ),
            )
            .sort((a, b) => b.priority - a.priority);
        const winningPriority =
            matchedRules.length > 0 ? matchedRules[0].priority : null;
        const winningRules =
            winningPriority === null
                ? []
                : matchedRules.filter((rule) => rule.priority === winningPriority);
        const resolved = resolveMatchingRules(
            activeRules.map((rule) => ({
                priority: rule.priority,
                conditions: rule.conditions,
                message: rule.message,
                products: (rule.productIds || []).map((productId) => ({ productId })),
            })),
            previewSkinType,
            previewConcerns,
            previewPersona || undefined,
        );
        return {
            matchedRules,
            winningPriority,
            winningRules,
            forcedProductIds: [...resolved.forcedProductIds],
            messageByProductId: resolved.messageByProductId,
        };
    }, [rules, previewSkinType, previewConcerns, previewPersona]);

    const previewForcedKey = preview.forcedProductIds.join(",");
    useEffect(() => {
        if (!previewOpen || !previewForcedKey) return;
        const controller = new AbortController();
        const ids = previewForcedKey.split(",").filter(Boolean);
        if (ids.length === 0) return;
        adminFetch(`/api/admin/products?ids=${encodeURIComponent(ids.join(","))}`, {
            signal: controller.signal,
        })
            .then((res) => (res.ok ? res.json() : null))
            .then((data: { products?: Array<{ id: string; name: string }> } | null) => {
                const map = new Map<string, string>();
                for (const product of data?.products || []) {
                    map.set(product.id, product.name);
                }
                setPreviewProductNames(map);
            })
            .catch(() => {});
        return () => controller.abort();
    }, [previewOpen, previewForcedKey]);

    const productCategories = Array.from(
        new Set(products.map((product) => product.category).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, "zh-CN"));
    const normalizedProductSearch = productSearch.trim().toLowerCase();
    const filteredProducts = products.filter((product) => {
        if (
            productCategory !== "all" &&
            product.category !== productCategory
        ) {
            return false;
        }
        if (
            onlyNeedsConfig &&
            !needsRecommendationConfig(product)
        ) {
            return false;
        }
        return true;
    });

    const columns: Column<RecommendationRule>[] = [
        {
            key: "name",
            title: "规则",
            render: (_, rule) => (
                <div className="min-w-0">
                    <p
                        className="truncate font-medium text-foreground"
                        title={rule.name}
                    >
                        {rule.name}
                    </p>
                    {rule.message && (
                        <p
                            className="mt-0.5 truncate text-xs text-muted-foreground"
                            title={rule.message}
                        >
                            {rule.message}
                        </p>
                    )}
                </div>
            ),
        },
        {
            key: "priority",
            title: "优先级",
            width: "92px",
            render: (_, rule) => (
                <span className="font-mono text-sm tabular-nums text-foreground/75">
                    {rule.priority}
                </span>
            ),
        },
        {
            key: "conditions",
            title: "适用条件",
            render: (_, rule) => {
                const items = conditionBadges(rule);
                return items.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                        {items.map((item) => (
                            <Badge key={item.key} variant={item.variant}>
                                {item.label}
                            </Badge>
                        ))}
                    </div>
                ) : (
                    <span className="text-sm text-muted-foreground">—</span>
                );
            },
        },
        {
            key: "products",
            title: "关联产品",
            width: "100px",
            render: (_, rule) => (
                <span className="text-sm text-foreground/75">
                    {rule.productIds.length} 个
                </span>
            ),
        },
        {
            key: "active",
            title: "启用",
            width: "76px",
            render: (_, rule) => (
                <div className="flex items-center gap-1.5">
                    <Switch
                        checked={rule.active}
                        onChange={() => toggleActive(rule)}
                        disabled={pendingToggleId !== null}
                        aria-label={`启用 ${rule.name}`}
                    />
                    {pendingToggleId === rule.id && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                    )}
                </div>
            ),
        },
        {
            key: "actions",
            title: "操作",
            width: "112px",
            align: "right",
            render: (_, rule) => (
                <div className="flex items-center justify-end gap-0.5">
                    <IconButton
                        label={`编辑 ${rule.name}`}
                        onClick={() => openEdit(rule)}
                    >
                        <Pencil className="h-4 w-4" />
                    </IconButton>
                    {isSuperAdmin(role) && (
                        <IconButton
                            label={`删除 ${rule.name}`}
                            variant="danger"
                            onClick={() => setDeleteTarget(rule)}
                        >
                            <Trash2 className="h-4 w-4" />
                        </IconButton>
                    )}
                </div>
            ),
        },
    ];

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                title="推荐规则"
                description="配置肤质、诉求与人群标签对应的产品推荐优先级"
                actions={
                    <>
                        <Button
                            size="sm"
                            variant="outline"
                            leftIcon={<FlaskConical className="h-4 w-4" />}
                            onClick={() => {
                                setPreviewConcerns([]);
                                setPreviewPersona("");
                                setPreviewProductNames(new Map());
                                setPreviewOpen(true);
                            }}
                        >
                            规则预览
                        </Button>
                        <Button
                            size="sm"
                            leftIcon={<Plus className="h-4 w-4" />}
                            onClick={openCreate}
                        >
                            新建规则
                        </Button>
                    </>
                }
            />

            {loadError && (
                <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-danger/30 bg-brand-danger/10 px-4 py-3 text-sm text-brand-danger-strong"
                    role="alert"
                >
                    <span className="min-w-0">{loadError}</span>
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={loadData}
                        loading={loading}
                    >
                        重试
                    </Button>
                </div>
            )}

            <DataTable
                columns={columns}
                tableLayout="fixed"
                minWidth="860px"
                data={rules}
                loading={loading}
                rowKey="id"
                emptyText="暂无推荐规则"
                mobileCard={(rule) => (
                    <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="truncate font-medium text-foreground">
                                    {rule.name}
                                </p>
                                {rule.message && (
                                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                        {rule.message}
                                    </p>
                                )}
                            </div>
                            <div className="flex items-center gap-1.5">
                                <Switch
                                    checked={rule.active}
                                    onChange={() => toggleActive(rule)}
                                    disabled={pendingToggleId !== null}
                                    aria-label={`启用 ${rule.name}`}
                                />
                                {pendingToggleId === rule.id && (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                                )}
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-1">
                            {conditionBadges(rule).map((item) => (
                                <Badge key={item.key} variant={item.variant}>
                                    {item.label}
                                </Badge>
                            ))}
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-border/80 pt-2 text-xs text-muted-foreground">
                            <span>
                                优先级 {rule.priority} ·{" "}
                                {rule.productIds.length} 个产品
                            </span>
                            <div className="flex items-center gap-1">
                                <IconButton
                                    label={`编辑 ${rule.name}`}
                                    onClick={() => openEdit(rule)}
                                >
                                    <Pencil className="h-4 w-4" />
                                </IconButton>
                                {isSuperAdmin(role) && (
                                    <IconButton
                                        label={`删除 ${rule.name}`}
                                        variant="danger"
                                        onClick={() => setDeleteTarget(rule)}
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </IconButton>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            />

            <AdminModal
                isOpen={showModal}
                onClose={requestCloseModal}
                title={editingRule ? "编辑推荐规则" : "新建推荐规则"}
                titleId="recommendation-rule-modal-title"
                subtitle="配置规则条件、优先级与推荐产品"
                maxWidth="lg"
                disabled={submitting}
            >
                <form onSubmit={handleSubmit} className="space-y-5">
                    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
                        <Input
                            label="规则名称"
                            value={formName}
                            onChange={(event) =>
                                setFormName(event.target.value)
                            }
                            placeholder="例如：敏感肌修护推荐"
                            required
                        />
                        <Input
                            label="优先级"
                            type="number"
                            value={formPriority}
                            onChange={(event) =>
                                setFormPriority(Number(event.target.value))
                            }
                            hint="数值越大越优先"
                        />
                    </div>

                    <p className="rounded-lg border border-border/80 bg-brand-charcoal/[0.02] px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                        匹配规则：同一分类内为「任一满足」，不同分类之间需「同时满足」；
                        多条规则命中时只有最高优先级的规则生效（同优先级合并），更低优先级规则会被忽略。
                    </p>

                    <div>
                        <p className="mb-2 text-sm font-medium text-foreground/80">
                            肤质
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {SKIN_TYPE_OPTIONS.map((option) => (
                                <Button
                                    key={option.value}
                                    type="button"
                                    size="sm"
                                    variant={
                                        selectedSkinTypes.includes(option.value)
                                            ? "primary"
                                            : "outline"
                                    }
                                    onClick={() =>
                                        toggleSelection(
                                            option.value,
                                            selectedSkinTypes,
                                            setSelectedSkinTypes,
                                        )
                                    }
                                >
                                    {option.label}
                                </Button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <p className="mb-2 text-sm font-medium text-foreground/80">
                            主要诉求
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {RECOMMENDATION_CONCERNS.map((concern) => (
                                <Button
                                    key={concern.value}
                                    type="button"
                                    size="sm"
                                    variant={
                                        selectedConcerns.includes(concern.value)
                                            ? "primary"
                                            : "outline"
                                    }
                                    onClick={() =>
                                        toggleSelection(
                                            concern.value,
                                            selectedConcerns,
                                            setSelectedConcerns,
                                        )
                                    }
                                >
                                    {concern.label}
                                </Button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <p className="mb-2 text-sm font-medium text-foreground/80">
                            人群标签
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {RECOMMENDATION_PERSONAS.map((persona) => (
                                <Button
                                    key={persona.value}
                                    type="button"
                                    size="sm"
                                    variant={
                                        selectedPersonas.includes(persona.value)
                                            ? "primary"
                                            : "outline"
                                    }
                                    onClick={() =>
                                        toggleSelection(
                                            persona.value,
                                            selectedPersonas,
                                            setSelectedPersonas,
                                        )
                                    }
                                >
                                    {persona.label}
                                </Button>
                            ))}
                        </div>
                    </div>

                    <Textarea
                        label="推荐语"
                        value={formMessage}
                        onChange={(event) => setFormMessage(event.target.value)}
                        placeholder="向用户展示的推荐说明；命中该规则的产品会优先使用此文案，留空则使用产品推荐理由/算法模板"
                        rows={3}
                    />

                    <div>
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-medium text-foreground/80">
                                关联产品
                            </p>
                            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                                <input
                                    type="checkbox"
                                    checked={onlyNeedsConfig}
                                    onChange={(event) => setOnlyNeedsConfig(event.target.checked)}
                                    className="h-3.5 w-3.5 rounded border-border text-brand-primary focus:ring-brand-primary"
                                />
                                仅看当前列表中等配置的产品
                            </label>
                        </div>
                        {selectedProductIds.length > 0 && (
                            <div className="mb-2 rounded-lg border border-border/80 bg-brand-charcoal/[0.02] p-2">
                                <p className="mb-1.5 text-xs text-muted-foreground">
                                    已选择 {selectedProductIds.length} 个产品（可直接移除）
                                </p>
                                <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                                    {selectedProductIds.map((id) => {
                                        const product = selectedProducts.get(id);
                                        return (
                                            <span
                                                key={id}
                                                className="inline-flex max-w-full items-center gap-1 rounded-md bg-card px-2 py-1 text-xs text-foreground"
                                            >
                                                <span className="truncate" title={product?.name || id}>
                                                    {product?.name || `产品 ${id.slice(0, 8)}`}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => removeSelectedProduct(id)}
                                                    className="text-muted-foreground hover:text-brand-danger-strong"
                                                    aria-label={`移除 ${product?.name || id}`}
                                                >
                                                    ×
                                                </button>
                                            </span>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                        <div className="mb-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
                            <div className="relative">
                                <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                    aria-label="搜索产品名称"
                                    placeholder="搜索产品名称"
                                    value={productSearch}
                                    onChange={(event) => {
                                        setProductSearch(event.target.value);
                                        setProductPage(1);
                                    }}
                                    className="pl-9"
                                />
                            </div>
                            <Select
                                aria-label="按分类筛选产品"
                                options={[
                                    { value: "all", label: "全部分类" },
                                    ...productCategories.map((category) => ({
                                        value: category,
                                        label: category,
                                    })),
                                ]}
                                value={productCategory}
                                onChange={(event) =>
                                    setProductCategory(event.target.value)
                                }
                            />
                        </div>
                        <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border/80 p-2">
                            {productsLoadError ? (
                                <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-brand-danger-strong">
                                    <span>{productsLoadError}</span>
                                    <button
                                        type="button"
                                        className="underline"
                                        onClick={() => {
                                            setProductPage(1);
                                            setProductReloadKey((key) => key + 1);
                                        }}
                                    >
                                        重试
                                    </button>
                                </div>
                            ) : productsLoading && products.length === 0 ? (
                                <p className="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    正在加载产品...
                                </p>
                            ) : products.length === 0 ? (
                                <p className="px-2 py-1 text-xs text-muted-foreground">
                                    {productSearch.trim() ? "没有匹配的产品" : "暂无产品"}
                                </p>
                            ) : filteredProducts.length === 0 ? (
                                <p className="px-2 py-1 text-xs text-muted-foreground">
                                    当前筛选下没有匹配的产品
                                </p>
                            ) : (
                                filteredProducts.map((product) => (
                                    <label
                                        key={product.id}
                                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-brand-charcoal/[0.04]"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={selectedProductIds.includes(
                                                product.id,
                                            )}
                                            onChange={() => toggleProductSelection(product)}
                                            className="h-4 w-4 rounded border-border text-brand-primary focus:ring-brand-primary"
                                        />
                                        <span className="min-w-0 flex-1 truncate text-foreground">
                                            {product.name}
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {product.category}
                                        </span>
                                        <span
                                            className={cn(
                                                "shrink-0 text-xs",
                                                product.active
                                                    ? "text-brand-success"
                                                    : "text-muted-foreground",
                                            )}
                                        >
                                            {product.active
                                                ? "已上架"
                                                : "已下架"}
                                        </span>
                                    </label>
                                ))
                            )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span>
                                已选择 {selectedProductIds.length} 个产品
                                {(normalizedProductSearch ||
                                    productCategory !== "all" ||
                                    onlyNeedsConfig) &&
                                    ` · 当前筛选 ${filteredProducts.length} 个`}
                            </span>
                            {productsHasMore && (
                                <button
                                    type="button"
                                    className="font-medium text-brand-primary hover:underline disabled:opacity-50"
                                    disabled={productsLoading}
                                    onClick={() => setProductPage((page) => page + 1)}
                                >
                                    {productsLoading ? "加载中..." : "加载更多产品"}
                                </button>
                            )}
                        </div>
                    </div>

                    <Switch
                        label="启用此规则"
                        checked={formActive}
                        onChange={setFormActive}
                        description="停用后该规则不会参与推荐"
                    />

                    <FormActions>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={requestCloseModal}
                            disabled={submitting}
                        >
                            取消
                        </Button>
                        <Button type="submit" loading={submitting}>
                            {editingRule ? "保存修改" : "创建规则"}
                        </Button>
                    </FormActions>
                </form>
            </AdminModal>

            <ConfirmModal
                isOpen={!!deleteTarget}
                onClose={() => setDeleteTarget(null)}
                onConfirm={handleDelete}
                title="删除推荐规则"
                message={`确定要删除「${deleteTarget?.name ?? ""}」吗？此操作不可撤销。`}
                confirmText="确认删除"
                variant="danger"
            />

            <ConfirmModal
                isOpen={confirmClose}
                onClose={() => setConfirmClose(false)}
                onConfirm={closeModal}
                title="放弃未保存的修改"
                message="当前规则修改尚未保存，确定要关闭吗？"
                confirmText="放弃修改"
                cancelText="继续编辑"
                variant="warning"
            />

            <AdminModal
                isOpen={previewOpen}
                onClose={() => setPreviewOpen(false)}
                title="规则命中预览"
                titleId="recommendation-rule-preview-title"
                subtitle="模拟一个用户画像，查看会命中哪些启用规则及强制产品（仅预览规则命中关系）"
                maxWidth="lg"
            >
                <div className="space-y-4">
                    <div>
                        <p className="mb-2 text-sm font-medium text-foreground/80">肤质（单选）</p>
                        <div className="flex flex-wrap gap-2">
                            {SKIN_TYPE_OPTIONS.map((option) => (
                                <Button
                                    key={option.value}
                                    type="button"
                                    size="sm"
                                    variant={previewSkinType === option.value ? "primary" : "outline"}
                                    onClick={() => setPreviewSkinType(option.value)}
                                >
                                    {option.label}
                                </Button>
                            ))}
                        </div>
                    </div>
                    <div>
                        <p className="mb-2 text-sm font-medium text-foreground/80">主要诉求（可多选）</p>
                        <div className="flex flex-wrap gap-2">
                            {RECOMMENDATION_CONCERNS.map((concern) => (
                                <Button
                                    key={concern.value}
                                    type="button"
                                    size="sm"
                                    variant={previewConcerns.includes(concern.value) ? "primary" : "outline"}
                                    onClick={() =>
                                        toggleSelection(
                                            concern.value,
                                            previewConcerns,
                                            setPreviewConcerns,
                                        )
                                    }
                                >
                                    {concern.label}
                                </Button>
                            ))}
                        </div>
                    </div>
                    <div>
                        <p className="mb-2 text-sm font-medium text-foreground/80">人群标签（可选）</p>
                        <div className="flex flex-wrap gap-2">
                            {RECOMMENDATION_PERSONAS.map((persona) => (
                                <Button
                                    key={persona.value}
                                    type="button"
                                    size="sm"
                                    variant={previewPersona === persona.value ? "primary" : "outline"}
                                    onClick={() =>
                                        setPreviewPersona((current) =>
                                            current === persona.value ? "" : persona.value,
                                        )
                                    }
                                >
                                    {persona.label}
                                </Button>
                            ))}
                        </div>
                    </div>

                    <div className="rounded-xl border border-border/80 bg-brand-charcoal/[0.02] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-medium text-foreground">预览结果</p>
                            {preview.winningPriority !== null && (
                                <Badge variant="primary">最高优先级 {preview.winningPriority}</Badge>
                            )}
                        </div>
                        {preview.matchedRules.length === 0 ? (
                            <p className="mt-2 text-sm text-muted-foreground">
                                未命中任何启用规则，将回退到算法评分推荐。
                            </p>
                        ) : (
                            <div className="mt-3 space-y-3">
                                <div className="space-y-1.5">
                                    {preview.matchedRules.map((rule) => {
                                        const winning = preview.winningRules.some(
                                            (item) => item.id === rule.id,
                                        );
                                        return (
                                            <div
                                                key={rule.id}
                                                className={cn(
                                                    "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                                                    winning
                                                        ? "border-brand-primary/30 bg-brand-primary/[0.05]"
                                                        : "border-border/80 bg-card opacity-70",
                                                )}
                                            >
                                                <div className="min-w-0">
                                                    <span className="font-medium text-foreground">
                                                        {rule.name}
                                                    </span>
                                                    <span className="ml-2 text-muted-foreground">
                                                        优先级 {rule.priority} · {rule.productIds.length} 个产品
                                                    </span>
                                                </div>
                                                <Badge variant={winning ? "primary" : "secondary"} size="sm">
                                                    {winning ? "生效" : "被更高优先级覆盖"}
                                                </Badge>
                                            </div>
                                        );
                                    })}
                                </div>
                                <div>
                                    <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                                        生效规则强制产品（{preview.forcedProductIds.length}）
                                    </p>
                                    {preview.forcedProductIds.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">未关联产品</p>
                                    ) : (
                                        <ul className="space-y-1 rounded-lg border border-border/80 bg-card p-2 text-xs">
                                            {preview.forcedProductIds.map((id) => (
                                                <li key={id} className="flex flex-wrap items-center justify-between gap-2">
                                                    <span className="truncate text-foreground">
                                                        {previewProductNames.get(id) || `产品 ${id.slice(0, 8)}`}
                                                    </span>
                                                    {preview.messageByProductId.get(id) && (
                                                        <span className="max-w-full truncate text-muted-foreground" title={preview.messageByProductId.get(id)}>
                                                            推荐语：{preview.messageByProductId.get(id)}
                                                        </span>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                                        注：C 端实际推荐仍会过滤未上架/已删除产品并执行孕期/过敏/精华品类限制，同优先级规则合并生效。
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </AdminModal>
        </div>
    );
}
