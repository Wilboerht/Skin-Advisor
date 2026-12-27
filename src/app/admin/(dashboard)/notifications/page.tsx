import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { verifyAdminSession } from "@/lib/admin-auth";
import NotificationsClient from "@/components/admin/NotificationsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "通知运维",
    robots: { index: false, follow: false },
};

export default async function AdminNotificationsPage() {
    const admin = await verifyAdminSession();
    if (!admin) redirect("/admin/login");
    return <NotificationsClient role={admin.role} />;
}
