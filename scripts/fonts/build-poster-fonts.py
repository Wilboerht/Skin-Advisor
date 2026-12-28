#!/usr/bin/env python3
"""Prepare the server-side poster fonts (bundled with sharp text fontfile).

The poster renderer never depends on OS-installed CJK fonts:
  - Regular: full Source Han Sans CN Regular OTF (all glyphs, nickname/advice).
  - Bold digits: small OTF subset with ASCII + em dash/ellipsis/currency.

Usage:
  NIHPLOD_FONTS_DIR="/path/to/NIHPLOD Fonts Pack" python scripts/fonts/build-poster-fonts.py

Requires: fontTools (already used by build-han-sans-subsets.py).
"""

from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "fonts" / "poster"
DEFAULT_FONTS_DIR = Path(r"C:\Users\hongk\Desktop\NIHPLOD Fonts Pack")


def main() -> None:
    fonts_dir = Path(os.environ.get("NIHPLOD_FONTS_DIR") or DEFAULT_FONTS_DIR)
    regular_src = fonts_dir / "SourceHanSansCN-Regular.otf"
    bold_src = fonts_dir / "SourceHanSansCN-Bold.otf"
    for src in (regular_src, bold_src):
        if not src.exists():
            raise SystemExit(f"missing source font: {src} (set NIHPLOD_FONTS_DIR)")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    regular_dest = OUT_DIR / "SourceHanSansCN-Regular.otf"
    shutil.copyfile(regular_src, regular_dest)
    print(f"copied {regular_dest.relative_to(ROOT)} ({regular_dest.stat().st_size // 1024} KB)")

    want = sorted(set(range(0x20, 0x7F)) | {0x00A5, 0x2014, 0x2026})
    options = subset.Options()
    options.layout_features = []
    options.recalc_timestamp = False
    options.name_IDs = ["*"]
    options.notdef_glyph = True
    options.notdef_outline = True
    font = subset.load_font(str(bold_src), options)
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=want)
    subsetter.subset(font)
    bold_dest = OUT_DIR / "SourceHanSansCN-Bold-Digits.otf"
    subset.save_font(font, str(bold_dest), options)
    font.close()
    print(f"subset {bold_dest.relative_to(ROOT)} ({bold_dest.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # pragma: no cover
        print(f"ERROR: {exc}", file=sys.stderr)
        raise
