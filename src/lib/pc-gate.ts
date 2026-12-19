import { isMobileDevice } from "@/lib/share-device";

export const PC_GATE_EXCLUDED_PREFIXES = ["/admin", "/preview", "/wechat/callback"] as const;

export const PC_GATE_BOT_UA_PATTERN =
    "bot|crawler|spider|crawl|slurp|mediapartners|facebookexternalhit|embedly|pinterest|vkshare|w3c_validator|redditbot|applebot|whatsapp|telegrambot|discordbot|slackbot|linkedinbot|twitterbot|skypeuripreview";

const BOT_UA_RE = new RegExp(PC_GATE_BOT_UA_PATTERN, "i");

export function isPcGateExcludedPath(pathname: string): boolean {
    const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
    return PC_GATE_EXCLUDED_PREFIXES.some(
        (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
    );
}

export function isCrawlerUserAgent(userAgent: string): boolean {
    return BOT_UA_RE.test(userAgent);
}

export interface PcGateContext {
    userAgent: string;
    maxTouchPoints?: number;
    pathname: string;
}

export function shouldShowPcGate({
    userAgent,
    maxTouchPoints = 0,
    pathname,
}: PcGateContext): boolean {
    if (isPcGateExcludedPath(pathname)) return false;
    if (isCrawlerUserAgent(userAgent)) return false;
    return !isMobileDevice(userAgent, maxTouchPoints);
}
