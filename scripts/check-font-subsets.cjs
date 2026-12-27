#!/usr/bin/env node
/**
 * Verify generated Han Sans web subsets are complete, consistent and
 * referenceable by the generated CSS. Runs without Python/fontTools.
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const manifestPath = path.join(ROOT, "scripts", "fonts", "manifest.json");
const cssPath = path.join(ROOT, "src", "app", "fonts-han-sans.generated.css");
const globalsPath = path.join(ROOT, "src", "app", "globals.css");

const errors = [];
function fail(message) {
  errors.push(message);
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function parseUnicodeRange(value) {
  const cps = new Set();
  for (const rawPart of value.split(",")) {
    const part = rawPart.trim();
    if (!part.startsWith("U+")) {
      fail(`invalid unicode-range token: ${part}`);
      continue;
    }
    const body = part.slice(2);
    if (body.includes("-")) {
      const [a, b] = body.split("-").map((h) => parseInt(h, 16));
      if (!Number.isFinite(a) || !Number.isFinite(b) || a > b) {
        fail(`invalid unicode-range: ${part}`);
        continue;
      }
      for (let cp = a; cp <= b; cp += 1) cps.add(cp);
    } else {
      const cp = parseInt(body, 16);
      if (!Number.isFinite(cp)) fail(`invalid unicode-range: ${part}`);
      else cps.add(cp);
    }
  }
  return cps;
}

if (!fs.existsSync(manifestPath)) {
  console.error("font check failed: missing scripts/fonts/manifest.json");
  process.exit(1);
}
if (!fs.existsSync(cssPath)) {
  console.error("font check failed: missing generated font CSS");
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const css = fs.readFileSync(cssPath, "utf8");
const globals = fs.readFileSync(globalsPath, "utf8");
const weights = Object.values(manifest.weights || {}).sort((a, b) => a - b);

if (!globals.includes('@import "./fonts-han-sans.generated.css";')) {
  fail('src/app/globals.css must import "./fonts-han-sans.generated.css"');
}
if (/font-family:\s*"NIHPLOD Han Sans"/.test(globals)) {
  fail("src/app/globals.css should not keep duplicate Han Sans @font-face blocks");
}

// Source fonts are retained for the mini program and must match manifest hashes.
for (const [key, source] of Object.entries(manifest.sourceFonts || {})) {
  const file = path.join(ROOT, source.file);
  if (!fs.existsSync(file)) fail(`missing source font ${source.file}`);
  else if (sha256(file) !== source.sha256) fail(`source font changed: ${source.file} (${key})`);
}

const seenCps = new Map();
let totalBytes = 0;
let expectedFaceBlocks = 0;
for (const slice of manifest.slices || []) {
  const cps = parseUnicodeRange(slice.unicodeRange);
  if (cps.size !== slice.codepointCount) {
    fail(`slice ${slice.name}: unicode-range size ${cps.size} != codepointCount ${slice.codepointCount}`);
  }
  for (const cp of cps) {
    if (seenCps.has(cp)) {
      fail(`duplicate codepoint U+${cp.toString(16).toUpperCase()} in ${seenCps.get(cp)} and ${slice.name}`);
      break;
    }
    seenCps.set(cp, slice.name);
  }
  for (const weight of weights) {
    const entry = slice.files && slice.files[String(weight)];
    if (!entry) {
      fail(`slice ${slice.name}: missing weight ${weight}`);
      continue;
    }
    const file = path.join(ROOT, "public", "fonts", "han-sans", entry.file);
    expectedFaceBlocks += 1;
    if (!fs.existsSync(file)) {
      fail(`missing subset file: ${entry.file}`);
      continue;
    }
    const bytes = fs.statSync(file).size;
    totalBytes += bytes;
    if (bytes !== entry.bytes) fail(`size mismatch for ${entry.file}`);
    if (sha256(file) !== entry.sha256) fail(`hash mismatch for ${entry.file}`);
    const head = Buffer.from(fs.readFileSync(file).subarray(0, 4)).toString("ascii");
    if (head !== "wOF2") fail(`not a woff2 file: ${entry.file}`);
    const cssNeedle = `url("/fonts/han-sans/${entry.file}") format("woff2");`;
    if (!css.includes(cssNeedle)) fail(`CSS missing reference for ${entry.file}`);
  }
}

if (seenCps.size !== manifest.sourceCmapSize) {
  fail(`manifest slices cover ${seenCps.size} codepoints, expected ${manifest.sourceCmapSize}`);
}
if (totalBytes !== manifest.totalFontBytes) {
  fail(`manifest totalFontBytes ${manifest.totalFontBytes} != actual ${totalBytes}`);
}
const faceMatches = css.match(/@font-face\s*\{/g) || [];
if (faceMatches.length !== expectedFaceBlocks) {
  fail(`CSS has ${faceMatches.length} @font-face blocks, expected ${expectedFaceBlocks}`);
}
if (/source-han-sans-cn-/.test(css)) {
  fail("generated web CSS must not reference full-size source font files");
}

const cssRaw = fs.statSync(cssPath).size;
const cssGzip = zlib.gzipSync(fs.readFileSync(cssPath), { level: 9 }).length;

if (errors.length > 0) {
  console.error(`font subset check failed (${errors.length}):`);
  for (const error of errors.slice(0, 30)) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(
  `font subset check OK: ${manifest.slices.length} slices x ${weights.length} weights = ${expectedFaceBlocks} files, ` +
    `${(totalBytes / 1024 / 1024).toFixed(2)} MB, CSS ${(cssRaw / 1024).toFixed(1)} KB raw / ${(cssGzip / 1024).toFixed(1)} KB gzip, ` +
    `${seenCps.size} codepoints covered`,
);
