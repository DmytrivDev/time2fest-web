"""SPEC-26: static Manrope TTFs for the gift certificate PDF (pdf-lib + fontkit need static TrueType, not variable woff2).

Instances the variable cyrillic and latin woff2 subsets of public/brand/fonts at wght 500 and 800, merges each pair into
one font and writes public/brand/fonts/manrope-cert-{500,800}.ttf. Needs fontTools and brotli.
Run: python -X utf8 scripts/gift/cert-fonts.py
"""
import pathlib
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.merge import Merger

ROOT = pathlib.Path(__file__).resolve().parents[2]
FONTS = ROOT / "public" / "brand" / "fonts"
TMP = ROOT / ".cache" / "cert-fonts"
TMP.mkdir(parents=True, exist_ok=True)

for weight in (500, 800):
    parts = []
    for subset in ("latin", "cyrillic"):
        f = TTFont(FONTS / f"manrope-{subset}.woff2")
        inst = instantiateVariableFont(f, {"wght": weight}, updateFontNames=False)
        inst.flavor = None
        out = TMP / f"{subset}-{weight}.ttf"
        inst.save(out)
        parts.append(str(out))
    merged = Merger().merge(parts)
    merged.flavor = None
    dest = FONTS / f"manrope-cert-{weight}.ttf"
    merged.save(dest)
    print(dest, dest.stat().st_size)
