import type { Metadata } from "next";
import { Suspense } from "react";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "数据总览",
    description: "NIHPLOD 管理后台 — 数据总览与统计。",
    robots: { index: false, follow: false },
};

import { redirect } from "next/navigation";
import { Loader2 } from "lucide-react";
import AdminSidebar from "@/components/admin/AdminSidebar";

import { verifyAdminSession } from "@/lib/admin-auth";
import { getAdminTotpEnforcementDate } from "@/lib/admin-policy";

export default async function AdminDashboardLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const admin = await verifyAdminSession();

    if (!admin) {
        redirect("/admin/login");
    }

    const totpDeadline = getAdminTotpEnforcementDate();
    // eslint-disable-next-line react-hooks/purity
    const nowMs = Date.now();
    const showTotpWarning =
        admin.authSource === "sso" &&
        admin.mainTotpEnabled === false &&
        totpDeadline !== null &&
        totpDeadline.getTime() > nowMs;
    const totpDeadlineLabel = totpDeadline
        ? totpDeadline.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })
        : "";
    const mainAdminBase = (
        process.env.NEXT_PUBLIC_MAIN_ADMIN_URL || "https://nihplod.cn/admin"
    ).replace(/\/+$/, "");

    return (
            <div className="flex h-screen bg-card text-foreground font-sans">
                <a
                    href="#admin-main-content"
                    className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-[9999] focus:px-4 focus:py-2 focus:bg-brand-primary focus:text-white focus:rounded-lg focus:text-sm"
                >
                    跳转到主内容
                </a>
                <AdminSidebar />
                <main
                    id="admin-main-content"
                    className="flex-1 overflow-y-auto px-4 pb-6 pt-20 sm:px-6 lg:pb-8 lg:pr-8 lg:pt-6 md:pt-6"
                >
                    <div className="mx-auto w-full max-w-7xl">
                        {showTotpWarning && (
                                <div className="mb-4 rounded-xl border border-brand-warning/30 bg-brand-warning/10 px-4 py-3 text-sm text-brand-bronze-dark">
                                    您尚未开启 NIHPLOD 主站二次验证，{totpDeadlineLabel}
                                    后将无法访问测肤后台。
                                    <a
                                        href={`${mainAdminBase}/settings/totp`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="ml-1 font-medium underline underline-offset-2"
                                    >
                                        前往主站开启
                                    </a>
                                </div>
                            )}
                        <Suspense
                            fallback={
                                <div className="flex items-center justify-center h-full">
                                    <Loader2 className="h-8 w-8 animate-spin text-brand-primary" />
                                </div>
                            }
                        >
                            {children}
                        </Suspense>
                    </div>
                </main>
            </div>
    );
}
