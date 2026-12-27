/**
 * Картка «Поділитися штампом» (рішення власника 2026-12-27, варіант B): сторінка паспорта під феєрверками - поточна сцена
 * країни, печатка набору з піктограмою, мандрівник, місце, північ і машинний рядок. 9:16 - сцена вгорі, дані й печатка під
 * згином; 1:1 - розворот. Без ніка поля «Мандрівник» немає, решта стає рівно.
 */
import type { ShareRatio } from '@/lib/offers/shareImage';
import {
  CARD,
  cardSvg,
  centered,
  esc,
  flagArt,
  fontSafe,
  footer,
  label,
  n1,
  pill,
  placeName,
  sceneArt,
  uidMaker,
  type CardAssets,
  type CardScene,
} from '@/lib/share/cardArt';
import { fitText, textWidth } from '@/lib/share/textFit';
import type { InlineImage } from '@/lib/share/useInlineImages';

export interface StampCardText {
  /** «ШТАМП ОТРИМАНО». */
  kicker: string;
  /** «Новий рік у» - білим. */
  lead: string;
  /** «Франції» - жовтим: країна з одним поясом, інакше місто чи регіон. */
  place: string;
  travellerLabel: string;
  placeLabel: string;
  /** Місто. */
  city: string;
  midnightLabel: string;
  date: string;
}

/** Печатка набору: написи по колу й піктограма (вміст `<ключ>-stamp.svg`). */
export interface StampSeal {
  top: string;
  bottom: string;
  bottomSize: number;
  bottomSpacing: number;
  icon: InlineImage | undefined;
}

export interface StampCardData {
  text: StampCardText;
  scene: CardScene;
  /** Прапор країни. */
  flag: InlineImage | undefined;
  seal: StampSeal;
  /** Хто зустрів: лише коли є нік і людина його показує. */
  who: { nick: string; flag: InlineImage | undefined | null } | null;
  /** Машинний рядок: країна (три літери), місто латиницею, «NEW<YEAR<2027» мовою сайту. */
  mrz: { country: string; city: string; tail: string };
}

/** Колір піктограми у файлі набору (`scripts/prelaunch/kit-stamps.mjs`). */
const ICON_INK = /#FCE286/gi;

/** Вміст SVG-картинки (`data:…;base64,…`) без зовнішнього тегу - щоб перефарбувати чорнило. */
function svgInner(uri: string): string {
  const b64 = /^data:image\/svg\+xml;base64,(.*)$/.exec(uri)?.[1];
  if (!b64) return '';
  const xml = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  return /<svg[^>]*>([\s\S]*)<\/svg>/.exec(xml)?.[1] ?? '';
}

/** Печатка: та сама будова й «чорнило», що в `components/stamp/KitStamp.tsx`, кораловим. */
function sealArt(seal: StampSeal, cx: number, cy: number, d: number): string {
  const k = d / 130;
  const icon = seal.icon ? svgInner(seal.icon.uri).replace(ICON_INK, CARD.coral) : '';
  return `<defs><filter id="ink" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="1" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2"/></filter><path id="arcT" d="M18.5,65 a46.5,46.5 0 0,1 93,0"/><path id="arcB" d="M11,65 a54,54 0 0,0 108,0"/></defs>
<g transform="translate(${n1(cx)} ${n1(cy)}) rotate(-12) scale(${k.toFixed(4)}) translate(-65 -65)" data-stamp-seal=""><g filter="url(#ink)" fill="none" stroke="${CARD.coral}" stroke-linecap="round" stroke-linejoin="round"><circle cx="65" cy="65" r="59" stroke-width="3" stroke-dasharray="70 4 40 3 120 5 60 3"/><circle cx="65" cy="65" r="41" stroke-width="1.5" stroke-dasharray="50 3 80 4 70 2"/><g fill="${CARD.coral}" stroke="none" font-weight="700"><text font-size="10" letter-spacing="1"><textPath href="#arcT" startOffset="50%" text-anchor="middle">${esc(seal.top)}</textPath></text><text font-size="${seal.bottomSize}" letter-spacing="${seal.bottomSpacing}"><textPath href="#arcB" startOffset="50%" text-anchor="middle">${esc(seal.bottom)}</textPath></text><circle cx="14.5" cy="65" r="1.8"/><circle cx="115.5" cy="65" r="1.8"/></g>${icon}</g></g>`;
}

/** Захисна сітка паперу. */
function guilloche(x: number, y: number, w: number, h: number): string {
  let o = '';
  for (let i = 0; i < 26; i++) {
    let d = '';
    for (let t = 0; t <= w; t += 12) d += `${t ? 'L' : 'M'}${x + t} ${n1(y + h / 2 + Math.sin(t / 70 + i * 0.24) * h * 0.42 * Math.cos(i * 0.12 + t / 420))}`;
    o += `<path d="${d}"/>`;
  }
  return `<g fill="none" stroke="#B59A5B" stroke-width="1" opacity=".22">${o}</g>`;
}

function mrzLine(x: number, y: number, w: number, s: string, size: number, chars: number): string {
  const line = s.padEnd(chars, '<');
  // Довге місто: дрібніший кегль, щоб знаки не налізали один на одного.
  const z = Math.min(size, Math.floor(w / line.length / 0.6));
  return `<text x="${x}" y="${y}" font-size="${z}" font-family="Consolas,Menlo,monospace" font-weight="700" fill="#3A3A44" textLength="${w}" lengthAdjust="spacing">${esc(line)}</text>`;
}

interface Field {
  key: string;
  value: string;
  size: number;
  flag?: InlineImage | undefined | null;
}

function fieldArt(f: Field, x: number, y: number, maxW: number, labelSize: number, drop: number, min: number): string {
  const v = fitText(f.value, maxW, f.size, min, 800, f.flag === undefined ? 0 : 1.15);
  const base = y + f.size * drop;
  const tw = textWidth(v.text, v.size);
  return (
    label(x, y, f.key, labelSize, { weight: 700, fill: CARD.label, spacing: 2 }) +
    label(x, base, v.text, v.size, { fill: CARD.dark }) +
    (f.flag ? flagArt(f.flag, x + tw + 14, base - v.size * 0.8, v.size * 0.88) : '')
  );
}

/** Два рядки з якомога рівнішою шириною (назва не розривається посеред слова). */
export function balance(words: readonly string[], measure: (s: string) => number): [string, string] {
  let best: [string, string] = [words.join(' '), ''];
  let w = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const m = Math.max(measure(a), measure(b) + 1.05);
    if (m < w) {
      w = m;
      best = [a, b];
    }
  }
  return best;
}

const em = (s: string) => textWidth(s, 1);

/** Заголовок сторіс: «Новий рік у» і назва з прапором; дуже довга назва - у два рядки. */
function storyTitle(lead: string, place: string, flag: InlineImage | undefined): string {
  const one = fitText(place, 940, 120, 1, 800, 1.05).size;
  const words = place.split(' ');
  if (one >= 64 || words.length < 2) return centered(386, lead, 700, 58, 30) + placeName(540, 500, place, flag, 940, 120, 30, CARD.yellow, 'after');
  const [a, b] = balance(words, em);
  const size = Math.min(62, fitText(a, 940, 62, 1).size, fitText(b, 940, 62, 1, 800, 1.05).size);
  return centered(360, lead, 700, 50, 30) + centered(432, a, 960, size, size, CARD.yellow) + placeName(540, 504, b, flag, 960, size, size, CARD.yellow, 'after');
}

/** Заголовок квадрата - в один рядок ліворуч, довгий - у два; праворуч угорі феєрверк, текст його не зачіпає. */
function squareTitle(lead: string, place: string, flag: InlineImage | undefined): string {
  const max = 830;
  const run = (y: number, size: number, white: string, yellow: string, last: boolean) => {
    const ww = white ? textWidth(`${white} `, size) : 0;
    return (
      (white ? label(60, y, white, size) : '') +
      (yellow ? label(60 + ww, y, yellow, size, { fill: CARD.yellow }) : '') +
      (last ? flagArt(flag, 60 + ww + textWidth(yellow, size) + size * 0.29, y - size * 0.79, size * 0.84) : '')
    );
  };
  const one = Math.floor(max / (em(`${lead} ${place}`) + 1.13));
  if (one >= 46) return run(112, Math.min(62, one), lead, place, true);
  const leadWords = lead.split(' ');
  const words = [...leadWords, ...place.split(' ')];
  const [a] = balance(words, em);
  // Білий вступ лишається в першому рядку цілим.
  const cut = Math.max(leadWords.length, a.split(' ').length);
  const first = words.slice(leadWords.length, cut).join(' ');
  const rest = words.slice(cut).join(' ');
  const size = Math.min(46, Math.floor(max / Math.max(em(first ? `${lead} ${first}` : lead), em(rest) + 1.13)));
  return run(74, size, lead, first, false) + run(74 + size * 1.2, size, '', rest, true);
}

export function stampCardSvg(ratio: ShareRatio, d: StampCardData, assets: CardAssets): string {
  const st = ratio === 'story';
  const uid = uidMaker();
  const place = fontSafe(d.text.place);
  const city = fontSafe(d.text.city);
  const { text, who, mrz } = d;
  const clip = uid();
  const fold = uid();
  const foldStops = `<stop offset="0" stop-color="#6b5520" stop-opacity="0"/><stop offset=".5" stop-color="#6b5520" stop-opacity=".45"/><stop offset="1" stop-color="#6b5520" stop-opacity="0"/>`;
  const traveller: Field | null = who ? { key: text.travellerLabel, value: who.nick, size: st ? 60 : 40, flag: who.flag } : null;
  const head = `T2F<${mrz.country}<${mrz.city.toUpperCase().replace(/[^A-Z0-9]+/g, '<')}`;
  let g = '';
  if (st) {
    const [x, y, w, a, b] = [80, 560, 920, 500, 560];
    g += pill(540, 226, text.kicker) + storyTitle(text.lead, place, d.flag);
    g += `<rect x="${x - 14}" y="${y - 14}" width="${w + 28}" height="${a + b + 28}" rx="34" fill="#5B1A22" stroke="${CARD.yellow}" stroke-opacity=".55" stroke-width="2"/>`;
    g += `<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${w}" height="${a + b}" rx="22"/></clipPath><g clip-path="url(#${clip})"><rect x="${x}" y="${y}" width="${w}" height="${a + b}" fill="${CARD.cream}"/>${sceneArt(uid, d.scene, x + 22, y + 22, w - 44, a - 44, 12, 20)}${guilloche(x, y + a, w, b)}<linearGradient id="${fold}" x1="0" y1="0" x2="0" y2="1">${foldStops}</linearGradient><rect x="${x}" y="${y + a - 16}" width="${w}" height="32" fill="url(#${fold})"/></g>`;
    const fields: Field[] = [...(traveller ? [traveller] : []), { key: text.placeLabel, value: city, size: 60 }, { key: text.midnightLabel, value: text.date, size: 60 }];
    const top = y + a + (traveller ? 72 : 138);
    fields.forEach((f, i) => (g += fieldArt(f, x + 44, top + i * 132, 424, 27, 1.18, 28)));
    g += sealArt(d.seal, x + w - 236, y + a + 232, 404);
    g += mrzLine(x + 44, y + a + b - 46, w - 88, `${head}<<${mrz.tail}`, 33, 38);
    return cardSvg(ratio, assets, g + footer(ratio, assets));
  }
  const [x, y, w, h, m] = [60, 166, 960, 750, 480];
  g += squareTitle(text.lead, place, d.flag);
  g += `<rect x="${x - 12}" y="${y - 12}" width="${w + 24}" height="${h + 24}" rx="30" fill="#5B1A22" stroke="${CARD.yellow}" stroke-opacity=".55" stroke-width="2"/>`;
  g += `<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="20"/></clipPath><g clip-path="url(#${clip})"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${CARD.cream}"/>${guilloche(x + m, y, m, h - 90)}${sceneArt(uid, d.scene, x + 20, y + 20, m - 40, h - 270, 10, 20)}<linearGradient id="${fold}">${foldStops}</linearGradient><rect x="${x + m - 16}" y="${y}" width="32" height="${h}" fill="url(#${fold})"/></g>`;
  // Місце й північ - поруч; довге місто в половину сторінки не влазить читабельно - тоді кожне поле окремим рядком.
  const pair = Math.min(38, fitText(city, 205, 38, 1).size, fitText(text.date, 205, 38, 1).size);
  const fx = x + 30;
  const bottom = y + h;
  if (pair >= 29) {
    const py = bottom - (traveller ? 108 : 157);
    if (traveller) g += fieldArt(traveller, fx, bottom - 206, 400, 22, 1.18, 24);
    g += fieldArt({ key: text.placeLabel, value: city, size: pair }, fx, py, 205, 22, 1.18, pair) + fieldArt({ key: text.midnightLabel, value: text.date, size: pair }, x + 250, py, 205, 22, 1.18, pair);
  } else if (traveller) {
    [{ ...traveller, size: 32 }, { key: text.placeLabel, value: city, size: 32 }, { key: text.midnightLabel, value: text.date, size: 32 }].forEach(
      (f, i) => (g += fieldArt(f, fx, bottom - 216 + i * 74, 420, 18, 1.12, 22)),
    );
  } else {
    [{ key: text.placeLabel, value: city, size: 38 }, { key: text.midnightLabel, value: text.date, size: 38 }].forEach((f, i) => (g += fieldArt(f, fx, bottom - 206 + i * 98, 420, 22, 1.18, 24)));
  }
  g += sealArt(d.seal, x + m * 1.5, y + 310, 410);
  const chars = Math.max(22, head.length, mrz.tail.length);
  g += mrzLine(x + m + 36, bottom - 86, m - 72, head, 28, chars) + mrzLine(x + m + 36, bottom - 46, m - 72, mrz.tail, 28, chars);
  return cardSvg(ratio, assets, g + footer(ratio, assets));
}
