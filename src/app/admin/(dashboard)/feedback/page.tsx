import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { verifyAdminSession } from "@/lib/admin-auth";
import ProductFeedbackClient from "@/components/admin/ProductFeedbackClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "商品反馈",
    robots: { index: false, follow: false },
};

export default async function AdminProductFeedbackPage() {
    const admin = await verifyAdminSession();
    if (!admin) redirect("/admin/login");
    return <ProductFeedbackClient role={admin.role} />;
}
