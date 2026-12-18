"""SPEC-26: public/brand/logo-h.svg -> lib/gift/logoPaths.ts (vector logo for the gift certificate PDF, pdf-lib drawSvgPath).

Each shape: d (svg path or circle), tx/ty (svg translate incl. the group's), k (own scale), fill.
Run: python -X utf8 scripts/gift/logo-paths.py
"""
import json
import pathlib
import re
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[2]
NS = "{http://www.w3.org/2000/svg}"
svg = ET.parse(ROOT / "public" / "brand" / "logo-h.svg").getroot()
W, H = float(svg.get("width")), float(svg.get("height"))
shapes = []


def parse_t(t):
    tx = ty = 0.0
    k = 1.0
    if not t:
        return tx, ty, k
    m = re.search(r"translate\(([-\d.]+)[ ,]+([-\d.]+)\)", t)
    if m:
        tx, ty = float(m.group(1)), float(m.group(2))
    m = re.search(r"scale\(([-\d.]+)\)", t)
    if m:
        k = float(m.group(1))
    return tx, ty, k


def walk(el, ox, oy):
    gx, gy, _ = parse_t(el.get("transform"))
    ox, oy = ox + gx, oy + gy
    for ch in el:
        tag = ch.tag.replace(NS, "")
        if tag == "g":
            walk(ch, ox, oy)
        elif tag == "path":
            tx, ty, k = parse_t(ch.get("transform"))
            shapes.append({"d": ch.get("d"), "tx": round(ox + tx, 3), "ty": round(oy + ty, 3), "k": k, "fill": ch.get("fill")})
        elif tag == "circle":
            shapes.append({"c": [float(ch.get("cx")) + ox, float(ch.get("cy")) + oy, float(ch.get("r"))], "fill": ch.get("fill")})


walk(svg, 0, 0)
out = ROOT / "lib" / "gift" / "logoPaths.ts"
out.parent.mkdir(parents=True, exist_ok=True)
body = (
    "/** ГЕНЕРУЄТЬСЯ `scripts/gift/logo-paths.py` з `public/brand/logo-h.svg` — не редагувати. Логотип для PDF-сертифіката (SPEC-26). */\n"
    "export type LogoShape = { d: string; tx: number; ty: number; k: number; fill: string } | { c: [number, number, number]; fill: string };\n"
    f"export const LOGO_SIZE = {{ w: {W:g}, h: {H:g} }} as const;\n"
    f"export const LOGO_SHAPES: readonly LogoShape[] = {json.dumps(shapes, separators=(',', ':'))};\n"
)
out.write_text(body, encoding="utf-8", newline="\n")
print(out, len(shapes))
