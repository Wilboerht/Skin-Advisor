import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireRole, getClientInfo, logAdminAction } from "@/lib/admin-auth";
import { canExportPII, AdminRole } from "@/lib/permissions";
import { rateLimit, getClientIP } from "@/lib/ratelimit";
import { parseBeijingDate } from "@/lib/time";
import { extractSessionStats } from "@/lib/session-archive";
import { logger } from "@/lib/logger";

// GET /api/admin/export?type=products|users|sessions|audit-logs|whitepaper
// Restricted to super_admin and admin
// PII exports (users, sessions, audit-logs) restricted to super_admin only
// whitepaper 为脱敏群体统计数据（无身份标识、无敏感问卷字段），admin 可导出
export const maxDuration = 60;

export const GET = requireRole(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)(async (request, { admin }) => {
    // Rate limit
    const ip = getClientIP(request);
    const limitResult = await rateLimit(`admin-export-${ip}`, "default", { maxRequests: 10, windowMs: 60 * 1000 });
    if (!limitResult.success) {
        return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const type = request.nextUrl.searchParams.get("type") || "products";

    // Sensitive exports (PII) require super_admin
    if (
        (type === "users" || type === "sessions" || type === "audit-logs" || type === "product-feedback") &&
        !canExportPII(admin.role)
    ) {
        return NextResponse.json({ error: "Forbidden - super_admin required for this export" }, { status: 403 });
    }

    const escapeCSV = (val: unknown) => {
        let str = String(val ?? "");
        // Defend against CSV injection: prefix dangerous characters with apostrophe。
        // 允许前导空白（Excel 会忽略空白后执行公式），但不要把普通的 0/百分号误伤。
        const DANGEROUS_PREFIXES = /^\s*[=+\-@\t\r|]/;
        if (DANGEROUS_PREFIXES.test(str)) {
            str = "'" + str;
        }
        if (
            str.includes(",") ||
            str.includes('"') ||
            str.includes("\n") ||
            str.includes("\r")
        ) {
            return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
    };

    try {
        let data: unknown[][] = [];
        let filename = "";
        let headers: string[] = [];
        // 截断标注：达到 take 上限时在响应头与文件名中显式标注，避免静默丢数据
        let truncated = false;
        let rowLimit = 0;
        let auditFilters: Record<string, string | null> | null = null;

        switch (type) {
            case "products":
                const productsRaw = await prisma.product.findMany({
                    // 只取导出列，避免 5000 条完整产品（图片/长文本/JSON）全部进内存
                    select: {
                        id: true,
                        name: true,
                        category: true,
                        price: true,
                        active: true,
                        featured: true,
                        createdAt: true,
                    },
                    orderBy: { createdAt: "desc" },
                    take: 5001, // Hard limit to prevent memory exhaustion（多取 1 条用于准确判断截断）
                });
                const products = productsRaw.slice(0, 5000);
                headers = ["ID", "Name", "Category", "Price", "Active", "Featured", "Created"];
                data = products.map((p) => [
                    p.id,
                    p.name,
                    p.category,
                    p.price,
                    p.active ? "Yes" : "No",
                    p.featured ? "Yes" : "No",
                    new Date(p.createdAt).toISOString(),
                ]);
                filename = `products_export_${new Date().toISOString().split("T")[0]}.csv`;
                rowLimit = 5000;
                truncated = productsRaw.length > rowLimit;
                break;

            case "users":
                const usersRaw = await prisma.user.findMany({
                    // 显式白名单：导出不需要密码哈希、tokenVersion 等字段
                    select: {
                        id: true,
                        email: true,
                        phoneNumber: true,
                        name: true,
                        role: true,
                        createdAt: true,
                        _count: { select: { advisorSessions: true } },
                    },
                    orderBy: { createdAt: "desc" },
                    take: 5001, // Hard limit to prevent memory exhaustion
                });
                const users = usersRaw.slice(0, 5000);
                headers = ["ID", "Email", "Phone", "Name", "Role", "Tests Taken", "Created"];
                data = users.map((u) => [
                    u.id,
                    u.email || "",
                    u.phoneNumber || "",
                    u.name || "",
                    u.role,
                    u._count.advisorSessions,
                    new Date(u.createdAt).toISOString(),
                ]);
                filename = `users_export_${new Date().toISOString().split("T")[0]}.csv`;
                rowLimit = 5000;
                truncated = usersRaw.length > rowLimit;
                break;

            case "sessions":
                const sessionsRaw = await prisma.advisorSession.findMany({
                    orderBy: { createdAt: "desc" },
                    take: 1001, // Limit to last 1000（多取 1 条判断截断）
                    // 显式白名单：不含 analysisResult/answers/interactions 等大 JSON，
                    // 避免导出时把完整报告/问卷全部读进内存
                    select: {
                        id: true,
                        province: true,
                        deviceType: true,
                        startedAt: true,
                        completedAt: true,
                        resultShared: true,
                        user: { select: { email: true, phoneNumber: true, name: true } },
                    },
                });
                const sessions = sessionsRaw.slice(0, 1000);
                headers = ["ID", "User Email", "User Phone", "User Name", "Province", "Device", "Started", "Completed", "Shared"];
                data = sessions.map((s) => [
                    s.id,
                    s.user?.email || "Guest",
                    s.user?.phoneNumber || "",
                    s.user?.name || "",
                    s.province || "",
                    s.deviceType || "",
                    s.startedAt ? new Date(s.startedAt).toISOString() : "",
                    s.completedAt ? new Date(s.completedAt).toISOString() : "",
                    s.resultShared ? "Yes" : "No",
                ]);
                filename = `sessions_export_${new Date().toISOString().split("T")[0]}.csv`;
                rowLimit = 1000;
                truncated = sessionsRaw.length > rowLimit;
                break;

            case "whitepaper": {
                // 白皮书群体统计：每行一条已完成测肤的脱敏统计字段（热层+冷层通吃）。
                // 不含任何身份标识（userId/邮箱/昵称）与敏感问卷字段（过敏史/孕期/医美等），
                // 地域粒度只到省级，供《NIHPLOD 中国女性白皮书》等群体统计使用。
                // 采用流式响应：分批查询并逐批写出，避免 2 万行整包驻留内存与网关超时。
                const whitepaperHeaders = [
                    "CompletedAt", "SkinType(AI)", "Persona", "OverallScore",
                    "Wrinkles", "WaterOil", "Spots", "Texture",
                    "AgeRange", "Budget", "SkinType(Self)", "PrimaryConcern",
                    "Province", "ScanMode", "Shared", "ShareChannel", "UTMSource", "DataLayer",
                ];
                type StatsSession = {
                    id: string;
                    completedAt: Date | null;
                    answers: unknown;
                    analysisResult: unknown;
                    faceScanUsed: boolean;
                    faceScanSkipped: boolean;
                    province: string | null;
                    shareMethod: string | null;
                    resultShared: boolean;
                    archivedAt: Date | null;
                    utmSource: string | null;
                };
                const toWhitepaperRow = (s: StatsSession): unknown[] => {
                    const st = extractSessionStats(s.analysisResult, s.answers);
                    return [
                        s.completedAt ? new Date(s.completedAt).toISOString() : "",
                        st.skinTypeLabel || "",
                        st.persona || "",
                        st.overallScore ?? "",
                        st.dimensions?.wrinkles ?? "",
                        st.dimensions?.waterOil ?? "",
                        st.dimensions?.spots ?? "",
                        st.dimensions?.texture ?? "",
                        st.ageRange || "",
                        st.budget || "",
                        st.selfSkinType || "",
                        st.primaryConcern || "",
                        s.province || "",
                        s.faceScanUsed ? "face-scan" : s.faceScanSkipped ? "questionnaire-only" : "unknown",
                        s.resultShared ? "Yes" : "No",
                        s.shareMethod || "",
                        s.utmSource || "",
                        s.archivedAt ? "cold" : "hot",
                    ];
                };

                const WHITEPAPER_LIMIT = 20000;
                const WHITEPAPER_BATCH = 500;
                const totalCompleted = await prisma.advisorSession.count({
                    where: { completedAt: { not: null } },
                });
                const exportCount = Math.min(totalCompleted, WHITEPAPER_LIMIT);
                const whitepaperTruncated = totalCompleted > WHITEPAPER_LIMIT;
                let whitepaperFilename = `whitepaper_stats_${new Date().toISOString().split("T")[0]}.csv`;
                if (whitepaperTruncated) {
                    whitepaperFilename = whitepaperFilename.replace(
                        /\.csv$/i,
                        `_truncated_first_${WHITEPAPER_LIMIT}.csv`
                    );
                }

                await logAdminAction({
                    adminId: admin.adminId,
                    action: "export",
                    resource: "Whitepaper",
                    details: {
                        count: exportCount,
                        truncated: whitepaperTruncated,
                        rowLimit: WHITEPAPER_LIMIT,
                        streaming: true,
                    },
                    ...getClientInfo(request),
                });

                const encoder = new TextEncoder();
                const stream = new ReadableStream<Uint8Array>({
                    async start(controller) {
                        const writeLine = (row: unknown[]) => {
                            controller.enqueue(
                                encoder.encode(row.map(escapeCSV).join(",") + "\n")
                            );
                        };
                        try {
                            writeLine(whitepaperHeaders);
                            let written = 0;
                            let cursorId: string | undefined;
                            while (written < WHITEPAPER_LIMIT) {
                                const batch = await prisma.advisorSession.findMany({
                                    where: { completedAt: { not: null } },
                                    orderBy: [{ completedAt: "asc" }, { id: "asc" }],
                                    take: Math.min(WHITEPAPER_BATCH, WHITEPAPER_LIMIT - written),
                                    ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
                                    select: {
                                        id: true,
                                        completedAt: true,
                                        answers: true,
                                        analysisResult: true,
                                        faceScanUsed: true,
                                        faceScanSkipped: true,
                                        province: true,
                                        shareMethod: true,
                                        resultShared: true,
                                        archivedAt: true,
                                        utmSource: true,
                                    },
                                });
                                if (batch.length === 0) break;
                                for (const session of batch) {
                                    writeLine(toWhitepaperRow(session));
                                }
                                written += batch.length;
                                cursorId = batch[batch.length - 1].id;
                                if (batch.length < WHITEPAPER_BATCH) break;
                            }
                            controller.close();
                        } catch (streamError) {
                            logger.error("Whitepaper export stream error:", streamError);
                            controller.error(streamError);
                        }
                    },
                });

                return new NextResponse(stream, {
                    headers: {
                        "Content-Type": "text/csv; charset=utf-8",
                        "Content-Disposition": `attachment; filename="${whitepaperFilename}"; filename*=UTF-8''${encodeURIComponent(whitepaperFilename)}`,
                        "Cache-Control": "no-store",
                        ...(whitepaperTruncated
                            ? {
                                "X-Export-Truncated": "true",
                                "X-Export-Row-Limit": String(WHITEPAPER_LIMIT),
                            }
                            : {}),
                    },
                });
            }

            case "product-feedback": {
                const q = (request.nextUrl.searchParams.get("q") || "").trim().slice(0, 100);
                const ratingRaw = request.nextUrl.searchParams.get("rating");
                const rating = ratingRaw && /^[1-5]$/.test(ratingRaw) ? Number(ratingRaw) : null;
                auditFilters = { q: q || null, rating: rating ? String(rating) : null };
                const andConditions: Record<string, unknown>[] = [];
                if (rating) andConditions.push({ rating });
                if (q) {
                    andConditions.push({
                        OR: [
                            { productId: q },
                            { product: { name: { contains: q, mode: "insensitive" } } },
                        ],
                    });
                }
                const feedbackWhere = andConditions.length > 0 ? { AND: andConditions } : {};
                const feedbackRaw = await prisma.productFeedback.findMany({
                    where: feedbackWhere,
                    orderBy: { createdAt: "desc" },
                    take: 5001,
                    select: {
                        id: true,
                        rating: true,
                        skinFeel: true,
                        effect: true,
                        repurchase: true,
                        note: true,
                        createdAt: true,
                        sessionId: true,
                        product: { select: { id: true, name: true, category: true } },
                        user: { select: { id: true, name: true, email: true, phoneNumber: true } },
                    },
                });
                const feedbacks = feedbackRaw.slice(0, 5000);
                headers = [
                    "ID", "UserID", "UserName", "UserEmail", "UserPhone",
                    "ProductID", "ProductName", "ProductCategory",
                    "Rating", "SkinFeel", "Effect", "Repurchase", "Note",
                    "SessionID", "CreatedAt",
                ];
                data = feedbacks.map((item) => [
                    item.id,
                    item.user.id,
                    item.user.name || "",
                    item.user.email || "",
                    item.user.phoneNumber || "",
                    item.product.id,
                    item.product.name,
                    item.product.category,
                    item.rating,
                    item.skinFeel || "",
                    item.effect || "",
                    item.repurchase === null ? "" : item.repurchase ? "Yes" : "No",
                    item.note || "",
                    item.sessionId || "",
                    new Date(item.createdAt).toISOString(),
                ]);
                filename = `product_feedback_export_${new Date().toISOString().split("T")[0]}.csv`;
                rowLimit = 5000;
                truncated = feedbackRaw.length > rowLimit;
                break;
            }

            case "audit-logs":
                const startDate = request.nextUrl.searchParams.get("startDate") || undefined;
                const endDate = request.nextUrl.searchParams.get("endDate") || undefined;
                const adminId = request.nextUrl.searchParams.get("adminId") || undefined;
                const action = request.nextUrl.searchParams.get("action") || undefined;
                const resource = request.nextUrl.searchParams.get("resource") || undefined;
                const where: {
                    createdAt?: { gte?: Date; lte?: Date };
                    adminId?: string;
                    action?: string;
                    resource?: string;
                } = {};
                if (adminId && adminId !== "all") where.adminId = adminId;
                if (action && action !== "all") where.action = action;
                if (resource && resource !== "all") where.resource = resource;
                auditFilters = {
                    adminId: adminId || null,
                    action: action || null,
                    resource: resource || null,
                    startDate: startDate || null,
                    endDate: endDate || null,
                };
                if (startDate) {
                    // 固定按北京时间零点解析；非法日期返回 400 而非 Invalid Date 导致 500
                    const d = parseBeijingDate(startDate);
                    if (!d) {
                        return NextResponse.json({ error: "Invalid startDate" }, { status: 400 });
                    }
                    where.createdAt = { ...where.createdAt, gte: d };
                }
                if (endDate) {
                    const d = parseBeijingDate(endDate);
                    if (!d) {
                        return NextResponse.json({ error: "Invalid endDate" }, { status: 400 });
                    }
                    // 包含结束日全天（北京时间次日零点）
                    where.createdAt = { ...where.createdAt, lte: new Date(d.getTime() + 24 * 60 * 60 * 1000) };
                }
                if (startDate && endDate) {
                    const startParsed = parseBeijingDate(startDate);
                    const endParsed = parseBeijingDate(endDate);
                    if (startParsed && endParsed && endParsed.getTime() < startParsed.getTime()) {
                        return NextResponse.json({ error: "开始日期不能晚于结束日期" }, { status: 400 });
                    }
                }
                const auditLogsRaw = await prisma.adminAuditLog.findMany({
                    where,
                    orderBy: { createdAt: "desc" },
                    take: 5001,
                    include: {
                        admin: { select: { username: true, name: true } }
                    }
                });
                const auditLogs = auditLogsRaw.slice(0, 5000);
                headers = ["ID", "Admin", "Action", "Resource", "ResourceID", "Details", "IP", "CreatedAt"];
                data = auditLogs.map((log) => [
                    log.id,
                    log.admin?.name || log.admin?.username || "System",
                    log.action,
                    log.resource,
                    log.resourceId || "",
                    JSON.stringify(log.details || {}),
                    log.ip || "",
                    new Date(log.createdAt).toISOString(),
                ]);
                filename = `audit_logs_export_${new Date().toISOString().split("T")[0]}.csv`;
                rowLimit = 5000;
                truncated = auditLogsRaw.length > rowLimit;
                break;

            default:
                return NextResponse.json({ error: "Invalid export type" }, { status: 400 });
        }

        // Convert to CSV
        const csvContent = [
            headers.join(","),
            ...data.map((row) => row.map(escapeCSV).join(",")),
        ].join("\n");

        // Log export action
        const clientInfo = getClientInfo(request);
        await logAdminAction({
            adminId: admin.adminId,
            action: "export",
            resource: type.charAt(0).toUpperCase() + type.slice(1),
            details: {
                count: data.length,
                truncated,
                rowLimit,
                ...(auditFilters ? { filters: auditFilters } : {}),
            },
            ...clientInfo,
        });

        // 截断时在文件名插入标注（.csv 前缀之前），并在响应头中携带，便于调用方识别数据不完整
        if (truncated) {
            filename = filename.replace(/\.csv$/i, `_truncated_first_${rowLimit}.csv`);
        }

        // Return CSV file
        return new NextResponse(csvContent, {
            headers: {
                "Content-Type": "text/csv; charset=utf-8",
                "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
                ...(truncated
                    ? {
                        "X-Export-Truncated": "true",
                        "X-Export-Row-Limit": String(rowLimit),
                    }
                    : {}),
            },
        });
    } catch (error) {
        logger.error("Admin export error:", error);
        return NextResponse.json({ error: "Export failed" }, { status: 500 });
    }
});
