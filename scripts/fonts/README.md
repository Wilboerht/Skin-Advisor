# Han Sans web font subsets

`public/fonts/source-han-sans-cn-{light,regular,medium,bold}.woff2` are the full
fonts still used by the WeChat mini program (`utils/fonts.js`). Web pages no
longer reference those full files directly.

`src/app/fonts-han-sans.generated.css` + `public/fonts/han-sans/` are generated
unicode-range slices so browsers only download the glyph slices used by the
current page, while preserving Source Han Sans for all four weights and full
codepoint coverage.

## Regenerate after changing UI copy or fonts

```bash
# 1. Collect CJK glyphs per page/feature group (TypeScript AST, static imports only)
node scripts/fonts/collect-ui-corpus.cjs

# 2. Slice the four source fonts (requires Python 3 + fontTools + brotli)
npm run fonts:build

# 3. Verify manifest / CSS / woff2 integrity (no Python needed, used by CI)
npm run fonts:check
```

`scripts/fonts/han-frequency.txt` stores a deterministic CJK frequency order
used for fallback slices (generated once from `wordfreq` with
`python scripts/fonts/build-han-sans-subsets.py --write-frequency`).

## Layout

- `punct-common` / `punct-rest` / `ascii` / `symbols`: non-CJK glyphs.
- `ui-*`: characters grouped by page/feature import graph (e.g. `ui-shared`,
  `ui-home`, `ui-result`, `ui-report`). A page only downloads slices containing
  its own copy; co-occurring characters stay in the same slice.
- `ext-*`: remaining glyphs in frequency chunks (400 chars each) covering
  dynamic AI report / user content; loaded only when such characters appear.

## Server poster fonts

`src/lib/report/poster.ts` composites dynamic text with `sharp` text inputs and
explicit `fontfile` paths, so it does not rely on OS/fontconfig CJK fonts:

- `public/fonts/poster/SourceHanSansCN-Regular.otf` — full Source Han Sans CN
  Regular (30,789 cmap entries) for nickname / advice overlay lines.
- `public/fonts/poster/SourceHanSansCN-Bold-Digits.otf` — ASCII digits /
  punctuation subset for score and percentile overlay.

Regenerate both from the brand font pack (requires `NIHPLOD_FONTS_DIR` if the
pack is not at its default Desktop path):

```bash
NIHPLOD_FONTS_DIR="/path/to/NIHPLOD Fonts Pack" python scripts/fonts/build-poster-fonts.py
```

## Result / report routes

`/result` and `/reports/[id]` override `--font-sans` to `--font-system-sans`
(`PingFang SC`, `Hiragino Sans GB`, `Source Han Sans SC`, `Microsoft YaHei`,
`Noto Sans SC`, `Noto Sans CJK SC`) so AI-generated report text uses system CJK
fonts for full glyph coverage and does not download Han Sans slices. Site pages
such as home/login/questionnaire/history keep the self-hosted Source Han slices.

## Safety rules

- Do not delete the full source fonts unless the mini program stops using them.
- The generator validates that slices do not overlap and cover the exact source
  cmap (7,549 codepoints).
- Subset filenames contain a content hash, so `/fonts/han-sans/*` can stay
  `Cache-Control: public, max-age=31536000, immutable`.
- Keep `--font-sans` fallback stack (`PingFang SC`, `Source Han Sans SC`,
  `Microsoft YaHei`) so any missing glyph falls back gracefully.
