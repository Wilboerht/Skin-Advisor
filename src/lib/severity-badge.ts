export type SeverityLevel = "mild" | "moderate" | "severe";

/** 报告内严重度标签统一配色（轻度琥珀 / 中度橙 / 重度红） */
export const SEVERITY_BADGE_STYLES: Record<SeverityLevel, string> = {
    mild: "border-brand-gold/50 bg-brand-gold/20 text-brand-bronze-dark",
    moderate: "border-brand-warning/45 bg-brand-warning/20 text-brand-bronze-dark",
    severe: "border-brand-danger/40 bg-brand-danger/15 text-brand-danger-strong",
};
