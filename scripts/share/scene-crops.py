"""Аркуші перевірки кадрування сцен на картках «поділитись»: найвужча рамка (квадратна картка штампа, 440×480) для всіх
сцен `raster.json` з точками `lib/share/sceneFocus.json`. Нова сцена набору - прогнати й подивитись, чи не зрізана пам'ятка.

Запуск (з `web/`): python -X utf8 scripts/share/scene-crops.py <тека> [ключ,ключ]   (потрібен Pillow)
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SCENES = ROOT / 'content' / 'prelaunch' / 'scenes'
raster = json.loads((SCENES / 'raster.json').read_text(encoding='utf8'))['scenes']
focus = json.loads((ROOT / 'lib' / 'share' / 'sceneFocus.json').read_text(encoding='utf8'))['focus']
out = Path(sys.argv[1])
only = sys.argv[2].split(',') if len(sys.argv) > 2 else None
keys = [k for k in raster if not only or k in only]
VIS, TOP, W, H, COLS, PAGE = 736, 20, 150, 164, 10, 60
for page in range(0, len(keys), PAGE):
    part = keys[page:page + PAGE]
    sheet = Image.new('RGB', (COLS * (W + 4), -(-len(part) // COLS) * (H + 16)), '#222')
    draw = ImageDraw.Draw(sheet)
    for i, key in enumerate(part):
        im = Image.open(SCENES / Path(raster[key]['src']).name).convert('RGB')
        left = round(max(0, min(im.width - VIS, focus.get(key, 1560) - VIS / 2)))
        x, y = (i % COLS) * (W + 4), (i // COLS) * (H + 16)
        sheet.paste(im.crop((left, TOP, left + VIS, im.height)).resize((W, H), Image.LANCZOS), (x, y + 14))
        draw.text((x + 2, y + 1), key, fill='#fff')
    sheet.save(out / f'scene-crops-{page // PAGE}.png')
