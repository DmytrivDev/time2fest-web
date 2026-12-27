/**
 * Ширина рядка шрифтом картинок «Поділитися» (Manrope 700/800, `lib/share/manropeWidths.json` — з тих самих файлів, що
 * вбудовуються в SVG; оновлює `scripts/share/font-widths.py`) і вміщення рядка в ширину: спершу менший кегль, на
 * мінімумі — скорочення з «…». Знак, якого немає в шрифті (інша писемність, емодзі), рахуємо як 1 кегль — з запасом.
 */
import widths from './manropeWidths.json';

export type ShareWeight = 700 | 800;

const TABLE = widths as Record<string, Record<string, number>>;
const UNKNOWN = 1;
const ELLIPSIS = '…';

/** Графеми рядка (щоб не різати сурогатні пари й складні емодзі). */
function graphemes(s: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: 'grapheme' }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  return Seg ? [...new Seg(undefined, { granularity: 'grapheme' }).segment(s)].map((x) => x.segment) : [...s];
}

/** Чи є знак у шрифті картинок. */
export const hasGlyph = (c: string): boolean => TABLE['800']?.[c] !== undefined;

/** Ширина рядка в пікселях для кегля `size` (з трекінгом `spacing` px між знаками). */
export function textWidth(s: string, size: number, weight: ShareWeight = 800, spacing = 0): number {
  const t = TABLE[String(weight)] ?? {};
  let em = 0;
  let n = 0;
  for (const g of graphemes(s)) {
    em += g.length === 1 ? (t[g] ?? UNKNOWN) : UNKNOWN;
    n += 1;
  }
  return em * size + Math.max(0, n - 1) * spacing;
}

export interface FittedText {
  text: string;
  size: number;
  width: number;
}

/**
 * Рядок у ширину `maxW`: кегль від `max` донизу до `min`; якщо й на `min` задовгий — скорочуємо з «…» (завжди лишається
 * хоча б один знак і «…»). `extraEm` — місце поруч у кеглях (прапор перед ніком), `spacing` — трекінг у px.
 */
export function fitText(s: string, maxW: number, max: number, min: number, weight: ShareWeight = 800, extraEm = 0, spacing = 0): FittedText {
  const total = (str: string, size: number) => textWidth(str, size, weight, spacing) + extraEm * size;
  const em = textWidth(s, 1, weight) + extraEm;
  let size = Math.floor(Math.min(max, em > 0 ? (maxW - spacing * Math.max(0, graphemes(s).length - 1)) / em : max));
  if (size >= min && total(s, size) <= maxW) return { text: s, size, width: total(s, size) };
  size = min;
  const g = graphemes(s);
  for (let k = g.length - 1; k >= 1; k--) {
    const cut = g.slice(0, k).join('').trimEnd() + ELLIPSIS;
    if (total(cut, size) <= maxW) return { text: cut, size, width: total(cut, size) };
  }
  // Навіть один знак не влазить (дуже вузьке місце): лише «…» найменшим кеглем, що влазить.
  const one = g[0] ? g[0] + ELLIPSIS : ELLIPSIS;
  const fit = Math.max(1, Math.floor(Math.min(size, maxW / Math.max(total(one, 1), 0.01))));
  return { text: one, size: fit, width: total(one, fit) };
}
