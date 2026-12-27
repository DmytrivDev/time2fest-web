/**
 * Спільне малювання карток «Поділитися» штампом і кімнатою (рішення власника 2026-12-27; еталон -
 * `docs/site/remarks-2026-12-27/share-variants/v3/`): нічне небо з феєрверками (`public/share/fire-*.webp`), сцена
 * набору в рамці, назва з прапором, гірлянда, логотип і адреса внизу. Картка маршруту має своє тло (`lib/schedule/routeImage.ts`).
 *
 * Усе - звичайні фігури, градієнти й `data:`-картинки: без `feGaussianBlur` і `mix-blend-mode`, бо Safari у SVG-картинці
 * малює їх ненадійно; сяйво рахуємо градієнтом за профілем того самого розмиття.
 */
import { SHARE_SIZE, type ShareRatio } from '@/lib/offers/shareImage';
import { SHARE_FONT_FAMILY } from '@/lib/share/shareFont';
import { fitText, hasGlyph, textWidth, type FittedText, type ShareWeight } from '@/lib/share/textFit';
import type { InlineImage } from '@/lib/share/useInlineImages';
import focusJson from './sceneFocus.json';

export const CARD = { yellow: '#FCE286', ink: '#ECECEF', cream: '#F4EEDF', coral: '#D93A41', dark: '#23232C', label: '#8A7440', night: '#0D0F28' } as const;
export const CARD_BG_SRC: Record<ShareRatio, string> = { story: '/share/fire-story.webp', square: '/share/fire-square.webp' };
export const CARD_LOGO_SRC = '/brand/logo-h.svg';
export const CARD_HOST = 'time2fest.com';

/** Картинки картки: прапори й сцени приходять готовими `data:`-адресами; чого немає - тихе тло замість дірки. */
export interface CardAssets {
  bg?: InlineImage | undefined;
  logo?: InlineImage | undefined;
  /** `<style>` з вбудованим шрифтом (`shareFontStyle`). */
  fontStyle: string;
}

export interface CardScene {
  image: InlineImage | undefined;
  /** Ключ сцени набору (`raster.json`) - точка пам'ятки. */
  unit?: string | undefined;
}

const SCENE_W = 1920;
const FOCUS = (focusJson as { focus: Record<string, number> }).focus;
const FOCUS_DEFAULT = 1560;

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Число для SVG: до десятих. */
export const n1 = (v: number) => String(Math.round(v * 10) / 10);

/** Назва місця шрифтом картки: літера, якої немає у вбудованому шрифті («ș», «ă»), - без діакритики, а не чужим шрифтом. */
export const fontSafe = (s: string) =>
  [...s].map((c) => { const base = c.normalize('NFD')[0]!; return hasGlyph(c) || !hasGlyph(base) ? c : base; }).join('');

/** Унікальні id градієнтів і вирізів у межах однієї картки. */
export type Uid = () => string;
export const uidMaker = (): Uid => {
  let i = 0;
  return () => `c${++i}`;
};

interface TextOpts {
  weight?: ShareWeight;
  fill?: string;
  anchor?: 'start' | 'middle' | 'end';
  spacing?: number;
}

export function label(x: number, y: number, s: string, size: number, { weight = 800, fill = CARD.ink, anchor = 'start', spacing = 0 }: TextOpts = {}): string {
  return `<text x="${n1(x)}" y="${n1(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ''}>${esc(s)}</text>`;
}

/** Круглий прапор; файлу немає - сіре коло. */
export function flagArt(flag: InlineImage | undefined, x: number, y: number, d: number): string {
  return flag
    ? `<image href="${esc(flag.uri)}" x="${n1(x)}" y="${n1(y)}" width="${n1(d)}" height="${n1(d)}"/>`
    : `<circle cx="${n1(x + d / 2)}" cy="${n1(y + d / 2)}" r="${n1(d / 2)}" fill="#4A4A52"/>`;
}

/** Плашка-ключ по центру. */
export function pill(cx: number, y: number, s: string, size = 32, h = 66): string {
  const w = textWidth(s, size, 800, 2) + 64;
  return `<rect x="${n1(cx - w / 2)}" y="${y}" width="${n1(w)}" height="${h}" rx="${h / 2}" fill="rgba(252,226,134,.12)" stroke="rgba(252,226,134,.45)" stroke-width="2"/>${label(cx + 1, y + h / 2 + size * 0.36, s, size, { fill: CARD.yellow, anchor: 'middle', spacing: 2 })}`;
}

/**
 * Сцена в прямокутнику «як cover» навколо пам'ятки: зайва ширина показує місто ліворуч. `top` - скільки px неба сцени
 * сховати вгорі. Сцени немає - нічне тло.
 */
export function sceneArt(uid: Uid, scene: CardScene, x: number, y: number, w: number, h: number, r: number, top = 0): string {
  const id = uid();
  const clip = `<clipPath id="${id}"><rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${r}"/></clipPath>`;
  let art = `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" fill="#1B1D44"/>`;
  const im = scene.image;
  if (im) {
    const sh = SCENE_W / im.aspect;
    const k = Math.max(h / (sh - top), w / SCENE_W);
    const vis = w / k;
    // Не широка сцена (без растру) - її середина.
    const focus = im.aspect > 2 ? ((scene.unit ? FOCUS[scene.unit] : undefined) ?? FOCUS_DEFAULT) : SCENE_W / 2;
    const x0 = Math.max(0, Math.min(SCENE_W - vis, focus - vis / 2));
    art += `<image href="${esc(im.uri)}" x="${n1(x - x0 * k)}" y="${n1(y - top * k)}" width="${n1(SCENE_W * k)}" height="${n1(sh * k)}" preserveAspectRatio="none"/>`;
  }
  return `${clip}<g clip-path="url(#${id})">${art}</g>`;
}

/** Рядок «прапор + назва» по центру (`before`) чи «назва + прапор» (`after`). */
export function placeName(cx: number, y: number, s: string, flag: InlineImage | undefined, maxW: number, size: number, min: number, fill: string, side: 'before' | 'after'): string {
  if (side === 'after') {
    const f = fitText(fontSafe(s), maxW, size, min, 800, 1.05);
    const x = cx - f.width / 2;
    const tw = f.width - f.size * 1.05;
    return label(x, y, f.text, f.size, { fill }) + flagArt(flag, x + tw + f.size * 0.23, y - f.size * 0.77, f.size * 0.82);
  }
  const f = fitText(fontSafe(s), maxW, size, min, 800, 1.25);
  const x = cx - f.width / 2;
  return flagArt(flag, x, y - f.size * 0.86, f.size) + label(x + f.size * 1.25, y, f.text, f.size, { fill });
}

/** Рядок по центру, що завжди влазить. */
export function centered(y: number, s: string, maxW: number, size: number, min: number, fill: string = CARD.ink): string {
  const f: FittedText = fitText(s, maxW, size, min);
  return label(540, y, f.text, f.size, { fill, anchor: 'middle' });
}

/** Логотип ліворуч і адреса праворуч унизу. */
export function footer(ratio: ShareRatio, assets: CardAssets, squareShift = 0): string {
  const st = ratio === 'story';
  const h = st ? 62 : 56;
  const x = st ? 80 : 60;
  const y = st ? 1692 : 966 + squareShift;
  const logo = assets.logo ? `<image href="${esc(assets.logo.uri)}" x="${x}" y="${y}" width="${n1(h * assets.logo.aspect)}" height="${h}"/>` : '';
  return logo + label(st ? 1000 : 1020, st ? 1740 : 1008 + squareShift, CARD_HOST, st ? 46 : 42, { fill: CARD.yellow, anchor: 'end' });
}

function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x < 0 ? -y : y;
}
/** Зупинки градієнта - край фігури на `edge` з розмиттям `sigma`, на відрізку довжини `len`. */
function blurStops(edge: number, sigma: number, len: number, color: string, opacity: number): string {
  return Array.from({ length: 13 }, (_, i) => {
    const d = (i / 12) * len;
    const p = i === 12 ? 0 : 0.5 * (1 - erf((d - edge) / (sigma * Math.SQRT2)));
    return `<stop offset="${(i / 12).toFixed(3)}" stop-color="${color}" stop-opacity="${(p * opacity).toFixed(3)}"/>`;
  }).join('');
}

/** М'яке сяйво навколо прямокутника (замість розмитої фігури): чотири смуги й чотири кути. */
export function rectGlow(uid: Uid, x: number, y: number, w: number, h: number, color: string, opacity: number, sigma: number): string {
  const inn = Math.round(sigma * 2.3);
  const len = inn + sigma * 3;
  const stops = blurStops(inn, sigma, len, color, opacity);
  const l = x + inn;
  const r = x + w - inn;
  const t = y + inn;
  const b = y + h - inn;
  const lin = (x1: number, y1: number, x2: number, y2: number, rect: string) => {
    const id = uid();
    return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient><rect ${rect} fill="url(#${id})"/>`;
  };
  const corner = (cx: number, cy: number, sx: number, sy: number) => {
    const id = uid();
    return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${len}">${stops}</radialGradient><rect x="${sx < 0 ? cx - len : cx}" y="${sy < 0 ? cy - len : cy}" width="${len}" height="${len}" fill="url(#${id})"/>`;
  };
  return (
    lin(0, t, 0, t - len, `x="${l}" y="${t - len}" width="${r - l}" height="${len}"`) +
    lin(0, b, 0, b + len, `x="${l}" y="${b}" width="${r - l}" height="${len}"`) +
    lin(l, 0, l - len, 0, `x="${l - len}" y="${t}" width="${len}" height="${b - t}"`) +
    lin(r, 0, r + len, 0, `x="${r}" y="${t}" width="${len}" height="${b - t}"`) +
    corner(l, t, -1, -1) +
    corner(r, t, 1, -1) +
    corner(l, b, -1, 1) +
    corner(r, b, 1, 1)
  );
}

const BULBS = [CARD.yellow, '#F94A51', '#9ED0FF', '#F6A65A'];

/** Гірлянда: чотири провиси по шість лампочок від `x0` до `x1`. */
export function garland(uid: Uid, x0: number, x1: number, y: number, st: boolean): string {
  const sag = st ? 30 : 18;
  const sl = (x1 - x0) / 4;
  const R = st ? 9 : 6.5;
  const glowR = R * 3 + 18;
  const ids = BULBS.map(() => uid());
  let out = BULBS.map((c, i) => `<radialGradient id="${ids[i]}">${blurStops(R * 3, 7, glowR, c, 0.5)}</radialGradient>`).join('');
  out += `<path d="M${x0} ${y}${`q${sl / 2} ${sag * 2} ${sl} 0`.repeat(4)}" fill="none" stroke="#4c5a49" stroke-width="4"/>`;
  for (let i = 0; i < 24; i++) {
    const t = ((i % 6) + 0.5) / 6;
    const x = x0 + sl * (Math.floor(i / 6) + t);
    const by = y + sag * 4 * t * (1 - t) + (st ? 9 : 6);
    const c = i % 4;
    out += `<circle cx="${n1(x)}" cy="${n1(by)}" r="${glowR}" fill="url(#${ids[c]})"/><ellipse cx="${n1(x)}" cy="${n1(by + 2)}" rx="${n1(R * 0.8)}" ry="${n1(R * 1.1)}" fill="${BULBS[c]}"/><circle cx="${n1(x - R * 0.2)}" cy="${n1(by - 1)}" r="${n1(R * 0.3)}" fill="#fff" opacity=".8"/>`;
  }
  return out;
}

/** Готова картка: тло з феєрверками й `body` шрифтом сайту. */
export function cardSvg(ratio: ShareRatio, assets: CardAssets, body: string): string {
  const { w, h } = SHARE_SIZE[ratio];
  const bg = assets.bg ? `<image href="${esc(assets.bg.uri)}" width="${w}" height="${h}" preserveAspectRatio="none"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${assets.fontStyle}<rect width="${w}" height="${h}" fill="${CARD.night}"/>${bg}<g font-family="${SHARE_FONT_FAMILY}">${body}</g></svg>`;
}
