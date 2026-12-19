"""Тло подарунка (SPEC-26, вибір власника 2026-12-19, варіант B): золоті лінії салюту на темному синьому
(`bg-ai/B-gold-foil.png`, 864×1152, згенеровано Nano Banana 3, ліцензія наша). Кольори не змінюємо.

Вихід у `public/gift/`:
- `cert-bg.jpg` - тло PDF-сертифіката (pdf-lib не вбудовує WebP): салют зменшено до 62 % і притиснуто до країв (не
  під логотипом і заголовком), пропорції картки A4 (547×794 пт) - подовженням порожнього низу, без спотворення.
- `card-bg.webp` - картка сторінки друга `/gift/` (вузька, з текстом на всю ширину): лише два верхні салюти,
  зменшені й притиснуті до кутів, на рівному тлі #0c141f (колір картинки); центрований заголовок картки стоїть між і
  під ними, текст і форма нижче - на чистому тлі. Однаково для телефона й десктопа (масштаб - від ширини картки).

Запуск (з `web/`): python -X utf8 scripts/share/gift-bg.py <шлях до B-gold-foil.png>   (потрібен Pillow)
Техніка обробки - як у `scripts/share/route-bg.py` (Pillow, без мережі).
"""
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public' / 'gift'
CARD_RATIO = 547 / 794  # картка сертифіката: A4 мінус поля 24 пт
SPLIT = 0.80  # нижче - порожнє тло без салюту, його можна розтягувати


def extend(src: Image.Image, h: int) -> Image.Image:
    """Висота `h` без спотворення салюту: розтягуємо лише порожній низ."""
    w, h0 = src.size
    cut = int(h0 * SPLIT)
    top = src.crop((0, 0, w, cut))
    bottom = src.crop((0, cut, w, h0)).resize((w, h - cut), Image.LANCZOS)
    out = Image.new('RGB', (w, h))
    out.paste(top, (0, 0))
    out.paste(bottom, (0, cut))
    return out


def narrow(src: Image.Image, k: float) -> Image.Image:
    """Ліва й права смуги салюту зменшені до `k` і притиснуті до країв; між ними - чисте тло з середини."""
    w, h = src.size
    strip = int(w * 0.40)
    # Середина - чисте тло: середній стовпчик картинки (вертикальний градієнт) на всю ширину.
    mid = src.crop((w // 2, 0, w // 2 + 1, h)).resize((w, h), Image.BILINEAR).filter(ImageFilter.GaussianBlur(6))
    out = mid
    sw, sh = int(strip * k), int(h * k)
    left = src.crop((0, 0, strip, h)).resize((sw, sh), Image.LANCZOS)
    right = src.crop((w - strip, 0, w, h)).resize((sw, sh), Image.LANCZOS)
    # Від смуг беремо лише золоті лінії - оригінальні пікселі (колір не змінюємо) через маску яскравості
    # (смуга світліша за своє розмите тло); темне тло смуг не потрапляє, тож швів немає.
    for strip_im, x in ((left, 0), (right, w - sw)):
        lum = strip_im.convert('L')
        mask = ImageChops.subtract(lum, lum.filter(ImageFilter.GaussianBlur(18))).point(lambda v: min(255, v * 6))
        out.paste(strip_im, (x, 0), mask)
    return out


CARD_BG = (12, 20, 31)  # #0c141f - тло картинки посередині; те саме - `background-color` картки


def corners(src: Image.Image, w: int, k: float) -> Image.Image:
    """Смуга для картки: верхні салюти (ліворуч і праворуч, без бічних нижче) на рівному тлі, лише лінії."""
    sw, sh = src.size
    box_w, box_h = int(sw * 0.38), int(sh * 0.30)
    s = w / sw * k
    cw, ch = int(box_w * s), int(box_h * s)
    out = Image.new('RGB', (w, ch + 8), CARD_BG)
    for crop, x in (((0, 0, box_w, box_h), 0), ((sw - box_w, 0, sw, box_h), w - cw)):
        part = src.crop(crop).resize((cw, ch), Image.LANCZOS)
        lum = part.convert('L')
        mask = ImageChops.subtract(lum, lum.filter(ImageFilter.GaussianBlur(12))).point(lambda v: min(255, v * 6))
        out.paste(part, (x, 0), mask)
    return out


def main() -> None:
    src = Image.open(sys.argv[1]).convert('RGB')
    OUT.mkdir(parents=True, exist_ok=True)
    w = 900
    h = round(w / CARD_RATIO)
    scaled = narrow(src, 0.62).resize((w, round(src.height * w / src.width)), Image.LANCZOS)
    cert = extend(scaled, h)
    cert.save(OUT / 'cert-bg.jpg', quality=82, optimize=True, progressive=True)
    corners(src, 720, 0.62).save(OUT / 'card-bg.webp', quality=82, method=6)
    for name in ('cert-bg.jpg', 'card-bg.webp'):
        print(name, (OUT / name).stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
