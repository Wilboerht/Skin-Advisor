/**
 * 服务端证书海报合成（sharp + 内置思源字体文字叠加）
 *
 * 固定使用 8 派系 × 2 性别的新版插画背景（背景中的静态文案已烘焙在模板内），
 * 动态叠加昵称、分数、百分位与派系护肤建议。
 *
 * 关键点：动态中文不再依赖宿主机的系统字体/fontconfig 回退，而是通过 sharp
 * 的 text 输入 + fontfile 直接加载随应用部署的完整思源黑体 OTF，避免精简
 * Linux 镜像/PM2 主机缺少中文字体时把动态文案渲染成 Pango 十六进制豆腐块。
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const CERT_WIDTH = 1440;
const CERT_HEIGHT = 1920;
const TEXT_COLOR = "#173E55";
/** 与证书模板中写字板及辅助文案（综合评分 / SKIN SCORE / 击败了全国 / 的用户）保持一致的逆时针倾斜角 */
const CERT_CLIPBOARD_ROTATION_DEG = -6.5;
const POSTER_FONT_DIR = path.join("public", "fonts", "poster");
const REGULAR_FONT_FILE = "SourceHanSansCN-Regular.otf";
const BOLD_DIGITS_FONT_FILE = "SourceHanSansCN-Bold-Digits.otf";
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
    const chars = Array.from(trimmed);
    return chars.length > maxChars ? `${chars.slice(0, maxChars - 1).join("")}…` : trimmed;
}

function fitNickname(value: string, maxChars: number): string {
    const chars = Array.from(value.trim());
    return chars.length > maxChars ? `${chars.slice(0, maxChars - 1).join("")}…` : chars.join("");
}

function fontPath(filename: string): string {
    return path.join(process.cwd(), POSTER_FONT_DIR, filename);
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

type PosterTextKind = "cjk" | "digits";

interface PosterTextSpec {
    text: string;
    x: number;
    baselineY: number;
    size: number;
    anchor?: "start" | "middle";
    opacity?: number;
    kind: PosterTextKind;
    /** 旋转角度（sharp 约定：负值为逆时针）；围绕文字外接框中心旋转并保持中心位置不变 */
    rotation?: number;
    /** 旋转后按实际墨迹左边界对齐到指定 x（用于对齐模板中已烘焙的倾斜静态文案） */
    alignLeft?: number;
}

interface RenderedTextLayer {
    input: Buffer;
    left: number;
    top: number;
}

async function applyOpacity(pngBuffer: Buffer, opacity: number): Promise<Buffer> {
    if (opacity >= 1) return pngBuffer;
    const { data, info } = await sharp(pngBuffer)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    for (let i = 3; i < data.length; i += 4) {
        data[i] = Math.round(data[i] * opacity);
    }
    return sharp(data, {
        raw: { width: info.width, height: info.height, channels: 4 },
    }).png().toBuffer();
}

async function alphaInkBounds(pngBuffer: Buffer): Promise<{ minX: number; minY: number }> {
    const { data, info } = await sharp(pngBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let minX = info.width;
    let minY = info.height;
    for (let y = 0; y < info.height; y += 1) {
        for (let x = 0; x < info.width; x += 1) {
            if (data[(y * info.width + x) * 4 + 3] > 16) {
                if (x < minX) minX = x;
                if (y < minY) minY = y;
            }
        }
    }
    return { minX, minY };
}

async function renderTextLayer(spec: PosterTextSpec): Promise<RenderedTextLayer> {
    const fontfile = fontPath(spec.kind === "digits" ? BOLD_DIGITS_FONT_FILE : REGULAR_FONT_FILE);
    if (!fs.existsSync(fontfile)) {
        throw new Error(`poster font missing: ${fontfile}`);
    }

    const markup = `<span foreground="${TEXT_COLOR}">${escapeXml(spec.text)}</span>`;
    const { data, info } = await sharp({
        text: {
            text: markup,
            font: `NIHPLOD Poster ${spec.size}px`,
            fontfile,
            rgba: true,
            dpi: 72,
        },
    })
        .png()
        .toBuffer({ resolveWithObject: true });

    const input = await applyOpacity(data, spec.opacity ?? 1);
    const left = spec.anchor === "middle"
        ? Math.round(spec.x - info.width / 2)
        : Math.round(spec.x);

    // sharp/Pango 输出的文字图片会裁剪到字形墨迹范围，这里按字形基线校准回 SVG 基线坐标。
    const isDashOnly = spec.kind === "digits" && spec.text.trim() === "—";
    const baselineOffset = spec.kind === "digits"
        ? (isDashOnly
            ? Math.round(spec.size * 0.334)
            : Math.max(0, info.height - Math.max(1, Math.round(spec.size * 0.015))))
        : Math.round(spec.size * 0.875);
    const top = Math.round(spec.baselineY - baselineOffset);

    const rotation = spec.rotation ?? 0;
    if (rotation === 0) {
        return { input, left, top };
    }

    const { data: rotatedBuffer, info: rotatedInfo } = await sharp(input)
        .rotate(rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer({ resolveWithObject: true });
    const centerX = left + info.width / 2;
    const centerY = top + info.height / 2;
    if (typeof spec.alignLeft === "number") {
        const ink = await alphaInkBounds(rotatedBuffer);
        return {
            input: rotatedBuffer,
            left: Math.round(spec.alignLeft - ink.minX),
            top: Math.round(centerY - rotatedInfo.height / 2),
        };
    }
    return {
        input: rotatedBuffer,
        left: Math.round(centerX - rotatedInfo.width / 2),
        top: Math.round(centerY - rotatedInfo.height / 2),
    };
}

function buildTextSpecs(input: ReportPosterInput): PosterTextSpec[] {
    const specs: PosterTextSpec[] = [];

    const rawNickname = input.nickname?.trim();
    const nickname = rawNickname
        ? `用户${fitNickname(rawNickname, 7)}的肌智派系是`
        : "用户的肌智派系是";
    specs.push({ text: nickname, x: 85, baselineY: 322, size: 36, kind: "cjk" });

    const advice = (input.advice ?? [])
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter(Boolean)
        .slice(0, 2);
    const adviceLines = advice.length > 0 ? advice : ["请结合完整报告查看护肤建议"];
    adviceLines.forEach((line, index) => {
        specs.push({
            text: fitText(line, 20),
            x: 106,
            baselineY: 668 + index * 40,
            size: 24,
            opacity: 0.82,
            kind: "cjk",
        });
    });

    const scoreText = typeof input.score === "number" && Number.isFinite(input.score)
        ? String(Math.round(input.score))
        : "—";
    specs.push({
        text: scoreText,
        x: 189,
        baselineY: 1305,
        size: scoreText.length >= 3 ? 136 : 154,
        kind: "digits",
        rotation: CERT_CLIPBOARD_ROTATION_DEG,
        alignLeft: 189,
    });

    if (typeof input.percentile === "number" && Number.isFinite(input.percentile)) {
        const percentile = Math.round(input.percentile);
        specs.push({
            text: `${percentile}%`,
            x: 557,
            baselineY: 1170,
            size: percentile >= 100 ? 66 : 78,
            anchor: "middle",
            kind: "digits",
            rotation: CERT_CLIPBOARD_ROTATION_DEG,
        });
    } else {
        specs.push({
            text: "—",
            x: 557,
            baselineY: 1170,
            size: 78,
            anchor: "middle",
            kind: "digits",
            rotation: CERT_CLIPBOARD_ROTATION_DEG,
        });
    }

    return specs;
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
        const layers = await Promise.all(buildTextSpecs(input).map(renderTextLayer));
        const buffer = await sharp(backgroundPath(input.persona, input.gender))
            .resize(CERT_WIDTH, CERT_HEIGHT, { fit: "fill" })
            .composite(layers)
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
