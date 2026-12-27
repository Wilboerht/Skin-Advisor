import { headers } from "next/headers";
import AdminLoginClient from "./AdminLoginClient";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
    // 显式读取请求头，确保 env 开关在运行时判断，而不是构建期静态化
    await headers();
    const localLoginEnabled = process.env["ADMIN_LOCAL_LOGIN_ENABLED"] === "true";
    const breakGlassEnabled = process.env["ADMIN_BREAK_GLASS_ENABLED"] === "true";
    return (
        <AdminLoginClient
            localLoginEnabled={localLoginEnabled}
            breakGlassEnabled={breakGlassEnabled}
        />
    );
}
