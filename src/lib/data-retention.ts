export const DATA_RETENTION = {
    photoHours: 24,
    currentArchiveDays: 90,
    fullReportDays: 365,
    coldSummaryYears: 3,
    fullReportLimit: 10,
    maxReportsPerUser: 100,
} as const;

export const DATA_RETENTION_TEXT = {
    photo: `面部照片仅用于本次分析，分析完成后立即删除；异常情况下最迟 ${DATA_RETENTION.photoHours} 小时内删除。`,
    report: `每份测肤报告自生成之日起 ${DATA_RETENTION.currentArchiveDays} 天内为当前有效档案，届满后仍可查看并提示复测；完整测肤报告保留最近 ${DATA_RETENTION.fullReportLimit} 份、最长 ${DATA_RETENTION.fullReportDays} 天。`,
    coldSummary: `更早的报告会转为脱敏统计摘要（仅保留肤质类型、肌肤年龄、各维度评分、年龄段、预算与自报肤质、主要关注等统计字段，不含过敏史、孕期、医美等敏感问卷信息），最长保留 ${DATA_RETENTION.coldSummaryYears} 年，之后自动删除。`,
} as const;

export function coldSummaryCutoff(now = new Date()): Date {
    const cutoff = new Date(now);
    cutoff.setFullYear(cutoff.getFullYear() - DATA_RETENTION.coldSummaryYears);
    return cutoff;
}
