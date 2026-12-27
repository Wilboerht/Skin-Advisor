import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { verifyAdminSession } from "@/lib/admin-auth";
import DeletedUsersClient from "@/components/admin/DeletedUsersClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "已删除用户",
    robots: { index: false, follow: false },
};

export default async function AdminDeletedUsersPage() {
    const admin = await verifyAdminSession();
    if (!admin) redirect("/admin/login");
    return <DeletedUsersClient role={admin.role} />;
}
