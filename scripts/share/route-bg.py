"""Фон картки маршруту (рішення власника 2026-12-18, v4): приглушений розмитий салют, як на фото з малою глибиною різкості.

Беремо салют із наших затверджених сцен ШІ (`content/prelaunch/scenes/*-wide.webp`, власний вміст), лишаємо лише світло
(небо віднімаємо), сильно розмиваємо й розкладаємо по краях кадру (частина обрізана краями), центр, де текст, мапа й
прапори, лишається майже чорним. Плюс ледь помітна холодна імла кольору неба сцен. Результат уже на тлі #121214:
`public/share/route-bg-story.webp` (540×960) і `route-bg-square.webp` (540×540); картка розтягує їх на 1080.

Запуск (з `web/`): python -X utf8 scripts/share/route-bg.py   (потрібен Pillow)
"""
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SCENES = ROOT / 'content' / 'prelaunch' / 'scenes'
OUT = ROOT / 'public' / 'share'
BG = (0x12, 0x12, 0x14)
SKY = (0x1C, 0x1E, 0x46)  # холодна імла: небо сцен, трохи світліше

# Салют у сценах (1920×823): країна, рамка (x0, y0, x1, y1) над силуетом міста.
CROPS = {
    'BR': (1130, 40, 1590, 410),
    'GB': (1250, 150, 1490, 400),
    'AU': (1300, 60, 1840, 420),
    'FR': (1590, 40, 1880, 440),
    'JP': (1570, 40, 1800, 330),
}


def light(code: str) -> Image.Image:
    """Лише світло салюту: небо віднято, слабке (дим, заграва) погашене."""
    im = Image.open(SCENES / f'{code}-wide.webp').convert('RGB').crop(CROPS[code])
    sky = Image.new('RGB', im.size, im.getpixel((4, 4)))
    lit = ImageChops.subtract(im, sky)
    return lit.point(lambda v: 0 if v < 18 else min(255, int((v - 18) * 1.3)))


def compose(w: int, h: int, spots: list[tuple[str, float, float, float, float]]) -> Image.Image:
    layer = Image.new('RGB', (w, h), (0, 0, 0))
    for code, cx, cy, scale, gain in spots:
        p = light(code)
        p = p.resize((int(p.width * scale), int(p.height * scale)), Image.LANCZOS)
        p = p.point(lambda v, g=gain: int(v * g))
        # Краї вирізки розтушовані: жодної прямої межі.
        fm = Image.new('L', p.size, 0)
        ImageDraw.Draw(fm).ellipse((p.width * 0.08, p.height * 0.08, p.width * 0.92, p.height * 0.92), fill=255)
        fm = fm.filter(ImageFilter.GaussianBlur(min(p.size) / 8))
        p = Image.composite(p, Image.new('RGB', p.size), fm)
        layer = ImageChops.add(layer, _place(p, w, h, cx, cy))
    # Мала глибина різкості: трохи видно промені (легке розмиття) під м'яким ореолом (сильне розмиття).
    soft = layer.filter(ImageFilter.GaussianBlur(w / 110))
    halo = layer.filter(ImageFilter.GaussianBlur(w / 28))
    # Середнє, а не сума: без перенасичення (зелені центри від обрізаного червоного каналу).
    layer = Image.blend(soft, halo, 0.5)
    # Центр (текст, мапа, прапори) майже чистий: світло — ближче до країв.
    mask = Image.new('L', (w, h), 255)
    ImageDraw.Draw(mask).rounded_rectangle((w * 0.18, h * 0.16, w * 0.82, h * 0.84), radius=w * 0.25, fill=60)
    mask = mask.filter(ImageFilter.GaussianBlur(w / 8))
    layer = Image.composite(layer, Image.new('RGB', (w, h)), mask)
    # Непрозорість ~25-30 %.
    layer = layer.point(lambda v: int(v * 0.5))
    # Холодна імла кольору неба сцен, згори й знизу, плавно.
    grad = Image.linear_gradient('L').resize((w, h))
    edge = ImageChops.lighter(grad, grad.transpose(Image.FLIP_TOP_BOTTOM)).point(lambda v: max(0, v - 128) * 2)
    base = Image.composite(Image.new('RGB', (w, h), SKY), Image.new('RGB', (w, h), BG), edge.point(lambda v: int(v * 0.35)))
    out = ImageChops.add(base, layer)
    # Дизеринг проти смуг на плавних переходах.
    noise = Image.effect_noise((w, h), 3).convert('L').point(lambda v: v - 128 + 1 if v > 128 else 0)
    return ImageChops.add(out, Image.merge('RGB', (noise, noise, noise)))


def _place(p: Image.Image, w: int, h: int, cx: float, cy: float) -> Image.Image:
    canvas = Image.new('RGB', (w, h), (0, 0, 0))
    canvas.paste(p, (int(cx * w - p.width / 2), int(cy * h - p.height / 2)))
    return canvas


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    story = compose(540, 960, [
        ('BR', 0.12, 0.07, 1.3, 1.0),
        ('JP', 0.92, 0.09, 1.4, 0.9),
        ('GB', 0.00, 0.45, 1.3, 0.7),
        ('FR', 1.02, 0.60, 1.2, 0.8),
        ('AU', 0.20, 0.97, 1.1, 1.0),
        ('JP', 0.92, 0.95, 1.2, 0.8),
    ])
    story.save(OUT / 'route-bg-story.webp', quality=90, method=6)
    square = compose(540, 540, [
        ('BR', 0.06, 0.06, 1.0, 1.0),
        ('JP', 0.96, 0.08, 1.1, 0.9),
        ('AU', 0.10, 0.98, 0.9, 0.9),
        ('FR', 0.98, 0.96, 1.0, 0.8),
    ])
    square.save(OUT / 'route-bg-square.webp', quality=90, method=6)
    for f in ('route-bg-story.webp', 'route-bg-square.webp'):
        print(f, (OUT / f).stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
