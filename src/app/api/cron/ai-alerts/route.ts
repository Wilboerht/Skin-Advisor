import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import prisma from "@/lib/prisma";
import { getAISettings } from "@/lib/ai";
import { getAIBudgetHealth } from "@/lib/ai-budget";
import { circuitBreaker } from "@/lib/circuit-breaker";
import { sendAlert, type AlertDeliveryStatus, type AlertInput } from "@/lib/alerting";
import { AI_BUDGET_WARNING_PERCENT } from "@/config/ai";
import { WECHAT_TEMPLATE_CIRCUIT_KEY } from "@/lib/notification-delivery";
import { logger } from "@/lib/logger";

export const maxDuration = 30;

function isAuthorized(request: NextRequest): boolean {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) return process.env.NODE_ENV !== "production";
    const authHeader = request.headers.get("authorization");
    const provided = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : "";
    const a = Buffer.from(provided);
    const b = Buffer.from(cronSecret);
    return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
    if (!isAuthorized(request)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const alerts: string[] = [];
    const delivery: Record<string, AlertDeliveryStatus> = {};
    const dispatch = async (key: string, input: AlertInput) => {
        alerts.push(key);
        delivery[key] = (await sendAlert(input)).status;
    };

    try {
        const [settings, budget] = await Promise.all([getAISettings(), getAIBudgetHealth()]);
        const budgetWarning = [
            budget.dailyUsagePercent,
            budget.monthlyUsagePercent,
            budget.dailyTokenUsagePercent,
            budget.monthlyTokenUsagePercent,
        ].some((percent) => percent >= AI_BUDGET_WARNING_PERCENT);

        if (budget.exhausted) {
            await dispatch("budget_exhausted", {
                key: "ai-budget-exhausted",
                level: "error",
                title: "AI 预算已耗尽",
                message: budget.exhaustedReason || "全局 AI 预算已触发熔断，测肤报告生成会失败。",
                metadata: { usage: budget.usage, budget: budget.budget },
            });
        } else if (budgetWarning) {
            await dispatch("budget_warning", {
                key: "ai-budget-warning",
                level: "warn",
                title: `AI 预算使用超过 ${AI_BUDGET_WARNING_PERCENT}%`,
                message: `日费用 ${budget.dailyUsagePercent}% / 月费用 ${budget.monthlyUsagePercent}%；日 Token ${budget.dailyTokenUsagePercent}% / 月 Token ${budget.monthlyTokenUsagePercent}%。`,
                metadata: { usage: budget.usage, budget: budget.budget },
            });
        }

        const textStatus = circuitBreaker.getStatus(`text-${settings.provider}`);
        const visionStatus = circuitBreaker.getStatus(`vision-${settings.visionProvider}`);
        const wechatStatus = circuitBreaker.getStatus(WECHAT_TEMPLATE_CIRCUIT_KEY);
        if (textStatus.isBlocked || visionStatus.isBlocked) {
            await dispatch("circuit_open", {
                key: "ai-circuit-open",
                level: "error",
                title: "AI 服务熔断中",
                message: `文本 ${settings.provider}: ${textStatus.state}；视觉 ${settings.visionProvider}: ${visionStatus.state}。`,
                metadata: { textStatus, visionStatus },
            });
        }
        if (wechatStatus.isBlocked) {
            await dispatch("wechat_notification_circuit_open", {
                key: "wechat-notification-circuit-open",
                level: "error",
                title: "微信通知投递熔断中",
                message: `微信模板消息通道状态: ${wechatStatus.state}，失败次数: ${wechatStatus.failureCount}。`,
                metadata: { wechatStatus },
            });
        }

        const staleBefore = new Date(Date.now() - 30 * 60 * 1000);
        const orphanReservations = await prisma.testRecord.count({
            where: { status: "reserved", testDate: { lt: staleBefore } },
        });
        if (orphanReservations > 0) {
            await dispatch("orphan_reservations", {
                key: "ai-orphan-reservations",
                level: "warn",
                title: "存在孤儿测肤预占",
                message: `超过 30 分钟仍处于 reserved 的 TestRecord：${orphanReservations} 条。`,
                metadata: { orphanReservations },
            });
        }

        return NextResponse.json({
            success: true,
            alerts,
            delivery,
            budget: {
                dailyUsagePercent: budget.dailyUsagePercent,
                monthlyUsagePercent: budget.monthlyUsagePercent,
                dailyTokenUsagePercent: budget.dailyTokenUsagePercent,
                monthlyTokenUsagePercent: budget.monthlyTokenUsagePercent,
                warningPercent: AI_BUDGET_WARNING_PERCENT,
                exhausted: budget.exhausted,
            },
            circuit: { text: textStatus, vision: visionStatus, wechat: wechatStatus },
            orphanReservations,
        });
    } catch (error) {
        logger.error("[Cron] ai-alerts failed", { error: String(error) });
        return NextResponse.json({ error: "巡检失败" }, { status: 500 });
    }
}
