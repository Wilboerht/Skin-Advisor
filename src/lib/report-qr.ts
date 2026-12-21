import QRCode from "qrcode";

/** Build the share target for the certificate QR. */
export function buildReportShareUrl(sessionId?: string | null): string {
    const origin = typeof window === "undefined" ? "" : window.location.origin;
    if (!origin) return "";
    if (sessionId) return `${origin}/reports/${encodeURIComponent(sessionId)}`;
    return `${origin}/`;
}

/** Render a high-contrast QR image for the ticket stub. */
export async function createReportQrDataUrl(
    value: string,
    options?: { margin?: number; errorCorrectionLevel?: "L" | "M" | "Q" | "H" }
): Promise<string> {
    return QRCode.toDataURL(value, {
        width: 416,
        margin: options?.margin ?? 1,
        errorCorrectionLevel: options?.errorCorrectionLevel ?? "M",
        color: { dark: "#173E59", light: "#FFFFFF" },
    });
}
