/**
 * Картинка «Поділитись маршрутом» зі сторінки «Мій графік» (рішення власника 2026-12-18): те саме вікно O-SHARE і ті
 * самі формати, що «Поділитися шляхом» у паспорті (`lib/passport/summaryImage.ts`), — мапа з маршрутом і ланцюжок
 * круглих прапорів за північчю: слот (пояс) — до 4 прапорів, що накладаються приблизно наполовину; між слотами —
 * рисочка; рядок, що переноситься, закінчується стрілкою «→» (читається зліва направо, рядок за рядком).
 * Крайній випадок — 38 поясів по 4 країни: розмір прапора й ширина мапи добираються, щоб усе влізло.
 */
import { pointToPercent } from '@/lib/map/model';
import type { PathPoint } from '@/lib/chat/authorPath';
import { SHARE_SIZE, type ShareRatio } from '@/lib/offers/shareImage';
import type { SummaryMap } from '@/lib/passport/summaryImage';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONT = "font-family=\"Manrope, 'Segoe UI', Arial, sans-serif\"";
const ZONE_FILL = { past: '#2a2a2f', live: '#7a3236', next: '#4f3a2c', future: '#4f3a2c' } as const;
const GOLD = '#FCE286';
const PLAN = '#E6E6EC';
const BG = '#121214';

export interface RouteImageText {
  kicker: string;
  name: string;
  /** Круглий прапор біля ніку (код), без ніку — немає. */
  nameFlag: string | null;
  /** «10 північ · 23 країни». */
  stats: string;
  brand: string;
}

/** Слот ланцюжка — пояс графіка: прапори країн у порядку додавання. */
export interface RouteSlot {
  zoneId: string;
  flagCodes: readonly string[];
}

/** Мапа маршруту: пояси, зустрінуті країни золотом, заплановані точки — світлі кільця, лінія через вузли поясів. */
export function routeMapSvg(map: SummaryMap, x: number, y: number, w: number): { svg: string; h: number } {
  const { meta } = map.geometry;
  const h = Math.round((w * meta.height) / meta.width);
  const vis = new Set(map.visited.map((v) => `${v.zoneId}:${v.iso}`));
  let paths = '';
  for (const z of map.geometry.zones) {
    const st = map.zoneStates[z.zoneId] ?? 'future';
    paths += `<path d="${z.countries.map((c) => c.d).join('')}" fill="${ZONE_FILL[st]}" stroke="${BG}" stroke-width="0.8"/>`;
    for (const c of z.countries) if (vis.has(`${z.zoneId}:${c.iso}`)) paths += `<path d="${c.d}" fill="#E9C766" stroke="${GOLD}" stroke-width="1.4"/>`;
  }
  const px = (p: PathPoint) => {
    const pos = pointToPercent(p, meta);
    return { x: (pos.left / 100) * meta.width, y: (pos.top / 100) * meta.height };
  };
  const pts = map.points;
  const hubs = pts.filter((p) => !p.hubOf);
  let lines = '';
  for (let i = 1; i < hubs.length; i++) {
    const a = px(hubs[i - 1]!);
    const b = px(hubs[i]!);
    const c = hubs[i]!.planned ? PLAN : GOLD;
    const seg = (x1: number, x2: number, y1: number, y2: number) =>
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="4" stroke-dasharray="10 8" stroke-linecap="round"/>`;
    // Через лінію зміни дат — коротшим шляхом за край мапи (два відрізки, вкладений SVG їх обрізає), а не через увесь світ.
    const dx = b.x - a.x;
    if (Math.abs(dx) > meta.width / 2) {
      const shift = dx > 0 ? -meta.width : meta.width;
      lines += seg(a.x, b.x + shift, a.y, b.y) + seg(a.x - shift, b.x, a.y, b.y);
    } else lines += seg(a.x, b.x, a.y, b.y);
  }
  for (const p of pts.filter((q) => q.hubOf)) {
    const hub = pts.find((q) => q.id === p.hubOf);
    if (!hub) continue;
    const a = px(hub);
    const b = px(p);
    lines += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${p.planned ? PLAN : GOLD}" stroke-width="3" stroke-dasharray="4 6"/>`;
  }
  const dots = pts.map((p) => {
    const c = px(p);
    const r = p.hubOf ? 7 : 12;
    return p.planned
      ? `<circle cx="${c.x}" cy="${c.y}" r="${r}" fill="${BG}" stroke="${PLAN}" stroke-width="5"/>`
      : `<circle cx="${c.x}" cy="${c.y}" r="${r}" fill="${GOLD}" stroke="${BG}" stroke-width="3"/>`;
  });
  return {
    svg: `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${meta.width} ${meta.height}"><rect width="100%" height="100%" fill="${BG}"/>${paths}${lines}${dots.join('')}</svg>`,
    h,
  };
}

interface ChainLayout {
  f: number;
  rows: { slot: number; x: number }[][];
  h: number;
}

const slotW = (n: number, f: number) => f * (1 + 0.5 * Math.max(0, n - 1));

/** Розклад ланцюжка для розміру прапора `f`: слоти в рядки зліва направо. */
export function chainLayout(slots: readonly RouteSlot[], w: number, f: number): ChainLayout {
  const gap = Math.round(f * 0.75);
  const arrow = Math.round(f * 0.75);
  const rows: { slot: number; x: number }[][] = [];
  let row: { slot: number; x: number }[] = [];
  let x = 0;
  slots.forEach((s, i) => {
    const sw = slotW(s.flagCodes.length, f);
    const lead = row.length ? gap : 0;
    // Місце під стрілку переносу в кінці рядка — якщо це не останній слот.
    const tail = i < slots.length - 1 ? arrow : 0;
    if (row.length && x + lead + sw + tail > w) {
      rows.push(row);
      row = [];
      x = 0;
    }
    x += row.length ? gap : 0;
    row.push({ slot: i, x });
    x += sw;
  });
  if (row.length) rows.push(row);
  const rowGap = Math.round(f * 0.45);
  return { f, rows, h: rows.length * f + Math.max(0, rows.length - 1) * rowGap };
}

/** Найбільший прапор (`min`…`max`), з яким ланцюжок влазить у `w × h`. */
export function fitChain(slots: readonly RouteSlot[], w: number, h: number, max: number, min = 14): ChainLayout {
  for (let f = max; f > min; f -= 2) {
    const l = chainLayout(slots, w, f);
    if (l.h <= h) return l;
  }
  return chainLayout(slots, w, min);
}

function chainSvg(slots: readonly RouteSlot[], l: ChainLayout, x0: number, y0: number, flags: Record<string, string>): string {
  const { f } = l;
  const rowGap = Math.round(f * 0.45);
  const sw = Math.max(2, Math.round(f * 0.07));
  let out = '';
  l.rows.forEach((row, ri) => {
    const y = y0 + ri * (f + rowGap);
    const cy = y + f / 2;
    row.forEach((cell, ci) => {
      const s = slots[cell.slot]!;
      const x = x0 + cell.x;
      // Рисочка до наступного слоту в тому самому рядку.
      const nextCell = row[ci + 1];
      const end = x + slotW(s.flagCodes.length, f);
      if (nextCell) {
        const g = x0 + nextCell.x - end;
        out += `<line x1="${end + g * 0.22}" y1="${cy}" x2="${end + g * 0.78}" y2="${cy}" stroke="${PLAN}" stroke-opacity="0.7" stroke-width="${sw}" stroke-linecap="round"/>`;
      } else if (cell.slot < slots.length - 1) {
        // Кінець рядка, а маршрут триває: стрілка «→» — далі з наступного рядка.
        const a = end + f * 0.15;
        const b = end + f * 0.62;
        const k = f * 0.16;
        out += `<path d="M${a} ${cy}H${b}M${b - k} ${cy - k}L${b} ${cy}L${b - k} ${cy + k}" fill="none" stroke="${GOLD}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      // Прапори слоту: кожен наступний накладається на попередній наполовину; першим зверху лежить перший доданий.
      const codes = s.flagCodes;
      for (let k = codes.length - 1; k >= 0; k--) {
        const fx = x + k * f * 0.5;
        const src = flags[codes[k]!];
        out += `<circle cx="${fx + f / 2}" cy="${cy}" r="${f / 2 + sw}" fill="${BG}"/>`;
        out += src
          ? `<image href="${src}" x="${fx}" y="${y}" width="${f}" height="${f}"/>`
          : `<circle cx="${fx + f / 2}" cy="${cy}" r="${f / 2}" fill="#4A4A52"/>`;
      }
    });
  });
  return out;
}

/** Картка маршруту (9:16 або 1:1). */
export function routeSvg(ratio: ShareRatio, text: RouteImageText, map: SummaryMap | null, slots: readonly RouteSlot[], flags: Record<string, string>): string {
  const { w, h } = SHARE_SIZE[ratio];
  const pad = 72;
  const story = ratio === 'story';
  const inner = w - pad * 2;
  let y = pad + 40;
  let body = `<text x="${pad}" y="${y}" fill="${GOLD}" font-size="34" font-weight="800" letter-spacing="5">${esc(text.kicker)}</text>`;
  y += story ? 84 : 76;
  const nameSize = story ? 64 : 56;
  let nx = pad;
  if (text.nameFlag) {
    const fs = Math.round(nameSize * 0.95);
    const src = flags[text.nameFlag];
    body += src
      ? `<image href="${src}" x="${pad}" y="${y - fs * 0.82}" width="${fs}" height="${fs}"/>`
      : `<circle cx="${pad + fs / 2}" cy="${y - fs * 0.32}" r="${fs / 2}" fill="#4A4A52"/>`;
    nx += fs + 20;
  }
  body += `<text x="${nx}" y="${y}" fill="#FFFFFF" font-size="${nameSize}" font-weight="800">${esc(text.name)}</text>`;
  y += story ? 60 : 52;
  body += `<text x="${pad}" y="${y}" fill="#B4B4BC" font-size="32" font-weight="600">${esc(text.stats)}</text>`;
  y += story ? 56 : 44;

  const brandTop = h - pad - 60;
  const avail = brandTop - y;
  const gapMC = story ? 56 : 40;
  const target = story ? 64 : 52;
  const maxF = story ? 88 : 72;
  // Мапа на всю ширину, якщо ланцюжок поміщається з прапором ≥ target; інакше мапа вужча (не менш як 45% ширини).
  let mw = inner;
  let chain = fitChain(slots, inner, Math.max(0, avail - (map ? Math.round((mw * 911) / 1781) + gapMC : 0)), maxF);
  if (map) {
    const ratioMap = map.geometry.meta.height / map.geometry.meta.width;
    let best = { mw, chain, score: -1 };
    for (let cand = inner; cand >= inner * 0.45; cand -= 24) {
      const mh = Math.round(cand * ratioMap);
      const c = fitChain(slots, inner, avail - mh - gapMC, maxF);
      if (c.h > avail - mh - gapMC) continue;
      const score = Math.min(c.f / target, 1) * 0.65 + (cand / inner) * 0.35;
      if (score > best.score + 1e-6) best = { mw: cand, chain: c, score };
      if (c.f >= target) break;
    }
    mw = best.mw;
    chain = best.chain;
    const m = routeMapSvg(map, pad + (inner - mw) / 2, y, mw);
    body += `<rect x="${pad + (inner - mw) / 2 - 2}" y="${y - 2}" width="${mw + 4}" height="${m.h + 4}" rx="18" fill="none" stroke="#3A3A42" stroke-width="3"/>${m.svg}`;
    y += m.h + gapMC;
  }
  body += chainSvg(slots, chain, pad, y, flags);
  y += chain.h;
  const dy = Math.max(0, Math.round((brandTop - y) / 2));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1B2240"/><stop offset="1" stop-color="${BG}"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/><g ${FONT}><g transform="translate(0 ${dy})">${body}</g>
<text x="${pad}" y="${h - pad}" fill="#B4B4BC" font-size="34" font-weight="700">${esc(text.brand)}</text></g></svg>`;
}
