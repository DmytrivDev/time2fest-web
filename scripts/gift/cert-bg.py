"""Тло PDF-сертифіката подарунка (SPEC-26, рішення власника 2026-12-19): приглушений розмитий салют, як на картці
маршруту v4 (route-share, `scripts/share/route-bg.py`, звідти й техніка): салют із наших затверджених сцен ШІ
(`content/prelaunch/scenes/*-wide.webp`, власний вміст), лише світло, сильно розмите, по краях сторінки; центр, де
текст, майже чорний. Сертифікат кладе цей растр під вектор (A4, 595×842 пт).

Вихід: `public/gift/cert-bg.jpg` (900×1273, JPEG — pdf-lib не вбудовує WebP). Запуск (з `web/`):
python -X utf8 scripts/gift/cert-bg.py   (потрібен Pillow)
"""
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SCENES = ROOT / 'content' / 'prelaunch' / 'scenes'
OUT = ROOT / 'public' / 'gift'
BG = (0x12, 0x12, 0x14)
SKY = (0x1C, 0x1E, 0x46)
CENTER = (0.16, 0.13, 0.84, 0.80)  # текст сертифіката (низ — блок QR, він непрозорий)
CENTER_FILL = 40  # холодна імла: небо сцен, трохи світліше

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
    ImageDraw.Draw(mask).rounded_rectangle((w * CENTER[0], h * CENTER[1], w * CENTER[2], h * CENTER[3]), radius=w * 0.25, fill=CENTER_FILL)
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
    page = compose(900, 1273, [
        ('BR', 0.08, 0.05, 1.5, 1.0),
        ('JP', 0.94, 0.07, 1.6, 0.9),
        ('GB', 0.00, 0.40, 1.5, 0.7),
        ('FR', 1.00, 0.48, 1.4, 0.8),
        ('AU', 0.06, 0.80, 1.3, 0.8),
        ('JP', 0.95, 0.83, 1.3, 0.7),
    ])
    page.save(OUT / 'cert-bg.jpg', quality=80, optimize=True, progressive=True)
    print('cert-bg.jpg', (OUT / 'cert-bg.jpg').stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
