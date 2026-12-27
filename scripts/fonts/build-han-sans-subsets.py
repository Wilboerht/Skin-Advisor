#!/usr/bin/env python3
"""Build unicode-range subsets for the NIHPLOD Han Sans web fonts.

The full web fonts are kept in public/fonts for the WeChat mini program.
Each web weight is split into unicode-range slices:
  - punctuation / symbols
  - UI groups collected from page import graphs (co-occurring copy stays together)
  - frequency-ordered fallback chunks covering every remaining glyph
Browsers only download slices containing characters rendered on the page.

Usage:
  node scripts/fonts/collect-ui-corpus.cjs
  python scripts/fonts/build-han-sans-subsets.py
  python scripts/fonts/build-han-sans-subsets.py --write-frequency

Requires: fontTools, brotli (and wordfreq only for --write-frequency).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
FONT_DIR = ROOT / "public" / "fonts"
OUT_DIR = FONT_DIR / "han-sans"
CSS_PATH = ROOT / "src" / "app" / "fonts-han-sans.generated.css"
MANIFEST_PATH = ROOT / "scripts" / "fonts" / "manifest.json"
FREQUENCY_PATH = ROOT / "scripts" / "fonts" / "han-frequency.txt"

WEIGHTS = {
    "light": ("source-han-sans-cn-light.woff2", 300),
    "regular": ("source-han-sans-cn-regular.woff2", 400),
    "medium": ("source-han-sans-cn-medium.woff2", 500),
    "bold": ("source-han-sans-cn-bold.woff2", 700),
}

UI_SLICES_PATH = ROOT / "scripts" / "fonts" / "ui-slices.json"

CJK_START = 0x4E00
CJK_END = 0x9FFF
FALLBACK_CHUNK_SIZE = 400


def is_cjk(cp: int) -> bool:
    return CJK_START <= cp <= CJK_END


def is_punctuation(cp: int) -> bool:
    return (
        0x2000 <= cp <= 0x206F
        or 0x3000 <= cp <= 0x303F
        or 0xFE10 <= cp <= 0xFE1F
        or 0xFE30 <= cp <= 0xFE4F
        or 0xFF00 <= cp <= 0xFFEF
        or cp in (0x00A5, 0x00B7)
    )


def read_ui_groups() -> list[tuple[str, list[int]]]:
    if not UI_SLICES_PATH.exists():
        raise SystemExit(
            f"missing {UI_SLICES_PATH.relative_to(ROOT)}; run `node scripts/fonts/collect-ui-corpus.cjs` first"
        )
    data = json.loads(UI_SLICES_PATH.read_text(encoding="utf-8"))
    groups = []
    for group in data.get("groups", []):
        name = str(group.get("name") or "").strip()
        if not name:
            continue
        cps = [int(token, 16) for token in group.get("codepoints", [])]
        groups.append((name, cps))
    return groups


def write_frequency_file() -> None:
    """Generate a deterministic CJK frequency ordering from wordfreq."""
    from wordfreq import zipf_frequency

    sample = TTFont(str(FONT_DIR / WEIGHTS["regular"][0]))
    cmap = sorted(cp for cp in sample.getBestCmap() if is_cjk(cp))
    ranked = sorted(cmap, key=lambda cp: (-zipf_frequency(chr(cp), "zh"), cp))

    lines = [
        "# CJK codepoint frequency order for NIHPLOD Han Sans web subsetting.",
        "# Generated from wordfreq (zh) single-character Zipf frequencies; ties sorted by codepoint.",
        "# One hex codepoint per token, 16 tokens per line.",
    ]
    for i in range(0, len(ranked), 16):
        lines.append(" ".join(f"{cp:04X}" for cp in ranked[i : i + 16]))
    FREQUENCY_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"wrote frequency list ({len(ranked)} chars) -> {FREQUENCY_PATH.relative_to(ROOT)}")


def read_frequency_order() -> list[int]:
    if not FREQUENCY_PATH.exists():
        raise SystemExit(
            f"missing {FREQUENCY_PATH.relative_to(ROOT)}; run with --write-frequency first"
        )
    seen: set[int] = set()
    order: list[int] = []
    for line in FREQUENCY_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        for token in line.split():
            cp = int(token, 16)
            if cp not in seen:
                seen.add(cp)
                order.append(cp)
    return order


def format_unicode_range(codepoints: list[int]) -> str:
    cps = sorted(set(codepoints))
    runs: list[tuple[int, int]] = []
    start = prev = cps[0]
    for cp in cps[1:]:
        if cp == prev + 1:
            prev = cp
        else:
            runs.append((start, prev))
            start = prev = cp
    runs.append((start, prev))
    parts = []
    for a, b in runs:
        if a == b:
            parts.append(f"U+{a:04X}")
        else:
            parts.append(f"U+{a:04X}-{b:04X}")
    return ",".join(parts)


COMMON_PUNCTUATION = {
    0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026,
    0x3001, 0x3002, 0x3008, 0x3009, 0x300A, 0x300B,
    0x300C, 0x300D, 0x300E, 0x300F, 0x3010, 0x3011,
    0x3014, 0x3015, 0x00A5, 0x00B7, 0xFF01, 0xFF05,
    0xFF08, 0xFF09, 0xFF0C, 0xFF1A, 0xFF1B, 0xFF1F,
    0xFF5E, 0xFFE5,
}


def build_slices(cmap: set[int], frequency_order: list[int]) -> list[tuple[str, list[int]]]:
    non_cjk = sorted(cp for cp in cmap if not is_cjk(cp))
    punct_common = [cp for cp in non_cjk if cp in COMMON_PUNCTUATION]
    punct_rest = [
        cp for cp in non_cjk if is_punctuation(cp) and cp not in COMMON_PUNCTUATION
    ]
    ascii_cps = [
        cp
        for cp in non_cjk
        if not is_punctuation(cp) and cp <= 0x024F
    ]
    symbols = [
        cp
        for cp in non_cjk
        if not is_punctuation(cp) and cp > 0x024F
    ]
    if not punct_common or not punct_rest or not ascii_cps or not symbols:
        raise SystemExit("source font cmap punctuation/symbol split failed")

    slices: list[tuple[str, list[int]]] = [
        ("punct-common", punct_common),
        ("punct-rest", punct_rest),
        ("ascii", ascii_cps),
        ("symbols", symbols),
    ]
    assigned: set[int] = set()

    # Page/feature UI groups: characters co-occurring on a page stay together,
    # so a page only triggers the slices containing its own copy.
    for name, cps in read_ui_groups():
        fresh = sorted({cp for cp in cps if cp in cmap and cp not in assigned})
        if not fresh:
            continue
        for cp in fresh:
            assigned.add(cp)
        slices.append((name, fresh))

    # Remaining glyphs (dynamic/AI/user content): full coverage by frequency.
    remaining_cjk = [cp for cp in frequency_order if cp in cmap and is_cjk(cp) and cp not in assigned]
    missing = sorted(
        cp for cp in cmap if is_cjk(cp) and cp not in assigned and cp not in set(remaining_cjk)
    )
    remaining_cjk.extend(missing)
    for i in range(0, len(remaining_cjk), FALLBACK_CHUNK_SIZE):
        part = remaining_cjk[i : i + FALLBACK_CHUNK_SIZE]
        if part:
            slices.append((f"ext-{i // FALLBACK_CHUNK_SIZE + 1:02d}", part))

    all_cps = [cp for _, cps in slices for cp in cps]
    if len(all_cps) != len(set(all_cps)):
        raise SystemExit("slice sets overlap")
    if set(all_cps) != cmap:
        raise SystemExit(
            f"slice sets do not cover source cmap exactly "
            f"(missing {len(cmap - set(all_cps))}, extra {len(set(all_cps) - cmap)})"
        )
    return slices


def subset_font(source: Path, dest: Path, codepoints: list[int]) -> None:
    options = subset.Options()
    options.flavor = "woff2"
    options.layout_features = ["*"]
    options.recalc_timestamp = False
    options.name_IDs = ["*"]
    options.name_legacy = True
    options.notdef_glyph = True
    options.notdef_outline = True
    options.recommended_glyphs = True
    font = subset.load_font(str(source), options)
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=codepoints)
    subsetter.subset(font)
    dest.parent.mkdir(parents=True, exist_ok=True)
    subset.save_font(font, str(dest), options)
    font.close()


def sha256_short(path: Path) -> str:
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    return digest[:10]


def sha256_full(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--write-frequency",
        action="store_true",
        help="regenerate scripts/fonts/han-frequency.txt using wordfreq",
    )
    args = parser.parse_args()

    if args.write_frequency:
        write_frequency_file()

    source_fonts = {key: FONT_DIR / filename for key, (filename, _) in WEIGHTS.items()}
    for key, path in source_fonts.items():
        if not path.exists():
            raise SystemExit(f"missing source font for {key}: {path}")

    fonts = {key: TTFont(str(path)) for key, path in source_fonts.items()}
    cmap_sets = {key: set(font.getBestCmap()) for key, font in fonts.items()}
    regular_cmap = cmap_sets["regular"]
    for key, cps in cmap_sets.items():
        if cps != regular_cmap:
            raise SystemExit(f"source font cmap mismatch for {key}")
    for font in fonts.values():
        font.close()

    slices = build_slices(regular_cmap, read_frequency_order())

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    slice_entries = []
    css_blocks: list[str] = []
    total_bytes = 0

    for slice_name, cps in slices:
        unicode_range = format_unicode_range(cps)
        files: dict[str, dict[str, object]] = {}
        for weight_key, (_, weight_value) in WEIGHTS.items():
            tmp_path = OUT_DIR / f".tmp-{slice_name}-{weight_key}.woff2"
            subset_font(source_fonts[weight_key], tmp_path, cps)
            digest = sha256_short(tmp_path)
            filename = f"{slice_name}.{digest}.woff2"
            final_path = OUT_DIR / filename
            tmp_path.replace(final_path)
            size = final_path.stat().st_size
            total_bytes += size
            files[str(weight_value)] = {
                "file": filename,
                "bytes": size,
                "sha256": sha256_full(final_path),
            }
            css_blocks.append(
                "@font-face {\n"
                '  font-family: "NIHPLOD Han Sans";\n'
                f'  src: url("/fonts/han-sans/{filename}") format("woff2");\n'
                f"  font-weight: {weight_value};\n"
                "  font-style: normal;\n"
                "  font-display: swap;\n"
                f"  unicode-range: {unicode_range};\n"
                "}"
            )
        slice_entries.append(
            {
                "name": slice_name,
                "codepointCount": len(cps),
                "unicodeRange": unicode_range,
                "files": files,
            }
        )
        sizes = ", ".join(
            f"{w}:{int(files[str(w)]['bytes']) // 1024}KB"
            for _, w in WEIGHTS.values()
        )
        print(f"  {slice_name:<10} {len(cps):5d} chars  [{sizes}]")

    css = (
        "/* AUTO-GENERATED by scripts/fonts/build-han-sans-subsets.py. Do not edit by hand. */\n"
        "/* Full-coverage Source Han Sans CN split into unicode-range slices; original full\n"
        "   fonts remain in public/fonts for the WeChat mini program. */\n\n"
        + "\n\n".join(css_blocks)
        + "\n"
    )
    CSS_PATH.write_text(css, encoding="utf-8")

    manifest = {
        "generator": "scripts/fonts/build-han-sans-subsets.py",
        "sourceFonts": {
            key: {
                "file": str(source_fonts[key].relative_to(ROOT)).replace("\\", "/"),
                "sha256": sha256_full(source_fonts[key]),
            }
            for key in WEIGHTS
        },
        "frequencyFile": str(FREQUENCY_PATH.relative_to(ROOT)).replace("\\", "/"),
        "uiCorpusFile": str(UI_SLICES_PATH.relative_to(ROOT)).replace("\\", "/"),
        "sourceCmapSize": len(regular_cmap),
        "weights": {key: weight for key, (_, weight) in WEIGHTS.items()},
        "slices": slice_entries,
        "totalFontBytes": total_bytes,
        "css": {
            "file": str(CSS_PATH.relative_to(ROOT)).replace("\\", "/"),
            "bytes": len(css.encode("utf-8")),
            "fontFaceCount": len(css_blocks),
        },
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        f"generated {len(slice_entries)} slices x {len(WEIGHTS)} weights = "
        f"{len(css_blocks)} files, total {total_bytes / 1024 / 1024:.2f} MB"
    )
    print(f"css: {CSS_PATH.relative_to(ROOT)} ({len(css.encode('utf-8')) / 1024:.1f} KB raw)")
    print(f"manifest: {MANIFEST_PATH.relative_to(ROOT)}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # pragma: no cover - CLI feedback
        print(f"ERROR: {exc}", file=sys.stderr)
        raise
