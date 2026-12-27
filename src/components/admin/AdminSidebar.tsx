"use client";

import { adminFetch } from "@/lib/admin-fetch";
import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
    Menu,
    X,
    Package,
    LogOut,
    ChevronLeft,
    ChevronRight,
    Users,
    Shield,
    Download,
    Activity,
    Wand2,
    BarChart3,
    LayoutDashboard,
    Filter,
    BellRing,
    MessageSquare,
    UserX,
} from "lucide-react";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";

const BASE_MENU_ITEMS = [
    { href: "/admin", label: "仪表盘", icon: LayoutDashboard },
    { href: "/admin/funnel", label: "转化漏斗", icon: Filter },
    { href: "/admin/products", label: "产品管理", icon: Package },
    { href: "/admin/feedback", label: "商品反馈", icon: MessageSquare },
    { href: "/admin/recommendation-rules", label: "推荐规则", icon: Wand2 },
    { href: "/admin/ai-costs", label: "AI成本", icon: BarChart3 },
    { href: "/admin/report-quality", label: "报告质量", icon: Activity },
    { href: "/admin/users", label: "用户管理", icon: Users },
    { href: "/admin/deleted-users", label: "已删除用户", icon: UserX },
    { href: "/admin/notifications", label: "通知运维", icon: BellRing },
    { href: "/admin/audit-logs", label: "安全审计", icon: Shield },
    { href: "/admin/exports", label: "数据导出", icon: Download },
];

interface AdminMe {
    id: string;
    name: string;
    username: string;
    role: string;
}

export default function AdminSidebar() {
    const pathname = usePathname();
    const router = useRouter();
    const [collapsed, setCollapsed] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [admin, setAdmin] = useState<AdminMe | null>(null);
    const [loggingOut, setLoggingOut] = useState(false);
    const isMobile = useIsMobile();
    const toast = useToast();

    useEffect(() => {
        // 移动端点击导航后自动收起侧栏
        setMobileOpen(false);
    }, [pathname]);

    useEffect(() => {
        if (!mobileOpen) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setMobileOpen(false);
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [mobileOpen]);

    useEffect(() => {
        // 只在挂载时拉取一次：导航不应重复请求 /api/admin/auth/me
        const controller = new AbortController();
        // adminFetch 统一拦截 401：会话过期时自动跳转 /admin/login
        adminFetch("/api/admin/auth/me", { signal: controller.signal })
            .then((res) => (res.ok ? res.json() : null))
            .then((data: { user?: AdminMe } | null) => {
                if (data?.user) setAdmin(data.user);
            })
            .catch(() => {});
        return () => controller.abort();
    }, []);

    // 管理员账号统一由主站管理，子站不再提供管理员管理入口
    const menuItems = BASE_MENU_ITEMS;

    const handleLogout = async () => {
        if (loggingOut) return;
        setLoggingOut(true);
        try {
            const res = await fetch("/api/admin/auth/logout", {
                method: "POST",
            });
            if (!res.ok) {
                const payload = await res.json().catch(() => null) as { error?: string } | null;
                throw new Error(payload?.error || "退出登录失败，请稍后重试");
            }
            router.push("/admin/login");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "退出登录失败，请稍后重试");
        } finally {
            setLoggingOut(false);
        }
    };

    const roleLabel = admin?.role === "super_admin" ? "超级管理员" : "管理员";
    const pageTitle =
        menuItems.find((item) =>
            item.href === "/admin"
                ? pathname === "/admin"
                : pathname === item.href ||
                  pathname.startsWith(`${item.href}/`),
        )?.label || "管理后台";

    return (
        <>
            <header className="fixed inset-x-0 top-0 z-[60] flex h-14 items-center gap-3 border-b border-border/80 bg-card/95 px-4 md:hidden">
                <button
                    className="-ml-2 flex h-11 w-11 items-center justify-center rounded-lg text-foreground/75 transition-colors hover:bg-brand-charcoal/[0.05] hover:text-foreground"
                    onClick={() => setMobileOpen(!mobileOpen)}
                    aria-label={mobileOpen ? "关闭菜单" : "打开菜单"}
                    aria-expanded={mobileOpen}
                >
                    {mobileOpen ? (
                        <X className="h-5 w-5" />
                    ) : (
                        <Menu className="h-5 w-5" />
                    )}
                </button>
                <span className="text-sm font-semibold text-foreground">
                    {pageTitle}
                </span>
            </header>

            {mobileOpen && (
                <button
                    type="button"
                    aria-label="关闭菜单"
                    className="fixed inset-0 z-40 bg-black/50 md:hidden"
                    onClick={() => setMobileOpen(false)}
                />
            )}

            <div
                aria-hidden={isMobile && !mobileOpen ? true : undefined}
                inert={isMobile && !mobileOpen ? true : undefined}
                className={cn(
                    "z-20 flex h-full flex-col border-r border-border/80 bg-card text-foreground transition-[width,transform,visibility] duration-300 ease-in-out motion-reduce:transition-none",
                    collapsed ? "w-16" : "w-60",
                    "max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:w-60",
                    mobileOpen
                        ? "max-md:visible max-md:translate-x-0"
                        : "max-md:invisible max-md:-translate-x-full",
                )}
            >
                <div
                    className={cn(
                        "flex h-16 items-center justify-center border-b border-border/80 px-3",
                    )}
                >
                    <div className="flex items-center gap-2.5 overflow-hidden">
                        <div className="relative flex shrink-0 items-center justify-center">
                            {collapsed ? (
                                <span className="font-sans text-xl font-bold text-brand-primary">
                                    N
                                </span>
                            ) : (
                                <Image
                                    src="/NIHPLOD-logo.svg"
                                    alt="NIHPLOD"
                                    width={84}
                                    height={21}
                                    className="h-[21px] w-auto transition-all duration-300"
                                    priority
                                />
                            )}
                        </div>
                        {!collapsed && (
                            <div className="flex items-center gap-2 shrink-0">
                                <div className="w-px h-3.5 bg-brand-charcoal/15" />
                                <span className="whitespace-nowrap text-sm font-medium tracking-tight text-foreground">
                                    管理后台
                                </span>
                            </div>
                        )}
                    </div>
                </div>

                <nav
                    className="flex-1 space-y-1 overflow-y-auto px-3 py-2"
                    aria-label="管理导航"
                >
                    {!collapsed && (
                        <div className="px-3 mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            功能导航
                        </div>
                    )}
                    {menuItems.map((item) => {
                        const isActive =
                            item.href === "/admin"
                                ? pathname === "/admin"
                                : pathname === item.href ||
                                  pathname.startsWith(`${item.href}/`);
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                aria-current={isActive ? "page" : undefined}
                                aria-label={collapsed ? item.label : undefined}
                                className={cn(
                                    "group flex items-center rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                                    isActive
                                        ? "bg-brand-primary/10 font-medium text-brand-primary"
                                        : "text-foreground/75 hover:bg-brand-charcoal/[0.04] hover:text-foreground",
                                    collapsed ? "justify-center" : "",
                                )}
                                title={collapsed ? item.label : undefined}
                            >
                                <item.icon
                                    className={cn(
                                        "h-4 w-4 flex-shrink-0 transition-colors",
                                        isActive
                                            ? "text-brand-primary"
                                            : "text-foreground/75 group-hover:text-foreground",
                                        collapsed ? "mr-0" : "mr-3",
                                    )}
                                />
                                {!collapsed && <span>{item.label}</span>}
                            </Link>
                        );
                    })}
                </nav>

                <div className="px-3 pb-2 pt-2 border-t border-border/80">
                    <button
                        type="button"
                        onClick={() => setCollapsed(!collapsed)}
                        aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
                        aria-expanded={!collapsed}
                        className={cn(
                            "flex w-full items-center rounded-lg px-3 py-2 text-sm font-medium text-foreground/75 hover:bg-brand-charcoal/[0.05] hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                            collapsed ? "justify-center" : "",
                        )}
                        title={collapsed ? "展开" : "收起"}
                    >
                        {collapsed ? (
                            <ChevronRight className="h-4 w-4" />
                        ) : (
                            <ChevronLeft className="h-4 w-4 mr-3" />
                        )}
                        {!collapsed && <span>收起侧边栏</span>}
                    </button>
                </div>

                {admin && !collapsed && (
                    <div className="px-3 pb-3 border-t border-border/80">
                        <div className="flex items-center gap-3 px-3 pt-3">
                            <div className="w-8 h-8 rounded-full bg-brand-charcoal/10 flex items-center justify-center shrink-0">
                                <span className="text-xs font-bold text-foreground/75">
                                    {(admin.name || admin.username)
                                        .charAt(0)
                                        .toUpperCase()}
                                </span>
                            </div>
                            <div className="min-w-0">
                                <div className="text-sm font-medium text-foreground truncate">
                                    {admin.name || admin.username}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    {roleLabel}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                <div className="p-3">
                    <button
                        type="button"
                        onClick={handleLogout}
                        disabled={loggingOut}
                        aria-label={collapsed ? "退出登录" : undefined}
                        className={cn(
                            "flex w-full items-center rounded-lg px-3 py-2 text-sm font-medium text-foreground/75 hover:bg-brand-charcoal/[0.05] hover:text-brand-danger-strong transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
                            collapsed ? "justify-center" : "",
                        )}
                        title={collapsed ? "退出登录" : undefined}
                    >
                        <LogOut
                            className={cn(
                                "h-4 w-4",
                                collapsed ? "mr-0" : "mr-3",
                            )}
                        />
                        {!collapsed && <span>{loggingOut ? "退出中..." : "退出登录"}</span>}
                    </button>
                </div>
            </div>
        </>
    );
}
