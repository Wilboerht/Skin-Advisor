/**
 * 服务端证书海报合成（sharp + SVG 文字叠加）。
 *
 * 固定使用 8 派系 × 2 性别的新版插画背景，动态叠加昵称、分数、百分位与护肤建议；
 * 二维码、派系名等静态元素已包含在背景模板中。
 *
 * 注意：Alpine 运行镜像需要中文字体（Dockerfile 已安装 font-noto-cjk）。
 */

import path from "node:path";
import sharp from "sharp";

const CERT_WIDTH = 1440;
const CERT_HEIGHT = 1920;
const TEXT_COLOR = "#173E55";
const FONT_FAMILY = "NIHPLOD Han Sans, Noto Sans SC, Microsoft YaHei, PingFang SC, sans-serif";
const POSTER_CACHE_TTL_MS = 5 * 60 * 1000;
const POSTER_CACHE_LIMIT = 8;
const posterCache = new Map<string, { buffer: Buffer; expiresAt: number }>();
const posterInFlight = new Map<string, Promise<Buffer>>();

export const VALID_PERSONAS = new Set([
    "sensitive", "minimalist", "luxury", "ageless",
    "desert", "oily", "combination", "guardian",
]);

export type PosterVariant = "qr" | "noqr";

export interface ReportPosterInput {
    persona: string;
    gender: string;
    variant?: PosterVariant;
    nickname?: string;
    score?: number;
    percentile?: number | null;
    sampleSize?: number;
    testDate?: string;
    reportId?: string;
    advice?: string[];
}

function escapeXml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function fitText(value: string, maxChars: number): string {
    const trimmed = value.trim();
    return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars - 1)}…` : trimmed;
}

function text(x: number, y: number, value: string, options: {
    size: number;
    weight?: number;
    anchor?: "start" | "middle" | "end";
    opacity?: number;
}): string {
    return `<text x="${x}" y="${y}" font-family="${FONT_FAMILY}" font-size="${options.size}" font-weight="${options.weight ?? 400}" text-anchor="${options.anchor ?? "start"}" fill="${TEXT_COLOR}" opacity="${options.opacity ?? 1}">${escapeXml(value)}</text>`;
}

function fitNickname(value: string, maxChars: number): string {
    const chars = Array.from(value.trim());
    return chars.length > maxChars ? `${chars.slice(0, maxChars - 1).join("")}…` : chars.join("");
}

function buildOverlaySvg(input: ReportPosterInput): string {
    const parts: string[] = [];

    const rawNickname = input.nickname?.trim();
    const nickname = rawNickname
        ? `用户${fitNickname(rawNickname, 7)}的肌智派系是`
        : "用户的肌智派系是";
    parts.push(text(88, 322, nickname, { size: 36 }));

    const advice = (input.advice ?? []).filter((item) => typeof item === "string" && item.trim()).slice(0, 2);
    const adviceLines = advice.length > 0 ? advice : ["请结合完整报告查看护肤建议"];
    adviceLines.forEach((line, index) => {
        parts.push(text(90, 668 + index * 40, fitText(line, 20), { size: 24, opacity: 0.82 }));
    });

    const scoreText = typeof input.score === "number" && Number.isFinite(input.score)
        ? String(Math.round(input.score))
        : "—";
    parts.push(text(282, 1305, scoreText, { size: 154, weight: 700, anchor: "middle" }));

    if (typeof input.percentile === "number" && Number.isFinite(input.percentile)) {
        const percentile = Math.round(input.percentile);
        const fontSize = percentile >= 100 ? 66 : 78;
        parts.push(text(557, 1170, `${percentile}%`, { size: fontSize, weight: 700, anchor: "middle" }));
    } else {
        parts.push(text(557, 1170, "—", { size: 78, weight: 700, anchor: "middle" }));
    }

    return `<svg width="${CERT_WIDTH}" height="${CERT_HEIGHT}" viewBox="0 0 ${CERT_WIDTH} ${CERT_HEIGHT}" xmlns="http://www.w3.org/2000/svg">${parts.join("")}</svg>`;
}

function backgroundPath(persona: string, gender: string): string {
    const safePersona = VALID_PERSONAS.has(persona) ? persona : "guardian";
    const safeGender = gender === "male" ? "male" : "female";
    return path.join(process.cwd(), "public", "images", "cert", `${safePersona}_${safeGender}.webp`);
}

function posterCacheKey(input: ReportPosterInput): string {
    return JSON.stringify({
        persona: input.persona,
        gender: input.gender,
        nickname: input.nickname?.trim() ?? "",
        score: typeof input.score === "number" && Number.isFinite(input.score) ? Math.round(input.score) : null,
        percentile: typeof input.percentile === "number" && Number.isFinite(input.percentile) ? Math.round(input.percentile) : null,
        advice: (input.advice ?? []).filter((item) => typeof item === "string" && item.trim()).slice(0, 2).map((item) => item.trim()),
    });
}

export async function renderReportPoster(input: ReportPosterInput): Promise<Buffer> {
    const key = posterCacheKey(input);
    const now = Date.now();
    const cached = posterCache.get(key);
    if (cached) {
        if (cached.expiresAt > now) {
            posterCache.delete(key);
            posterCache.set(key, cached);
            return cached.buffer;
        }
        posterCache.delete(key);
    }

    const pending = posterInFlight.get(key);
    if (pending) return pending;

    const task = (async () => {
        const svg = Buffer.from(buildOverlaySvg(input));
        const buffer = await sharp(backgroundPath(input.persona, input.gender))
            .resize(CERT_WIDTH, CERT_HEIGHT, { fit: "fill" })
            .composite([{ input: svg }])
            .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
            .toBuffer();

        if (posterCache.size >= POSTER_CACHE_LIMIT) {
            const oldestKey = posterCache.keys().next().value;
            if (oldestKey !== undefined) posterCache.delete(oldestKey);
        }
        posterCache.set(key, { buffer, expiresAt: now + POSTER_CACHE_TTL_MS });
        return buffer;
    })();
    posterInFlight.set(key, task);
    try {
        return await task;
    } finally {
        if (posterInFlight.get(key) === task) posterInFlight.delete(key);
    }
}
