/**
 * Картка «Поділитися кімнатою», варіант A «Листівка» (пакет 6.8, вибір власника 2026-12-05): каркас листівки-ачівки —
 * чорне тло, салют-кола, чип, великий заголовок, сцени в білій рамці, рядок з адресою й логотип. 9:16 і 1:1.
 * - До свята (`cells` порожні): запрошення в кімнату 31 грудня, у рамці — сцена першої півночі з «31.12» і часом.
 * - Наживо: лише ті трансляції, що йдуть зараз (2–4 вікна кімнати) — сцена, прапор, місто, «НАЖИВО».
 * Усі картинки — `data:`-URI (`useInlineImages`); немає — синій прямокутник у кольорах сцен.
 */
import { SHARE_SIZE, type ShareRatio } from '@/lib/offers/shareImage';
import { SHARE_FONT_FAMILY } from '@/lib/share/shareFont';

export interface PostcardImage {
  uri: string;
  /** Ширина / висота. */
  aspect: number;
}

export interface PostcardCell {
  city: string;
  flag?: PostcardImage | undefined;
  scene?: PostcardImage | undefined;
}

export interface PostcardText {
  chip: string;
  /** Два рядки заголовка: білий і жовтий. */
  title: readonly [string, string];
  sub: string;
  /** «Новий рік 38 разів — наживо на» + жовта адреса. */
  footLead: string;
  host: string;
  /** Лише до свята: «31.12» і «перша північ — 12:00 за твоїм часом». */
  date?: string;
  firstLine?: string;
  /** Лише наживо: «НАЖИВО». */
  liveTag?: string;
}

const Y = '#FCE286';
const BG = '#121214';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function bursts(w: number, h: number, k: number): string {
  const pts = [
    [0.13, 0.035, '#E8837F', 2.2],
    [0.37, 0.065, '#FFFFFF', 1.8],
    [0.68, 0.07, '#E8837F', 1.5],
    [0.11, 0.95, '#FFFFFF', 1.7],
    [0.34, 0.97, '#E8837F', 2.5],
    [0.6, 0.945, '#FFFFFF', 1.4],
    [0.82, 0.975, '#E8837F', 2.1],
  ] as const;
  return `<g opacity="0.38">${pts
    .map(([x, y, c, s]) => `<use href="#bf" transform="translate(${x * w} ${y * h}) scale(${s * k})" style="color:${c}"/>`)
    .join('')}</g>`;
}

function chip(cx: number, y: number, label: string, live: boolean): string {
  const w = label.length * (live ? 21 : 19) + (live ? 120 : 60);
  return `<rect x="${cx - w / 2}" y="${y}" width="${w}" height="68" rx="34" fill="${live ? 'rgba(232,72,75,.16)' : 'rgba(252,226,134,.12)'}" stroke="${live ? 'rgba(232,72,75,.6)' : 'rgba(252,226,134,.45)'}" stroke-width="2"/>
${live ? `<circle cx="${cx - w / 2 + 42}" cy="${y + 34}" r="11" fill="#E8484B"/>` : ''}
<text x="${cx + (live ? 20 : 0)}" y="${y + 46}" text-anchor="middle" font-size="34" font-weight="800" fill="${live ? '#FF8A8C' : Y}">${esc(label)}</text>`;
}

interface TileOpts {
  r: number;
  fs: number;
  label: boolean;
  liveTag?: string | undefined;
}

let clipN = 0;
/** Плитка: сцена «як cover» + тінь знизу + прапор і місто + «НАЖИВО». */
function tile(x: number, y: number, w: number, h: number, c: PostcardCell, o: TileOpts): string {
  const id = `pc${clipN++}`;
  const sc = c.scene;
  let img = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#272445"/>`;
  if (sc) {
    const iw = w / h > sc.aspect ? w : h * sc.aspect;
    const ih = iw / sc.aspect;
    // Широкі сцени — праворуч (пам'ятка), як `position: right center` на сайті.
    const ix = sc.aspect > 2 ? x + w - iw : x + (w - iw) / 2;
    img = `<image href="${sc.uri}" x="${ix}" y="${y + (h - ih) / 2}" width="${iw}" height="${ih}"/>`;
  }
  const fs = o.fs;
  let out = `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r}"/></clipPath>
<g clip-path="url(#${id})">${img}${o.label ? `<rect x="${x}" y="${y + h - fs * 2.6}" width="${w}" height="${fs * 2.6}" fill="url(#shade)"/>` : ''}</g>
<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r}" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="3"/>`;
  if (o.label) {
    const tx = c.flag ? x + fs * 2.3 : x + fs * 0.7;
    if (c.flag) out += `<image href="${c.flag.uri}" x="${x + fs * 0.7}" y="${y + h - fs * 1.95}" width="${fs * 1.3}" height="${fs * 1.3}"/>`;
    out += `<text x="${tx}" y="${y + h - fs * 0.88}" font-size="${fs}" font-weight="800" fill="#fff">${esc(c.city)}</text>`;
  }
  if (o.liveTag) {
    const tw = Math.max(fs * 4.8, o.liveTag.length * fs * 0.62 + fs * 1.6);
    out += `<rect x="${x + w - tw - fs * 0.6}" y="${y + fs * 0.6}" width="${tw}" height="${fs * 1.4}" rx="${fs * 0.7}" fill="#E8484B"/>
<circle cx="${x + w - tw - fs * 0.15}" cy="${y + fs * 1.3}" r="${fs * 0.22}" fill="#fff"/>
<text x="${x + w - fs * 0.6 - tw / 2 + fs * 0.3}" y="${y + fs * 1.62}" text-anchor="middle" font-size="${fs * 0.66}" font-weight="800" fill="#fff" letter-spacing="2">${esc(o.liveTag)}</text>`;
  }
  return out;
}

/** 2 — одна над одною (вузька рамка — поруч), 3 — одна широка зверху й дві під нею, 4 — 2×2. */
function grid(x: number, y: number, w: number, h: number, cells: readonly PostcardCell[], gap: number, o: TileOpts): string {
  const out: string[] = [];
  const n = cells.length;
  if (n === 1) out.push(tile(x, y, w, h, cells[0]!, o));
  else if (n === 2) {
    const vertical = h > w * 0.6;
    for (let i = 0; i < 2; i++)
      out.push(
        vertical
          ? tile(x, y + i * ((h - gap) / 2 + gap), w, (h - gap) / 2, cells[i]!, o)
          : tile(x + i * ((w - gap) / 2 + gap), y, (w - gap) / 2, h, cells[i]!, o),
      );
  } else if (n === 3) {
    const h1 = (h - gap) * 0.55;
    out.push(tile(x, y, w, h1, cells[0]!, o));
    for (let i = 0; i < 2; i++) out.push(tile(x + i * ((w - gap) / 2 + gap), y + h1 + gap, (w - gap) / 2, h - h1 - gap, cells[i + 1]!, o));
  } else {
    for (let i = 0; i < 4; i++)
      out.push(
        tile(x + (i % 2) * ((w - gap) / 2 + gap), y + Math.floor(i / 2) * ((h - gap) / 2 + gap), (w - gap) / 2, (h - gap) / 2, cells[i]!, o),
      );
  }
  return out.join('');
}

/** Довгий рядок — менший кегль (ширина знака Manrope 800 ≈ 0.6 кегля). */
const fit = (s: string, max: number, width: number) => Math.min(max, Math.floor(width / (Math.max(s.length, 1) * 0.6)));

export function roomPostcardSvg(
  ratio: ShareRatio,
  live: readonly PostcardCell[],
  first: PostcardCell | null,
  text: PostcardText,
  logo: PostcardImage | null,
  /** `<style>` з вбудованим Manrope (`shareFontStyle`). */
  fontStyle = '',
): string {
  clipN = 0;
  const { w, h } = SHARE_SIZE[ratio];
  const st = ratio === 'story';
  const cx = w / 2;
  const isLive = live.length > 0;
  const t0 = st ? 250 : 70;
  const fsT = Math.min(fit(text.title[0], st ? 110 : 84, w - 120), fit(text.title[1], st ? 110 : 84, w - 120));
  let b = `<rect width="${w}" height="${h}" fill="${BG}"/>${bursts(w, h, st ? 1 : 0.7)}`;
  b += chip(cx, t0, text.chip, isLive);
  b += `<text x="${cx}" y="${t0 + 68 + fsT * 1.25}" text-anchor="middle" font-size="${fsT}" font-weight="800" fill="#ECECEF">${esc(text.title[0])}</text>
<text x="${cx}" y="${t0 + 68 + fsT * 2.35}" text-anchor="middle" font-size="${fsT}" font-weight="800" fill="${Y}">${esc(text.title[1])}</text>`;
  const subY = t0 + 68 + fsT * 2.35 + (st ? 90 : 62);
  const subFs = fit(text.sub, st ? 40 : 32, w - 120);
  b += `<text x="${cx}" y="${subY}" text-anchor="middle" font-size="${subFs}" font-weight="600" fill="#B4B4BC">${esc(text.sub)}</text>`;
  const cardY = subY + (st ? 70 : 36);
  const cardH = st ? 700 : 330;
  const cardX = st ? 70 : 150;
  const cardW = w - 2 * cardX;
  b += `<g transform="rotate(${isLive ? 0 : -2} ${cx} ${cardY + cardH / 2})"><rect x="${cardX - 20}" y="${cardY - 20}" width="${cardW + 40}" height="${cardH + 40}" rx="34" fill="#ECECEF"/>`;
  if (isLive) {
    b += grid(cardX, cardY, cardW, cardH, live.slice(0, 4), 14, { fs: st ? 32 : 24, r: 14, label: true, liveTag: text.liveTag });
  } else {
    b += tile(cardX, cardY, cardW, cardH, first ?? { city: '' }, { fs: 0, r: 16, label: false });
    // Тінь під текстом зліва, щоб «31.12» читалося на будь-якій сцені.
    b += `<rect x="${cardX}" y="${cardY}" width="${cardW * 0.75}" height="${cardH * 0.62}" fill="url(#shadeL)"/>`;
    if (text.date)
      b += `<text x="${cardX + 56}" y="${cardY + (st ? 150 : 110)}" font-size="${st ? 120 : 84}" font-weight="800" fill="${Y}">${esc(text.date)}</text>`;
    if (text.firstLine)
      b += `<text x="${cardX + 60}" y="${cardY + (st ? 210 : 156)}" font-size="${fit(text.firstLine, st ? 38 : 28, cardW - 120)}" font-weight="700" fill="#fff">${esc(text.firstLine)}</text>`;
  }
  b += `</g>`;
  const footY = cardY + cardH + (st ? 140 : 70);
  const foot = `${text.footLead} ${text.host}`;
  b += `<text x="${cx}" y="${footY}" text-anchor="middle" font-size="${fit(foot, st ? 50 : 38, w - 120)}" font-weight="700" fill="#ECECEF">${esc(text.footLead)} <tspan fill="${Y}">${esc(text.host)}</tspan></text>`;
  const ls = st ? 1 : 0.8;
  if (logo) b += `<image href="${logo.uri}" x="${st ? 90 : 60}" y="${st ? footY + 90 : h - 130}" width="${330 * ls}" height="${95 * ls}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${SHARE_FONT_FAMILY}">
${fontStyle}<defs><g id="bf"><circle r="15" fill="none" stroke="currentColor" stroke-width="13" stroke-dasharray="1.4 6.5"/><circle r="26" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="0.1 6.7"/><circle r="2.6" fill="currentColor"/></g>
<linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".72"/></linearGradient>
<linearGradient id="shadeL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs>
${b}</svg>`;
}
