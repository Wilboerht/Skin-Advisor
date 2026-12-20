import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { AUTH_COOKIE_NAME, signToken } from "@/lib/auth-config";
import { CSRF_COOKIE_NAME, generateCsrfToken } from "@/lib/csrf";
import { SSO_INSECURE_LOCAL_DEV } from "@/lib/sso-config";
import { isSafeInternalPath } from "@/lib/url-utils";
import {
    DEV_PREVIEW_NAME,
    DEV_PREVIEW_PHONE,
    DEV_PREVIEW_USER_ID,
    isDevPreviewEnabled,
} from "@/lib/dev-preview";
import { seedDevSkinRecords } from "@/lib/dev-skin-seed";

export const dynamic = "force-dynamic";

const DEV_DIARY_SEED = [
    { offsetDays: 0, skinState: "great", tags: ["早睡", "补水"], note: "皮肤状态很稳定，水润有光泽" },
    { offsetDays: 1, skinState: "good", tags: ["防晒"], note: "户外活动后及时做了修护" },
    { offsetDays: 2, skinState: "normal", tags: ["熬夜"], note: "有点熬夜，T 区稍微出油" },
    { offsetDays: 3, skinState: "good", tags: ["补水", "面膜"], note: "敷了补水面膜，肤感柔软" },
    { offsetDays: 4, skinState: "great", tags: ["早睡"], note: "作息规律，状态不错" },
    { offsetDays: 5, skinState: "normal", tags: ["换季"], note: "换季略干，加强保湿" },
];

function shanghaiDate(offsetDays: number): string {
    const shifted = new Date(Date.now() + 8 * 60 * 60 * 1000 - offsetDays * 24 * 60 * 60 * 1000);
    return shifted.toISOString().slice(0, 10);
}

async function seedDevPreviewData(userId: string) {
    const diaryCount = await prisma.diaryEntry.count({ where: { userId } });
    if (diaryCount === 0) {
        await prisma.diaryEntry.createMany({
            data: DEV_DIARY_SEED.map((item) => ({
                userId,
                date: new Date(`${shanghaiDate(item.offsetDays)}T00:00:00.000Z`),
                skinState: item.skinState,
                tags: item.tags,
                note: item.note,
                source: "manual",
            })),
            skipDuplicates: true,
        });
    }

    const testCount = await prisma.testRecord.count({ where: { userId } });
    if (testCount === 0) {
        await prisma.testRecord.createMany({
            data: [1, 2, 3].map((n) => ({
                userId,
                sessionId: `dev-preview-session-${n}`,
                status: "consumed",
                testDate: new Date(Date.now() - n * 24 * 60 * 60 * 1000),
            })),
            skipDuplicates: true,
        });
    }

    await seedDevSkinRecords(userId);
}

export async function GET(req: NextRequest) {
    if (!isDevPreviewEnabled()) {
        return new NextResponse(null, { status: 404 });
    }

    const user = await prisma.user.upsert({
        where: { id: DEV_PREVIEW_USER_ID },
        update: {
            name: DEV_PREVIEW_NAME,
            role: "user",
            membershipLevel: "GOLD",
            totalSpent: 8800,
            gender: "female",
            dailyTestLimit: 99,
            profileSyncedAt: new Date(),
        },
        create: {
            id: DEV_PREVIEW_USER_ID,
            phoneNumber: DEV_PREVIEW_PHONE,
            name: DEV_PREVIEW_NAME,
            membershipLevel: "GOLD",
            totalSpent: 8800,
            gender: "female",
            role: "user",
            dailyTestLimit: 99,
            profileSyncedAt: new Date(),
        },
    });

    await seedDevPreviewData(user.id);

    const requested =
        req.nextUrl.searchParams.get("redirect") ||
        "/?account=profile";
    const redirectTo = isSafeInternalPath(requested) ? requested : "/?account=profile";
    const response = NextResponse.redirect(new URL(redirectTo, req.url));

    // 开发预览使用 30 天长效本地 access token，不走 refresh 轮换，
    // 避免多标签页/开发热重载触发 refresh replay 保护把测试账号踢下线。
    const csrfToken = generateCsrfToken();
    const accessToken = await signToken(
        {
            sub: user.id,
            email: user.email ?? null,
            phone: user.phoneNumber ?? null,
            name: user.name,
            role: user.role,
            tokenVersion: user.tokenVersion,
            dailyTestLimit: user.dailyTestLimit,
            csrf: csrfToken,
        },
        "30d",
    );
    const secure = !SSO_INSECURE_LOCAL_DEV;
    const maxAge = 30 * 24 * 60 * 60;
    response.cookies.set(AUTH_COOKIE_NAME, accessToken, {
        httpOnly: true,
        secure,
        sameSite: "strict",
        path: "/",
        maxAge,
    });
    response.cookies.set(CSRF_COOKIE_NAME, csrfToken, {
        httpOnly: false,
        secure,
        sameSite: "strict",
        path: "/",
        maxAge,
    });
    return response;
}
