import { NextResponse } from "next/server";
import { requireRole } from "@/lib/admin-auth";
import { AdminRole } from "@/lib/permissions";

// POST /api/admin/upload
// 产品图片统一由主站同步维护，子站管理端上传接口已停用（保留 410 明确提示调用方）。
export const POST = requireRole(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)(async () => {
    return NextResponse.json(
        {
            error: "产品图片由主站同步维护，子站上传接口已停用",
            code: "UPLOAD_DISABLED",
        },
        { status: 410 }
    );
});
