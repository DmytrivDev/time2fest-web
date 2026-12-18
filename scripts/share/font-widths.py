"""Ширини знаків Manrope (вага 700 і 800) для картки маршруту: щоб розклад знав, скільки місця займе нік, місто й підписи,
і зменшував або скорочував їх з «…», а не вилазив за край. Джерело — ті самі файли, що вбудовуються в картинку
(`public/brand/fonts/*.woff2`). Результат: `lib/share/manropeWidths.json` (частки кегля, 3 знаки після коми).

Запуск (з `web/`): python -X utf8 scripts/share/font-widths.py   (потрібен fontTools з brotli)
"""
import json
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
out: dict[str, dict[str, float]] = {}
for weight in (700, 800):
    table: dict[str, float] = {}
    for name in ('manrope-latin.woff2', 'manrope-cyrillic.woff2'):
        font = instantiateVariableFont(TTFont(ROOT / 'public' / 'brand' / 'fonts' / name), {'wght': weight})
        upm = font['head'].unitsPerEm
        hmtx = font['hmtx']
        for code, glyph in font.getBestCmap().items():
            table.setdefault(chr(code), round(hmtx[glyph][0] / upm, 3))
    out[str(weight)] = dict(sorted(table.items()))
dest = ROOT / 'lib' / 'share' / 'manropeWidths.json'
dest.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print(dest, sum(len(v) for v in out.values()), 'glyphs')
