import { getAIBudgetHealth } from "@/lib/ai-budget";
import { circuitBreaker } from "@/lib/circuit-breaker";
import { aiQueue, analysisQueue, visionQueue } from "@/lib/ai-queue";
import { getSharedCacheMode } from "@/lib/shared-cache";
import { AI_BUDGET_WARNING_PERCENT } from "@/config/ai";

const SERVICE_KEYS = [
  "text-qwen",
  "text-deepseek",
  "vision-qwen",
  "vision-deepseek",
];

export interface AdminAIHealth {
  budget: {
    dailyTokens: number;
    dailyCost: number;
    monthlyTokens: number;
    monthlyCost: number;
  };
  usage: {
    dailyTokens: number;
    dailyCost: number;
    monthlyTokens: number;
    monthlyCost: number;
  };
  dailyUsagePercent: number;
  monthlyUsagePercent: number;
  exhausted: boolean;
  exhaustedReason: string | null;
  circuits: Array<{
    service: string;
    state: string;
    failureCount: number;
    isBlocked: boolean;
  }>;
  queues: {
    general: ReturnType<typeof aiQueue.getStats>;
    vision: ReturnType<typeof visionQueue.getStats>;
    analysis: ReturnType<typeof analysisQueue.getStats>;
  };
  cacheMode: "redis" | "memory";
  thresholds: {
    budgetWarningPercent: number;
  };
  status: "healthy" | "warning" | "critical";
}

/**
 * 子站 AI 预算/熔断健康摘要（admin ai-health 路由与主站控制中台内部接口共用）
 */
export async function getAdvisorAIHealth(): Promise<AdminAIHealth> {
  const budgetHealth = await getAIBudgetHealth();

  const circuits = SERVICE_KEYS.map((key) => {
    const status = circuitBreaker.getStatus(key);
    return {
      service: key,
      state: status.state,
      failureCount: status.failureCount,
      isBlocked: status.isBlocked,
    };
  });

  let status: AdminAIHealth["status"] = "healthy";
  const blockedCircuits = circuits.filter((item) => item.isBlocked);
  if (budgetHealth.exhausted || blockedCircuits.length >= 2) {
    status = "critical";
  } else if (
    budgetHealth.dailyUsagePercent >= AI_BUDGET_WARNING_PERCENT ||
    budgetHealth.monthlyUsagePercent >= AI_BUDGET_WARNING_PERCENT ||
    blockedCircuits.length >= 1
  ) {
    status = "warning";
  }

  return {
    budget: budgetHealth.budget,
    usage: budgetHealth.usage,
    dailyUsagePercent: budgetHealth.dailyUsagePercent,
    monthlyUsagePercent: budgetHealth.monthlyUsagePercent,
    exhausted: budgetHealth.exhausted,
    exhaustedReason: budgetHealth.exhaustedReason,
    circuits,
    queues: {
      general: aiQueue.getStats(),
      vision: visionQueue.getStats(),
      analysis: analysisQueue.getStats(),
    },
    cacheMode: getSharedCacheMode(),
    thresholds: {
      budgetWarningPercent: AI_BUDGET_WARNING_PERCENT,
    },
    status,
  };
}
