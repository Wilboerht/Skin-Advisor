#!/usr/bin/env node
/**
 * Collect static UI CJK characters per page/feature group so the web font
 * subsetter can put characters that co-occur in the same page into the same
 * unicode-range slice. Uses the TypeScript AST to ignore comments and follow
 * only static import/export declarations (dynamic next/dynamic modals are not
 * pulled into the initial page group).
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const SRC = path.join(ROOT, "src");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

function resolveImport(fromFile, spec) {
  if (!spec.startsWith(".") && !spec.startsWith("@/")) return null;
  let base = spec.startsWith("@/")
    ? path.join(SRC, spec.slice(2))
    : path.resolve(path.dirname(fromFile), spec);
  const candidates = [
    base,
    base + ".ts",
    base + ".tsx",
    base + ".json",
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function addTextChars(text, chars) {
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x4e00 && cp <= 0x9fff) chars.add(cp);
  }
}

const fileCache = new Map();

function analyzeFile(file) {
  if (fileCache.has(file)) return fileCache.get(file);
  const result = { chars: new Set(), imports: [] };
  fileCache.set(file, result);

  const text = fs.readFileSync(file, "utf8");
  if (file.endsWith(".json")) {
    try {
      const visit = (value) => {
        if (typeof value === "string") addTextChars(value, result.chars);
        else if (Array.isArray(value)) value.forEach(visit);
        else if (value && typeof value === "object") Object.values(value).forEach(visit);
      };
      visit(JSON.parse(text));
    } catch {
      /* ignore malformed json */
    }
    return result;
  }
  if (!/\.(ts|tsx)$/.test(file)) return result;

  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const visit = (node) => {
    if (
      ts.isImportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      result.imports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      result.imports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      addTextChars(node.text, result.chars);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return result;
}

function isTestFile(file) {
  return /(?:\.test\.|\.spec\.|__tests__)/.test(file);
}

function collectClosure(entries) {
  const seen = new Set();
  const queue = entries.filter((p) => fs.existsSync(p) && !isTestFile(p));
  const chars = new Set();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const info = analyzeFile(file);
    for (const cp of info.chars) chars.add(cp);
    for (const spec of info.imports) {
      const resolved = resolveImport(file, spec);
      if (resolved && !resolved.endsWith(".css") && !isTestFile(resolved)) {
        queue.push(resolved);
      }
    }
  }
  return { chars, files: seen };
}

function layoutsFor(pageFile) {
  const layouts = [];
  let dir = path.dirname(pageFile);
  const appDir = path.join(SRC, "app");
  while (dir.startsWith(appDir)) {
    const layout = path.join(dir, "layout.tsx");
    if (fs.existsSync(layout)) layouts.push(layout);
    if (dir === appDir) break;
    dir = path.dirname(dir);
  }
  return layouts;
}

function findPages(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "api") continue;
      findPages(full, out);
    } else if (entry.name === "page.tsx") {
      out.push(full);
    }
  }
  return out;
}

function walkSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["__tests__", "generated"].includes(entry.name)) continue;
      walkSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !isTestFile(full)) {
      out.push(full);
    }
  }
  return out;
}

function pageWithLayouts(pageFile) {
  return [pageFile, ...layoutsFor(pageFile)];
}

function main() {
  const pages = findPages(path.join(SRC, "app")).sort();
  const findPagesUnder = (prefix) =>
    pages.filter((p) => {
      const rel = path.relative(path.join(SRC, "app"), p).replace(/\\/g, "/");
      return rel.startsWith(prefix);
    });

  const groups = [];
  const assigned = new Set();

  const addGroup = (name, entries) => {
    const { chars } = collectClosure(entries);
    const fresh = [...chars].filter((cp) => !assigned.has(cp)).sort((a, b) => a - b);
    if (!fresh.length) return;
    for (const cp of fresh) assigned.add(cp);
    groups.push({ name, codepointCount: fresh.length, codepoints: fresh });
    console.log(`  ${name.padEnd(16)} +${String(fresh.length).padStart(4)} new chars (closure ${chars.size})`);
  };

  console.log("collecting UI glyph groups:");
  addGroup("ui-shared", [path.join(SRC, "app", "layout.tsx")]);
  addGroup("ui-home", pageWithLayouts(path.join(SRC, "app", "page.tsx")));
  addGroup(
    "ui-result",
    pages
      .filter((p) => /\/(result|reports\/\[id\])\/page\.tsx$/.test(p.replace(/\\/g, "/")))
      .flatMap(pageWithLayouts),
  );
  addGroup("ui-report", [path.join(SRC, "components", "advisor", "ReportPage.tsx")]);
  addGroup(
    "ui-questions",
    findPagesUnder("(advisor)/questions").flatMap(pageWithLayouts),
  );
  addGroup(
    "ui-face-scan",
    findPagesUnder("(advisor)/face-scan").flatMap(pageWithLayouts),
  );
  addGroup(
    "ui-auth",
    [
      ...findPagesUnder("(auth)").flatMap(pageWithLayouts),
      ...findPagesUnder("account").flatMap(pageWithLayouts),
      ...findPagesUnder("diary").flatMap(pageWithLayouts),
      path.join(SRC, "components", "auth", "AuthModal.tsx"),
      path.join(SRC, "components", "auth", "ForgotPasswordForm.tsx"),
    ].filter((p) => fs.existsSync(p)),
  );
  addGroup("ui-account", [
    path.join(SRC, "components", "website", "AccountModal.tsx"),
    path.join(SRC, "components", "website", "AccountRootView.tsx"),
    path.join(SRC, "components", "website", "DiaryPanel.tsx"),
    path.join(SRC, "components", "website", "user-center", "VipPanel.tsx"),
  ].filter((p) => fs.existsSync(p)));
  addGroup(
    "ui-preview",
    findPagesUnder("preview").flatMap(pageWithLayouts),
  );
  addGroup(
    "ui-admin",
    findPagesUnder("admin").flatMap(pageWithLayouts),
  );
  addGroup("ui-rest", walkSourceFiles(SRC));

  const outPath = path.join(__dirname, "ui-slices.json");
  const payload = {
    generator: "scripts/fonts/collect-ui-corpus.mjs",
    groups: groups.map((g) => ({
      name: g.name,
      codepointCount: g.codepointCount,
      codepoints: g.codepoints.map((cp) => cp.toString(16).toUpperCase().padStart(4, "0")),
    })),
  };
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(
    `wrote ${groups.length} UI group slices (${assigned.size} unique chars) -> ${path.relative(ROOT, outPath)}`,
  );
}

main();
