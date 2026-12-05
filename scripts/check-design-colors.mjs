import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const cssPath = path.join(root, "src", "app", "globals.css");
const css = fs.readFileSync(cssPath, "utf8");

function token(name) {
    const match = css.match(new RegExp(`${name}\\s*:\\s*([^;\\n]+);`));
    if (!match) {
        throw new Error(`Missing design token ${name}`);
    }
    return match[1].trim();
}

function luminance(hexColor) {
    const value = hexColor.replace("#", "");
    const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255);
    const [r, g, b] = channels.map((channel) =>
        channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground, background) {
    const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (lighter + 0.05) / (darker + 0.05);
}

const checks = [
    ["正文/页面", "--color-brand-charcoal", "--color-brand-canvas", 4.5],
    ["次级文字/页面", "--color-brand-ink-soft", "--color-brand-canvas", 4.5],
    ["次级文字/卡片", "--color-brand-ink-soft", "--color-brand-surface", 4.5],
    ["控件描边/卡片", "--color-brand-control", "--color-brand-surface", 3],
    ["进度/轨道", "--color-brand-progress", "--color-brand-selected", 3],
    ["主按钮文字", "--color-white", "--color-brand-primary", 4.5],
    ["危险按钮文字", "--color-white", "--color-brand-danger-strong", 4.5],
    ["成功文字/卡片", "--color-brand-success", "--color-brand-surface", 4.5],
    ["危险文字/卡片", "--color-brand-danger-strong", "--color-brand-surface", 4.5],
    ["警告文字/卡片", "--color-brand-bronze-dark", "--color-brand-surface", 4.5],
    ["评分档位-很好", "--color-state-great", "--color-brand-surface", 4.5],
    ["评分档位-不错", "--color-state-good", "--color-brand-surface", 4.5],
    ["评分档位-一般", "--color-state-normal", "--color-brand-surface", 4.5],
    ["评分档位-较差", "--color-state-bad", "--color-brand-surface", 4.5],
    ["评分档位-很差", "--color-state-terrible", "--color-brand-surface", 4.5],
    ["对勾图标", "--color-white", "--color-brand-bronze-light", 3],
    ["青铜提示文字/页面", "--color-brand-bronze-dark", "--color-brand-canvas", 4.5],
];

const errors = [];
const ratios = [];

for (const [label, foregroundToken, backgroundToken, minimum] of checks) {
    let foreground;
    let background;
    try {
        foreground = token(foregroundToken);
        background = token(backgroundToken);
    } catch (error) {
        errors.push(error.message);
        continue;
    }
    if (!/^#[0-9a-f]{6}$/i.test(foreground) || !/^#[0-9a-f]{6}$/i.test(background)) {
        errors.push(`${label}: only raw hex tokens are supported for checks`);
        continue;
    }
    const ratio = contrast(foreground, background);
    ratios.push(`${label}: ${ratio.toFixed(2)}:1 (min ${minimum}:1)`);
    if (ratio < minimum) {
        errors.push(`${label}: ${ratio.toFixed(2)}:1 < ${minimum}:1`);
    }
}

const legacyTokens = [
    "quiz-",
    "brand-espresso",
    "brand-cocoa",
    "brand-taupe",
    "brand-cream",
    "report-paper",
    "report-gold",
    "report-muted",
    "report-warning",
    "report-danger",
    "report-success",
];

const sourceFiles = [];
function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            walk(full);
            continue;
        }
        if (/\.(ts|tsx|css)$/.test(entry.name)) sourceFiles.push(full);
    }
}
walk(path.join(root, "src"));

for (const file of sourceFiles) {
    const content = fs.readFileSync(file, "utf8");
    for (const legacy of legacyTokens) {
        if (content.includes(legacy)) {
            errors.push(`${path.relative(root, file)}: uses removed token "${legacy}"`);
        }
    }
}

console.log("Design color checks:");
for (const line of ratios) console.log(`  ${line}`);
if (errors.length > 0) {
    console.error("\nDesign color errors:");
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
}
console.log("  no removed legacy tokens found");
