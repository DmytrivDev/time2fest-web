/**
 * Подарунки після свята (рішення власника 2027-01-01): картка «N Нових років за одне свято» з прапорами - безплатно всім,
 * хто має штампи, і плакат А3 зі шляхом - у пасі. Чисті функції SVG, як картки `summaryImage.ts`; кольори - художні.
 */
import { LOGO_SHAPES, LOGO_SIZE } from '@/lib/gift/logoPaths';
import { SHARE_SIZE, type ShareRatio } from '@/lib/offers/shareImage';
import { esc, FONT, mapSvg, type PassportCardStamp, type SummaryMap, type SummaryText } from './summaryImage';

const GOLD = '#FCE286';
const MUTED = '#B4B4BC';

function logoSvg(x: number, y: number, w: number): string {
  const k = w / LOGO_SIZE.w;
  const shapes = LOGO_SHAPES.map((l) =>
    'd' in l
      ? `<path d="${l.d}" transform="translate(${l.tx} ${l.ty}) scale(${l.k})" fill="${l.fill}"/>`
      : `<circle cx="${l.c[0]}" cy="${l.c[1]}" r="${l.c[2]}" fill="${l.fill}"/>`,
  ).join('');
  return `<g transform="translate(${x} ${y}) scale(${k})">${shapes}</g>`;
}

/** Залп: промені й іскри по колу. */
function burst(cx: number, cy: number, r: number, color: string, opacity: number, rays = 18): string {
  let out = '';
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const long = i % 2 ? 1 : 0.74;
    const p = (d: number) => `${(cx + Math.cos(a) * r * d).toFixed(1)} ${(cy + Math.sin(a) * r * d).toFixed(1)}`;
    out += `<path d="M${p(0.3)}L${p(long * 0.86)}" stroke="${color}" stroke-width="${(r / 42).toFixed(1)}" stroke-linecap="round"/>`;
    const [x, y] = p(long).split(' ');
    out += `<circle cx="${x}" cy="${y}" r="${(r / 32).toFixed(1)}" fill="${color}"/>`;
  }
  return `<g opacity="${opacity}">${out}</g>`;
}

function flagAt(src: string | undefined, x: number, y: number, size: number): string {
  const c = size / 2;
  return (
    (src ? `<image href="${src}" x="${x}" y="${y}" width="${size}" height="${size}"/>` : `<circle cx="${x + c}" cy="${y + c}" r="${c}" fill="#4A4A52"/>`) +
    `<circle cx="${x + c}" cy="${y + c}" r="${c}" fill="none" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="2"/>`
  );
}

export interface GiftCardText {
  kicker: string;
  /** «Нових років за одне свято» - під великим числом. */
  line: string;
  sub: string;
  brand: string;
}

/** Картка-подарунок: велике число, прапори країн, фірмовий підпис. */
export function giftCardSvg(ratio: ShareRatio, text: GiftCardText, count: number, codes: readonly string[], flags: Record<string, string>): string {
  const { w, h } = SHARE_SIZE[ratio];
  const story = ratio === 'story';
  // Мало країн - великі прапори, багато - дрібніші: картка не порожня й не тісна.
  const n = codes.length;
  const [cols, rowsMax, size, gap] = story
    ? n <= 6
      ? [3, 2, 220, 50]
      : n <= 12
        ? [4, 3, 170, 40]
        : [6, 5, 112, 26]
    : n <= 5
      ? [5, 1, 150, 36]
      : [8, 2, 88, 24];
  const fits = codes.length <= cols * rowsMax;
  const shown = fits ? codes : codes.slice(0, cols * rowsMax - 1);
  const cells = shown.length + (fits ? 0 : 1);
  const top = story ? 1060 : 690;
  let grid = '';
  for (let i = 0; i < cells; i++) {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, cells - row * cols);
    const x = (w - (inRow * size + (inRow - 1) * gap)) / 2 + (i % cols) * (size + gap);
    const y = top + row * (size + gap);
    const code = shown[i];
    grid +=
      code !== undefined
        ? flagAt(flags[code], x, y, size)
        : `<circle cx="${x + size / 2}" cy="${y + size / 2}" r="${size / 2}" fill="#FFFFFF" fill-opacity="0.12"/><text x="${x + size / 2}" y="${y + size / 2 + size * 0.12}" text-anchor="middle" fill="#FFFFFF" font-size="${size * 0.34}" font-weight="800" ${FONT}>+${codes.length - shown.length}</text>`;
  }
  const mid = w / 2;
  const num = story ? 440 : 300;
  const numY = story ? 800 : 455;
  const lineSize = Math.min(story ? 62 : 54, Math.floor((w - 140) / (text.line.length * 0.56)));
  const logoW = story ? 420 : 300;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1B2240"/><stop offset="0.6" stop-color="#1A1630"/><stop offset="1" stop-color="#121214"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/>
${burst(w * 0.14, h * (story ? 0.27 : 0.33), story ? 190 : 150, '#F94A51', 0.55)}${burst(w * 0.87, h * (story ? 0.3 : 0.28), story ? 210 : 170, GOLD, 0.5, 22)}${burst(w * (story ? 0.2 : 0.14), h * (story ? 0.1 : 0.1), story ? 110 : 80, '#8CC7C2', 0.5, 14)}
<g ${FONT} text-anchor="middle">
<text x="${mid}" y="${numY}" fill="${GOLD}" font-size="${num}" font-weight="800">${count}</text>
<text x="${mid}" y="${story ? 340 : 130 + 75}" fill="#FFFFFF" font-size="${story ? 44 : 34}" font-weight="800" letter-spacing="6">${esc(text.kicker)}</text>
<text x="${mid}" y="${numY + (story ? 120 : 90)}" fill="#FFFFFF" font-size="${lineSize}" font-weight="800">${esc(text.line)}</text>
<text x="${mid}" y="${numY + (story ? 190 : 142)}" fill="${MUTED}" font-size="${story ? 38 : 30}" font-weight="600">${esc(text.sub)}</text>
<text x="${mid}" y="${h - (story ? 110 : 54)}" fill="${MUTED}" font-size="${story ? 36 : 28}" font-weight="700">${esc(text.brand)}</text>
</g>${logoSvg((w - logoW) / 2, story ? 130 : 44, logoW)}${grid}</svg>`;
}

/** Плакат А3: 842 × 1191 pt, малюємо вдвічі більшим. */
export const POSTER = { w: 1684, h: 2382, ptW: 841.89, ptH: 1190.55 } as const;

export interface PosterStamp extends PassportCardStamp {
  time: string;
}

/** Плакат: ім'я, мапа шляху, числа й усі міста; що більше міст, то дрібніше й більше стовпців - на аркуші є кожне. */
export function posterSvg(text: SummaryText, map: SummaryMap, stamps: readonly PosterStamp[], flags: Record<string, string>): string {
  const { w, h } = POSTER;
  const pad = 110;
  const inner = w - pad * 2;
  const m = mapSvg(map, pad, 500, inner);
  let y = 500 + m.h + 60;
  const tile = (inner - 60) / 4;
  let stats = '';
  text.stats.slice(0, 4).forEach((s, i) => {
    const x = pad + i * (tile + 20);
    stats += `<text x="${x}" y="${y + 84}" fill="${GOLD}" font-size="96" font-weight="800">${esc(s.value)}</text><text x="${x}" y="${y + 128}" fill="${MUTED}" font-size="30" font-weight="600">${esc(s.label)}</text>`;
  });
  y += 190;
  const room = h - 170 - y;
  let cols = 2;
  while (cols < 7 && Math.ceil(stamps.length / cols) * (cols < 4 ? 84 : 60) > room) cols += 1;
  const rows = Math.max(1, Math.ceil(stamps.length / cols));
  const rowH = Math.min(rows <= 4 ? 190 : rows <= 6 ? 150 : 96, room / rows);
  const cw = inner / cols;
  // Дуже багато міст: лише місто, зате читається на роздрукованому аркуші.
  const tight = rowH < 44;
  const fs = tight ? Math.min(rowH * 0.66, cw / 9.5) : Math.min(rowH * 0.36, cw / 11);
  const flag = rowH * (tight ? 0.8 : 0.62);
  let list = '';
  stamps.forEach((s, i) => {
    const x = pad + Math.floor(i / rows) * cw;
    const top = y + (i % rows) * rowH;
    const max = Math.floor((cw - flag - 26) / (fs * 0.58));
    const cut = (v: string, n: number) => (v.length > n ? `${v.slice(0, Math.max(1, n - 1))}…` : v);
    list += flagAt(flags[s.flagCode], x, top, flag);
    list += `<text x="${x + flag + 14}" y="${(top + (tight ? flag / 2 + fs * 0.35 : flag * 0.46)).toFixed(1)}" fill="#FFFFFF" font-size="${fs.toFixed(1)}" font-weight="800">${esc(cut(s.city, max))}</text>`;
    if (!tight)
      list += `<text x="${x + flag + 14}" y="${top + flag * 0.46 + fs * 0.98}" fill="${MUTED}" font-size="${(fs * 0.76).toFixed(1)}" font-weight="600">${esc(cut(s.city === s.country ? s.time : `${s.country} · ${s.time}`, Math.floor(max * 1.3)))}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1B2240"/><stop offset="0.45" stop-color="#171528"/><stop offset="1" stop-color="#121214"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/>${burst(w - 250, 250, 210, GOLD, 0.45, 22)}${burst(w - 520, 130, 110, '#F94A51', 0.45, 16)}
<rect x="44" y="44" width="${w - 88}" height="${h - 88}" rx="30" fill="none" stroke="${GOLD}" stroke-opacity="0.45" stroke-width="4"/>
${logoSvg(pad, 110, 380)}<g ${FONT}>
<text x="${pad}" y="350" fill="#FFFFFF" font-size="92" font-weight="800">${esc(text.kicker)}</text>
<text x="${pad}" y="425" fill="${GOLD}" font-size="52" font-weight="700">${esc(text.name)}</text>
<rect x="${pad - 3}" y="497" width="${inner + 6}" height="${m.h + 6}" rx="18" fill="none" stroke="#3A3A42" stroke-width="4"/>${m.svg}${stats}${list}
<text x="${w / 2}" y="${h - 92}" text-anchor="middle" fill="${MUTED}" font-size="32" font-weight="700">${esc(text.brand)}</text></g></svg>`;
}

/** PDF А3 з плаката (растр 225 dpi, текст - намальований шрифтом пристрою); pdf-lib - лише на клік. */
export async function posterPdf(svg: string, title: string): Promise<Uint8Array> {
  const [{ PDFDocument }, { svgToPngBlob }] = await Promise.all([import('pdf-lib'), import('@/lib/offers/shareImage')]);
  const jpg = await svgToPngBlob(svg, 2526, 3573, 'image/jpeg');
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const page = doc.addPage([POSTER.ptW, POSTER.ptH]);
  page.drawImage(await doc.embedJpg(await jpg.arrayBuffer()), { x: 0, y: 0, width: POSTER.ptW, height: POSTER.ptH });
  return doc.save();
}
