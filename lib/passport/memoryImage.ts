/**
 * Подарунки після свята (рішення власника 2027-01-01): картка з гірляндами прапорів (сторіс і квадрат) - безплатно всім, хто
 * має штампи; два плакати А3 зі шляхом і посвідчення «Перший сезон» - у пасі. Малюнок - `memoryTemplates.ts` (дизайн сесії
 * виробництва, затверджений власником); тут - дані паспорта для нього, файли, PNG і PDF. Усе рахує браузер, на клік.
 */
import { LOGO_SHAPES, LOGO_SIZE } from '@/lib/gift/logoPaths';
import { getData } from '@/lib/data/load';
import { loadRoundFlags } from '@/lib/flags/roundFlags';
import { formatClock } from '@/lib/i18n/time';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { projectLonLat, type ZoneMapGeometry } from '@/lib/map/model';
import { svgDataUrl } from '@/lib/offers/shareImage';
import type { PassportStamp } from './passport';
import { giftCardSvg, posterSvg, textWidth, type CardFormat, type PosterInput, type PosterMap, type PosterStyle } from './memoryTemplates';

export { giftCardSvg, posterSvg, CARD_SIZE, POSTER_SIZE, type CardFormat, type PosterStyle } from './memoryTemplates';

const DIR = '/gift/memory/';

async function dataUri(path: string, mime: string): Promise<string> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(path);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

/** Файл вантажимо раз; не вийшло - наступна спроба починає заново. */
const cache = new Map<string, Promise<string>>();
function asset(file: string, mime: string): Promise<string> {
  let p = cache.get(file);
  if (!p) {
    p = dataUri(DIR + file, mime);
    cache.set(file, p);
    p.catch(() => cache.delete(file));
  }
  return p;
}

const CYRILLIC = ';unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116';
const WEIGHTS = [600, 700, 800] as const;
/**
 * SVG у `<img>` не бачить шрифтів сторінки, тому Manrope вбудовано. Окремий файл на кожну товщину: змінний шрифт у картинці
 * WebKit малює найтоншим (перевірено 2027-01-01).
 */
async function fontCss(): Promise<string> {
  const faces = WEIGHTS.flatMap((w) =>
    (['cyrillic', 'latin'] as const).map(async (set) => `@font-face{font-family:Manrope;src:url(${await asset(`manrope-${set}-${w}.woff2`, 'font/woff2')});font-weight:${w}${set === 'cyrillic' ? CYRILLIC : ''}}`),
  );
  return (await Promise.all(faces)).join('');
}

const SHORT: Readonly<Record<string, string>> = {
  Kiev: 'Kyiv',
  'Gran Londres': 'Londres',
  'Grand Londres': 'Londres',
  'Grand Caire': 'Le Caire',
  'Ciudad de Madrid': 'Madrid',
  'Ville de Madrid': 'Madrid',
  'Región Metropolitana de Río de Janeiro': 'Río de Janeiro',
  'Zona Metropolitana del Valle de México': 'Ciudad de México',
  'Zone métropolitaine de la vallée de Mexico': 'Mexico',
};
const PREFIX =
  /^(?:Área metropolitana de |Región Metropolitana de |Région métropolitaine de |Grand Buenos|Partido de |Municipio de |Comuna de |Commune (?:of|de) |Canton of |Municipalité de |arrondissement de |préfecture de |canton de )/i;
/** Назва міста для картинки: звична й коротка («Région métropolitaine de Rio de Janeiro» → «Rio de Janeiro»). */
export function shortCity(name: string): string {
  const known = SHORT[name];
  if (known) return known;
  const cut = name.replace(PREFIX, (m) => (/buenos/i.test(m) ? 'Buenos' : ''));
  return cut.charAt(0).toLocaleUpperCase(SITE_LOCALE) + cut.slice(1);
}

/** Мапа плаката: відвідані країни окремо від решти, точки - у порядку штампів. */
export function posterMap(geometry: ZoneMapGeometry, rows: readonly PassportStamp[]): PosterMap {
  const { meta } = geometry;
  const visited = new Set(rows.map((r) => `${r.zoneId}:${r.countryIso}`));
  let land = '';
  let hit = '';
  for (const z of geometry.zones)
    for (const c of z.countries) {
      if (visited.has(`${z.zoneId}:${c.iso}`)) hit += c.d;
      else land += c.d;
    }
  const data = getData();
  const points = rows.map((r): [number, number] => {
    const city = data.citiesById.get(data.eventsById.get(r.eventId)?.cityId ?? '');
    const p = city?.mapPoint ?? { x: 0.5, y: 0.5 };
    const { x, y } = projectLonLat(p.x * 360 - 180, 90 - p.y * 180, meta);
    return [x, y];
  });
  return { width: meta.width, height: meta.height, land, hit, points, turn: meta.pxPerDeg * 360 };
}

export interface MemoryText {
  kicker: string;
  line: string;
  posterTitle: string;
  name: string;
  stats: PosterInput['stats'];
}

const codesOf = (rows: readonly PassportStamp[]) => [...new Set(rows.map((r) => r.flagCode))];

export async function buildCard(format: CardFormat, rows: readonly PassportStamp[], text: Pick<MemoryText, 'kicker' | 'line'>): Promise<string> {
  const codes = codesOf(rows);
  const [bg, font, logo, flags] = await Promise.all([asset(`${format}.webp`, 'image/webp'), fontCss(), asset('logo.svg', 'image/svg+xml'), loadRoundFlags(codes)]);
  return giftCardSvg({ format, bg, fontCss: font, logo, flags, codes, count: rows.length, kicker: text.kicker, line: text.line });
}

export async function buildPoster(style: PosterStyle, rows: readonly PassportStamp[], text: Pick<MemoryText, 'posterTitle' | 'name' | 'stats'>): Promise<string> {
  const [bg, font, logo, flags, geo] = await Promise.all([
    asset(style === 'paper' ? 'poster-paper.webp' : 'poster.webp', 'image/webp'),
    fontCss(),
    asset('logo.svg', 'image/svg+xml'),
    loadRoundFlags(codesOf(rows)),
    import('@/data/zonemap.json'),
  ]);
  return posterSvg({
    style,
    bg,
    fontCss: font,
    logo,
    flags,
    title: text.posterTitle,
    name: text.name,
    stats: text.stats,
    cities: rows.map((r) => ({ city: shortCity(r.city), country: r.country, flagCode: r.flagCode, time: formatClock(r.midnightMs) })),
    map: posterMap(geo.default as unknown as ZoneMapGeometry, rows),
  });
}

/* ---------- посвідчення «Перший сезон» ---------- */
export const MEMBER_SIZE = { w: 1600, h: 1008 } as const;
export interface MemberText {
  /** «Time2Fest · Новорічний пас» */
  kind: string;
  /** «Перший сезон» */
  title: string;
  /** «29 Нових років · 27 країн»; без штампів - порожньо */
  result: string;
  nameLabel: string;
  name: string;
  untilLabel: string;
  until: string;
}
const INK = '#2A2008';
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Золота картка члена першого сезону. */
export function memberSvg(t: MemberText, font: string): string {
  const { w, h } = MEMBER_SIZE;
  const pad = 104;
  const fit = (v: string, size: number, room: number) => Math.min(size, (size * room) / Math.max(1, textWidth(v, size)));
  const text = (x: number, y: number, size: number, v: string, weight = 800, o = 1, anchor = 'start') =>
    `<text x="${x}" y="${y}" font-size="${size.toFixed(1)}" font-weight="${weight}" fill="${INK}" fill-opacity="${o}" text-anchor="${anchor}">${esc(v)}</text>`;
  const k = 330 / LOGO_SIZE.w;
  const logo = LOGO_SHAPES.map((l) => ('d' in l ? `<path d="${l.d}" transform="translate(${l.tx} ${l.ty}) scale(${l.k})"/>` : `<circle cx="${l.c[0]}" cy="${l.c[1]}" r="${l.c[2]}"/>`)).join('');
  // Промені салюту за кутом картки: тихий малюнок, як на квитку паса.
  let rays = '';
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const far = i % 2 ? 560 : 440;
    rays += `<path d="M${(Math.cos(a) * 130).toFixed(0)} ${(Math.sin(a) * 130).toFixed(0)}L${(Math.cos(a) * far).toFixed(0)} ${(Math.sin(a) * far).toFixed(0)}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Manrope, 'Segoe UI', Arial, sans-serif"><defs><style>${font}</style>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFF3BF"/><stop offset=".38" stop-color="#F5CF6B"/><stop offset=".56" stop-color="#FFE89A"/><stop offset="1" stop-color="#DDA640"/></linearGradient><clipPath id="c"><rect width="${w}" height="${h}" rx="64"/></clipPath></defs>
<g clip-path="url(#c)"><rect width="${w}" height="${h}" fill="url(#g)"/><g transform="translate(1340 250)" stroke="#fff" stroke-opacity=".5" stroke-width="9" stroke-linecap="round" fill="none">${rays}</g><rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="60" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="8"/></g>
<g transform="translate(${pad} 92) scale(${k.toFixed(4)})" fill="${INK}">${logo}</g>${text(pad, 262, 38, t.kind, 700, 0.8)}
${text(pad, 510, fit(t.title, 150, w - pad * 2), t.title)}${t.result ? text(pad, 622, fit(t.result, 54, w - pad * 2), t.result, 700, 0.85) : ''}
${text(pad, 826, 38, t.nameLabel, 600, 0.78)}${text(pad, 900, fit(t.name, 68, 820), t.name)}
${text(w - pad, 826, 38, t.untilLabel, 600, 0.78, 'end')}${text(w - pad, 900, fit(t.until, 68, 520), t.until, 800, 1, 'end')}</svg>`;
}

export async function buildMember(text: MemberText): Promise<string> {
  return memberSvg(text, await fontCss());
}

/* ---------- PNG, PDF ---------- */
/** Плакат для файлів: 210 dpi на А3. Більше не можна: полотно понад 16,7 млн точок Safari на iPhone не малює. */
export const POSTER_PX = { w: 3508, h: 2481 } as const;
const A3 = { w: 1190.55, h: 841.89 } as const;

/**
 * SVG → PNG/JPEG. Safari вперше малює SVG раніше, ніж розкодує вкладені картинки й шрифт, тому малюємо ще раз за мить.
 */
export async function rasterize(svg: string, w: number, h: number, type: 'image/png' | 'image/jpeg' = 'image/png'): Promise<Blob> {
  const img = new Image();
  img.src = svgDataUrl(svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.drawImage(img, 0, 0, w, h);
  await new Promise((r) => setTimeout(r, 250));
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.92));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('blob');
  return blob;
}

/** PDF: один горизонтальний аркуш А3; pdf-lib - лише на клік. */
export async function posterPdf(svg: string, title: string): Promise<Blob> {
  const [{ PDFDocument }, jpg] = await Promise.all([import('pdf-lib'), rasterize(svg, POSTER_PX.w, POSTER_PX.h, 'image/jpeg')]);
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.addPage([A3.w, A3.h]).drawImage(await doc.embedJpg(await jpg.arrayBuffer()), { x: 0, y: 0, width: A3.w, height: A3.h });
  return new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}
