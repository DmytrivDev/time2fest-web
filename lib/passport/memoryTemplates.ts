/**
 * Gift card (story 1080x1920, square 1080x1080) and A3 poster (1680x1188 units, 420x297 mm), card: garlands over the cities; poster: two styles from the same data, `garland` and `paper` (numbered travel map).
 * Pure functions: data in, SVG string out. No files, no DOM. An SVG drawn through <img> cannot load anything from outside,
 * so the background, flags and font come as data URIs (`bg`, `flags`, `fontCss`).
 * The card layout follows the number of FLAGS, the big number is the number of STAMPS.
 */
export type CardFormat = 'story' | 'square';
export interface CardInput { format: CardFormat; bg: string; fontCss: string; logo: string; kicker: string; /** already in the right plural form */ line: string; count: number; /** unique countries, in travel order */ codes: readonly string[]; flags: Record<string, string>; brand?: string }
export interface PosterCity { city: string; country: string; flagCode: string; time: string }
export interface PosterMap { width: number; height: number; /** path data of all other land */ land: string; /** path data of visited places */ hit: string; /** city points in map px, travel order */ points: readonly (readonly [number, number])[]; /** map px per 360 degrees */ turn: number }
/** garland - bg/poster.webp, paper - bg/poster-paper.webp */
export type PosterStyle = 'garland' | 'paper';
export interface PosterInput { style?: PosterStyle; bg: string; fontCss: string; logo: string; /** "Мій Новий рік 2027" */ title: string; name: string; stats: readonly { value: number | string; label: string }[]; cities: readonly PosterCity[]; flags: Record<string, string>; map: PosterMap; brand?: string }

export const CARD_SIZE = { story: { w: 1080, h: 1920 }, square: { w: 1080, h: 1080 } } as const;
export const POSTER_SIZE = { w: 1680, h: 1188, mmW: 420, mmH: 297 } as const;
const GOLD = '#FCE286', CREAM = '#F6F1E7', WIRE = '#F4D48A', DARK = '#0B0F2E';
const f = (n: number) => n.toFixed(1);
const esc = (s: string | number) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Manrope 800 advance widths, 1/1000 em; any other sign counts as 700. */
const W: Record<string, number> = /*WIDTHS*/{"0":674,"1":454,"2":604,"3":591,"4":615,"5":589,"6":622,"7":544,"8":623,"9":622," ":200,"!":376,"\"":492,"&":674,"'":276,"(":462,")":462,"+":570,",":316,"-":420,".":320,"/":448,":":357,";":356,"?":563,"A":683,"B":637,"C":746,"D":710,"E":590,"F":530,"G":741,"H":734,"I":296,"J":513,"K":665,"L":541,"M":860,"N":729,"O":758,"P":650,"Q":758,"R":670,"S":671,"T":610,"U":726,"V":653,"W":989,"X":672,"Y":630,"Z":680,"a":583,"b":624,"c":583,"d":625,"e":608,"f":386,"g":624,"h":636,"i":296,"j":301,"k":552,"l":296,"m":916,"n":636,"o":627,"p":624,"q":625,"r":412,"s":547,"t":444,"u":636,"v":568,"w":814,"x":563,"y":570,"z":535,"·":280,"’":305,"À":683,"Á":683,"Â":683,"Ã":683,"Ä":683,"Å":683,"Ç":746,"È":590,"É":590,"Ê":590,"Ë":590,"Í":296,"Î":296,"Ï":296,"Ñ":729,"Ó":758,"Ô":758,"Ö":758,"Ø":758,"Ú":726,"Ü":726,"ß":646,"à":583,"á":583,"â":583,"ã":583,"ä":583,"å":583,"æ":934,"ç":583,"è":608,"é":608,"ê":608,"ë":608,"í":296,"î":296,"ï":296,"ñ":636,"ó":627,"ô":627,"ö":627,"ø":627,"ù":636,"ú":636,"û":636,"ü":636,"ÿ":570,"А":683,"Б":650,"В":637,"Г":550,"Ґ":560,"Д":757,"Е":590,"Є":725,"Ж":924,"З":667,"И":729,"І":296,"Ї":296,"Й":729,"К":665,"Л":730,"М":860,"Н":734,"О":758,"П":734,"Р":650,"С":746,"Т":610,"У":641,"Ф":748,"Х":672,"Ц":761,"Ч":686,"Ш":960,"Щ":981,"Ь":659,"Ю":956,"Я":670,"а":583,"б":604,"в":567,"г":485,"ґ":485,"д":645,"е":608,"є":584,"ж":788,"з":525,"и":621,"і":296,"ї":296,"й":621,"к":552,"л":615,"м":735,"н":633,"о":627,"п":621,"р":624,"с":583,"т":540,"у":570,"ф":764,"х":563,"ц":664,"ч":586,"ш":801,"щ":785,"ь":580,"ю":871,"я":594}/*END*/;
export function textWidth(s: string, size: number): number { let w = 0; for (const c of s) w += W[c] ?? 700; return ((w / 1000) - 0.02 * s.length) * size; }
const fit = (s: string, max: number, room: number) => Math.min(max, (max * room) / Math.max(1, textWidth(s, max)));
interface TextOpt { a?: 'start' | 'middle' | 'end'; c?: string; w?: number; ls?: number; o?: number }
const txt = (x: number, y: number, size: number, s: string | number, o: TextOpt = {}) => `<text x="${f(x)}" y="${f(y)}" font-size="${f(size)}" font-weight="${o.w ?? 800}" fill="${o.c ?? CREAM}" text-anchor="${o.a ?? 'middle'}" letter-spacing="${f(o.ls ?? -size * 0.02)}"${o.o ? ` opacity="${o.o}"` : ''}>${esc(s)}</text>`;
const root = (w: number, h: number, bg: string, fontCss: string, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Manrope, 'Segoe UI', Arial, sans-serif"><defs><style>${fontCss}</style><linearGradient id="num" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF6CF"/><stop offset=".45" stop-color="${GOLD}"/><stop offset="1" stop-color="#F2B24A"/></linearGradient><radialGradient id="bulb"><stop offset="0" stop-color="#FFE3A0" stop-opacity=".75"/><stop offset="1" stop-color="#FFB45E" stop-opacity="0"/></radialGradient><radialGradient id="shd"><stop offset=".72" stop-color="#03051A" stop-opacity=".6"/><stop offset="1" stop-color="#03051A" stop-opacity="0"/></radialGradient></defs><image href="${bg}" width="${w}" height="${h}" preserveAspectRatio="none"/>${body}</svg>`;
const flagAt = (src: string | undefined, x: number, y: number, d: number, light = false) => `${light ? '' : `<circle cx="${f(x)}" cy="${f(y + d * 0.05)}" r="${f(d * 0.62)}" fill="url(#shd)"/>`}<circle cx="${f(x)}" cy="${f(y)}" r="${f(d / 2)}" fill="${light ? '#fff' : '#F4F4F6'}"${light ? ' stroke="#C9AE7C" stroke-width="1"' : ''}/>${src ? `<image href="${src}" x="${f(x - d * 0.46)}" y="${f(y - d * 0.46)}" width="${f(d * 0.92)}" height="${f(d * 0.92)}"/>` : `<circle cx="${f(x)}" cy="${f(y)}" r="${f(d * 0.46)}" fill="#4A4A62"/>`}`;
const pill = (x: number, y: number, size: number, s: string) => { const w = textWidth(s, size) + size * 1.5; return `<rect x="${f(x - w / 2)}" y="${f(y - size * 1.1)}" width="${f(w)}" height="${f(size * 1.62)}" rx="${f(size * 0.81)}" fill="${DARK}" fill-opacity=".86"/>${txt(x, y, size, s, { c: GOLD })}`; };

/* ---------------- card ---------------- */
interface CardSpec { logoY: number; logoW: number; kickY: number; kick: number; top: number; bottom: number; line: number; /** number size for 1 row / 2 rows / 3 rows and more */ num: readonly [number, number, number]; flagMax: readonly number[]; gap: number; maxRows: number; brandY: number; brand: number }
const SPEC: Record<CardFormat, CardSpec> = {
  story: { logoY: 118, logoW: 370, kickY: 318, kick: 48, top: 350, bottom: 1462, line: 76, num: [640, 560, 480], flagMax: [380, 370, 300, 226, 184, 200], gap: 1.36, maxRows: 7, brandY: 1852, brand: 52 },
  square: { logoY: 28, logoW: 270, kickY: 142, kick: 30, top: 160, bottom: 806, line: 54, num: [360, 320, 262], flagMax: [220, 220, 205, 190, 176, 150], gap: 1.34, maxRows: 6, brandY: 1046, brand: 36 },
};
/** Flags per garland: up to 5 - one garland (the square keeps one up to 7); then the count of rows that gives the largest flags. Rows differ by one at most, so no flag hangs alone. */
export function garlandRows(n: number, width: number, height: number, gap: number, maxRows: number): { rows: number[]; d: number } {
  let best = { rows: [n], d: 0 };
  for (let r = 1; r <= (n <= 5 ? 1 : n <= 10 ? 2 : Math.max(maxRows, Math.ceil(n / 14))); r++) {
    const per = Math.ceil(n / r), d = Math.min(width / (per * 1.16), height / (r * gap));
    if (d > best.d * 1.02) best = { rows: Array.from({ length: r }, (_, i) => Math.floor(n / r) + (i < n % r ? 1 : 0)), d };
  }
  return best;
}
export function giftCardSvg(i: CardInput): string {
  const { w, h } = CARD_SIZE[i.format], s = SPEC[i.format], n = i.codes.length, mid = w / 2, digits = String(i.count).length;
  const wide = n > 60;
  const guess = n <= (i.format === 'square' ? 7 : 5) ? 1 : n <= 10 ? 2 : 3;
  let num: number = s.num[guess - 1]!; if (digits > 2) num = Math.min(num, (w * 0.66) / (digits * 0.62));
  const capH = num * 0.72, lineH = s.line * 0.74, fixed = capH + lineH;
  const room = s.bottom - s.top - fixed, minGap = i.format === 'story' ? 62 : 36;
  const g = garlandRows(n, w - (i.format === 'story' ? 76 : 90), room - minGap * 2.3, wide ? 1.12 : s.gap, s.maxRows);
  const d = Math.min(g.d, s.flagMax[Math.min(n, 6) - 1] ?? 300), pitch = d * (wide ? 1.12 : s.gap), sag = wide ? 0 : Math.min(i.format === 'story' ? 46 : 26, d * 0.3), blockH = pitch * (g.rows.length - 1) + d * 1.16 + sag;
  // what is left is shared: above the number, between the number and the line, above the flags, below them
  const free = Math.max(0, s.bottom - s.top - fixed - blockH), u = free / 4.2;
  const yNum = s.top + u * 1.0 + capH, yLine = yNum + Math.max(u * 1.25, s.line * 0.55) + lineH, y0 = yLine + Math.max(u * 1.0, s.line * 0.5);
  let out = `<image href="${i.logo}" x="${f(mid - s.logoW / 2)}" y="${s.logoY}" width="${s.logoW}" height="${f(s.logoW * 0.3)}"/>` + txt(mid, s.kickY, fit(i.kicker, s.kick, 620), i.kicker, { ls: s.kick * 0.13 });
  for (const [k, o] of [[0.3, 0.018], [0.25, 0.02], [0.2, 0.024], [0.15, 0.028], [0.11, 0.034], [0.07, 0.042], [0.035, 0.06]] as const) out += `<text x="${mid}" y="${f(yNum)}" font-size="${f(num)}" font-weight="800" text-anchor="middle" letter-spacing="${f(-num * 0.05)}" fill="none" stroke="${GOLD}" stroke-width="${f(num * k)}" stroke-linejoin="round" opacity="${o}">${i.count}</text>`;
  out += `<text x="${mid}" y="${f(yNum)}" font-size="${f(num)}" font-weight="800" text-anchor="middle" letter-spacing="${f(-num * 0.05)}" fill="url(#num)">${i.count}</text>` + txt(mid, yLine, fit(i.line, s.line, w - 120), i.line);
  let k = 0;
  g.rows.forEach((m, r) => {
    const y = y0 + r * pitch, step = Math.min((w - 70) / m, d * (wide ? 1.12 : guess === 1 ? 1.34 : 1.5)), at = (x: number) => y + sag * (1 - ((x - mid) / (mid + 20)) ** 2);
    if (!wide) {
      out += `<path d="M-20 ${f(y)}Q${mid} ${f(y + sag * 2)} ${w + 20} ${f(y)}" stroke="${WIRE}" stroke-opacity=".8" stroke-width="2.6" fill="none"/>`;
      const nb = 30; for (let b = 0; b <= nb; b++) { const x = (b / nb) * w, c = ['#FFE9A8', '#FFD27A', '#FF8E7A'][b % 3]; out += `<circle cx="${f(x)}" cy="${f(at(x) + 5)}" r="15" fill="url(#bulb)"/><circle cx="${f(x)}" cy="${f(at(x) + 5)}" r="4.2" fill="${c}"/>`; }
    }
    for (let j = 0; j < m; j++) { const x = mid + (j - (m - 1) / 2) * step, yy = at(x); if (!wide) out += `<path d="M${f(x)} ${f(yy)}v${f(d * 0.16)}" stroke="${WIRE}" stroke-width="2.6"/>`; out += flagAt(i.flags[i.codes[k]!], x, yy + d * (wide ? 0.5 : 0.62), d); k++; }
  });
  return root(w, h, i.bg, i.fontCss, out + pill(mid, s.brandY, s.brand, i.brand ?? 'time2fest.com'));
}

/* ---------------- poster ---------------- */
/** Path city to city, the short way round; over the date line it leaves one edge and comes back from the other. */
export function routePath(p: readonly (readonly [number, number])[], turn: number): string {
  let d = ''; for (let i = 1; i < p.length; i++) { const [x1, y1] = p[i - 1]!; let x2 = p[i]![0]; const y2 = p[i]![1]; if (x2 - x1 > turn / 2) x2 -= turn; if (x1 - x2 > turn / 2) x2 += turn; const c = Math.hypot(x2 - x1, y2 - y1) * 0.16, seg = (s: number) => `M${f(x1 + s)} ${f(y1)}Q${f((x1 + x2) / 2 + s)} ${f((y1 + y2) / 2 - c)} ${f(x2 + s)} ${f(y2)}`; d += seg(0); if (x2 < 0) d += seg(turn); if (x2 > turn) d += seg(-turn); } return d;
}
/** Columns of the city list: the largest letters with which the real names fit. All rows share one size; only a name longer than the rest may shrink, to 82% at most. */
export function cityGrid(need: readonly number[], w: number, h: number, dense: boolean, o: { gap: number; capH: number; cap: number } = { gap: 0.5, capH: 120, cap: 46 }): { cols: number; rows: number; rowH: number; size: number; fd: number } {
  const n = need.length, widest = Math.min(Math.max(...need), 11.5); let b = { cols: 1, rows: n, rowH: 0, size: 0, fd: 0 };
  for (let cols = 1; cols <= 16; cols++) {
    const rows = Math.ceil(n / cols); if (cols > n || (n <= 3 && rows > 1) || (n > 4 && rows === 1) || (rows > 1 && cols === 2 && n % 2 === 1)) continue;
    const rowH = Math.min(h / rows, o.capH), size = Math.min(rowH * (dense ? 0.56 : 0.38), w / cols / (FLAG(dense) + o.gap + widest * 0.82 + 1.1), o.cap);
    if (size > b.size * 1.01) b = { cols, rows, rowH, size, fd: Math.min(rowH * 0.84, size * FLAG(dense)) };
  }
  return b;
}
/** Cities per column. With one city left over, the last column gives one more away, so that no city stands alone in the last row. */
export function columnHeights(n: number, cols: number): number[] {
  const base = Math.floor(n / cols), over = n % cols, out = Array.from({ length: cols }, (_, c) => base + (c < over ? 1 : 0)); if (over === 1 && cols > 2 && base > 1) { out[1]!++; out[cols - 1]!--; } return out;
}
/** Flag diameter in letter sizes. */
const FLAG = (dense: boolean) => (dense ? 1.45 : 2.1);
interface ListLook { main: string; sub: string; gap: number; capH: number; cap: number; numbers: boolean }
function cityList(i: PosterInput, a: { x: number; y: number; w: number; h: number }, o: ListLook): string {
  const n = i.cities.length, dense = n > 60, L = a.x, lw = a.w; if (!n) return '';
  const rowsIn = i.cities.map((c, j) => ({ c, city: dense && o.numbers ? `${j + 1}. ${c.city}` : c.city, sub: `${c.time} · ${c.country}` }));
  const g = cityGrid(rowsIn.map((q) => Math.max(textWidth(q.city, 1), dense ? 0 : textWidth(q.sub, 0.72))), lw, a.h, dense, o), fd = g.fd, gapX = g.size * o.gap, room = lw / g.cols - fd - gapX - g.size;
  const item = rowsIn.map((q) => { const cs = fit(q.city, g.size, room), ss = fit(q.sub, g.size * 0.72, room); return { ...q, cs, ss, width: fd + gapX + Math.max(textWidth(q.city, cs), dense ? 0 : textWidth(q.sub, ss)) }; });
  const heights = columnHeights(n, g.cols), last = Math.max(...item.slice(-heights[g.cols - 1]!).map((q) => q.width)), colW = Math.min(lw / g.cols, Math.max(...item.map((q) => q.width)) + g.size * 2.6), x0 = Math.max(L, L + (lw - (colW * (g.cols - 1) + last)) / 2), y0 = a.y + (a.h - g.rowH * g.rows) / 2;
  let out = '', q = 0;
  for (let c = 0; c < g.cols; c++) for (let j = 0; j < heights[c]!; j++) {
    const it = item[q++]!, x = x0 + c * colW, y = y0 + (j + 0.5) * g.rowH, tx = x + fd + gapX;
    out += flagAt(i.flags[it.c.flagCode], x + fd / 2, y, fd, o.numbers) + (dense ? txt(tx, y + it.cs * 0.35, it.cs, it.city, { a: 'start', c: o.main }) : txt(tx, y - g.size * 0.06, it.cs, it.city, { a: 'start', c: o.main }) + txt(tx, y + g.size * 0.84, it.ss, it.sub, { a: 'start', c: o.sub, w: 600, ls: 0 }));
    if (o.numbers && !dense) out += badge(x + fd * 0.86, y + fd * 0.34, fd * 0.26, q, 'num');
  }
  return out;
}
/** Two lines of nearly equal width, or one if there is no space. */
function balance(s: string): [string, string] {
  let best: [string, string] = [s, ''], w = Infinity; for (let k = s.indexOf(' '); k > 0; k = s.indexOf(' ', k + 1)) { const m = Math.max(textWidth(s.slice(0, k), 1), textWidth(s.slice(k + 1), 1)); if (m < w) { w = m; best = [s.slice(0, k), s.slice(k + 1)]; } } return best;
}
const CORAL = '#F94A51', NAVY = '#1B2250';
const badge = (x: number, y: number, r: number, n: number, cls: string) => `<g class="${cls}"><circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${CORAL}" stroke="#fff" stroke-width="${f(r * 0.14)}"/>${txt(x, y + r * 0.37, n > 99 ? r * 0.86 : r * 1.06, n, { c: '#fff', ls: 0 })}</g>`;
/** Numbered pins: each stays as close to its city as it can, none touches another. Same input - same output. */
export function spreadPins(home: readonly (readonly [number, number])[], r: number, box: readonly [number, number, number, number]): [number, number][] {
  const q = home.map(([x, y], i): [number, number] => [x + Math.cos(i * 2.4) * 0.5, y + Math.sin(i * 2.4) * 0.5]), min = r * 2.3;
  for (let it = 0; it < 900; it++) {
    let hit = false; const pull = it < 500 ? 0.06 * (1 - it / 500) : 0;
    q.forEach((a, i) => { a[0] += (home[i]![0] - a[0]) * pull; a[1] += (home[i]![1] - a[1]) * pull; });
    for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) { const a = q[i]!, b = q[j]!; let dx = b[0] - a[0], dy = b[1] - a[1]; const d = Math.hypot(dx, dy) || 0.01; if (d >= min) continue; hit = true; const m = (min - d) / 2 + 0.02; dx /= d; dy /= d; a[0] -= dx * m; a[1] -= dy * m; b[0] += dx * m; b[1] += dy * m; }
    for (const a of q) { a[0] = Math.max(box[0], Math.min(box[2], a[0])); a[1] = Math.max(box[1], Math.min(box[3], a[1])); }
    if (!hit && !pull) break;
  }
  return q;
}
const postmark = (x: number, y: number) => `<g transform="translate(${f(x)} ${f(y)}) rotate(-12)" fill="none" stroke="${NAVY}" opacity=".75"><circle r="52" stroke-width="2.6"/><circle r="34" stroke-width="1.3"/><path id="pm" d="M-39 0a39 39 0 0 1 78 0" stroke="none"/><text font-size="10.5" font-weight="800" fill="${NAVY}" stroke="none" letter-spacing="1.6" text-anchor="middle"><textPath href="#pm" startOffset="50%">NEW YEAR</textPath></text><text y="8" font-size="23" font-weight="800" fill="${NAVY}" stroke="none" text-anchor="middle">2027</text>${[0, 1, 2, 3, 4].map((k) => `<path d="M56 ${-20 + k * 9}q8 -7 16 0t16 0t16 0t16 0" stroke-width="1.8"/>`).join('')}</g>`;

/** The poster. Both styles take the same data; only `style` and `bg` differ. */
export function posterSvg(i: PosterInput): string { return i.style === 'paper' ? paperPoster(i) : garlandPoster(i); }
function paperPoster(i: PosterInput): string {
  const { w, h } = POSTER_SIZE, n = i.cities.length, many = n > 30, L = 74, leftW = 292, mapW = many ? 1060 : 1236, k = mapW / i.map.width, mapH = (i.map.height - 48) * k, mx = many ? 440 : 382, my = 62, divide = my + mapH + (many ? 26 : 34);
  let out = `<rect x="62" y="62" width="290" height="88" rx="24" fill="#14183C"/><image href="${i.logo}" x="80" y="67" width="254" height="76"/>`;
  const [t1, t2] = balance(i.title), ts = Math.min(fit(t1, 58, leftW), fit(t2, 58, leftW)); let y = (many ? 198 : 212) + ts * 0.3; out += txt(L, y, ts, t1, { a: 'start', c: NAVY }) + (t2 ? txt(L, (y += ts * 1.08), ts, t2, { a: 'start', c: NAVY }) : '');
  // a long name takes two lines
  const one = fit(i.name, 46, leftW), two = balance(i.name), names = one < 34 && two[1] ? two : [i.name], ns = names.length > 1 ? Math.min(40, fit(names[0]!, 40, leftW), fit(names[1]!, 40, leftW)) : one; y += 16; names.forEach((s) => { out += txt(L, (y += ns * 1.14), ns, s, { a: 'start', c: CORAL }); });
  const step = many ? 86 : 106, ss = many ? 54 : 70; y = Math.max(y + ss * 1.15, divide - 62 - step); i.stats.slice(0, 4).forEach((s, j) => { const x = L + (j % 2) * 150, yy = y + Math.floor(j / 2) * step; out += txt(x, yy, fit(String(s.value), ss, 130), s.value, { a: 'start', c: CORAL }) + txt(x + 2, yy + 27, fit(s.label, 21, 138), s.label, { a: 'start', w: 700, c: NAVY, ls: 0 }); });
  for (let q = 0; q <= 12; q++) out += `<path d="M${f(mx + (mapW * q) / 12)} ${my}v${f(mapH)}" stroke="${NAVY}" stroke-opacity=".1"/>`; for (let q = 0; q <= 6; q++) out += `<path d="M${mx} ${f(my + (mapH * q) / 6)}h${mapW}" stroke="${NAVY}" stroke-opacity=".1"/>`;
  const r = routePath(i.map.points, i.map.turn);
  out += `<svg x="${mx}" y="${my}" width="${mapW}" height="${f(mapH)}" viewBox="0 12 ${i.map.width} ${i.map.height - 48}"><path d="${i.map.land}" fill="#D9BD8B" stroke="#F7EEDB" stroke-width=".8"/><path d="${i.map.hit}" fill="#27336F" stroke="#F7EEDB" stroke-width="1.2"/><path d="${r}" fill="none" stroke="${CORAL}" stroke-width="${n > 60 ? 1.6 : 3}" stroke-dasharray="9 7" stroke-linecap="round"/></svg>`;
  const P = i.map.points.map(([a, b]): [number, number] => [mx + a * k, my + (b - 12) * k]), R = n <= 5 ? 20 : n <= 12 ? 16.5 : n <= 30 ? 13.5 : n <= 60 ? 11 : 8, Q = spreadPins(P, R, [mx + R, my + R, mx + mapW - R + 4, my + mapH - R]);
  // the postmark takes the emptiest sea
  const sea = [[0.64, 0.87], [0.09, 0.84], [0.43, 0.86], [0.1, 0.42]].map(([a, b]): [number, number] => [mx + mapW * a!, my + mapH * b!]), far = (s: [number, number]) => Math.min(999, ...Q.map((q) => Math.hypot(q[0] - s[0] - 30, q[1] - s[1]))), spot = sea.find((s) => far(s) > 105 + R) ?? null; if (spot) out += postmark(spot[0], spot[1]);
  out += P.map((p, j) => `<path d="M${f(p[0])} ${f(p[1])}L${f(Q[j]![0])} ${f(Q[j]![1])}" stroke="${NAVY}" stroke-width="1.5"/><circle cx="${f(p[0])}" cy="${f(p[1])}" r="2.6" fill="${NAVY}"/>`).join('') + Q.map((q, j) => badge(q[0], q[1], R, j + 1, 'pin')).join('');
  out += `<path d="M70 ${f(divide)}h1540" stroke="${NAVY}" stroke-width="2" stroke-dasharray="2 8" stroke-linecap="round"/>` + cityList(i, { x: L, y: divide + 14, w: w - L * 2, h: 1104 - divide - 14 }, { main: NAVY, sub: '#6B5B45', gap: 0.78, capH: 168, cap: 60, numbers: true });
  return root(w, h, i.bg, i.fontCss, out + txt(w / 2, 1146, 25, i.brand ?? 'time2fest.com', { c: CORAL }));
}
function garlandPoster(i: PosterInput): string {
  const { w, h } = POSTER_SIZE, n = i.cities.length, many = n > 30, L = 76, leftW = 410;
  const area = { y: many ? 486 : n <= 4 ? 668 : n <= 10 ? 640 : 622, end: 838 }; // the list lives between the map and the towers
  const mapW = many ? 800 : n <= 4 ? 1105 : n <= 10 ? 1095 : 1075, k = mapW / i.map.width, mapH = i.map.height * k, mapX = many ? 690 : w - 36 - mapW, mapY = many ? 42 : Math.max(30, (area.y - mapH) / 2 + 2);
  const cut = i.title.lastIndexOf(' '), [t1, t2] = cut > 0 ? [i.title.slice(0, cut), i.title.slice(cut + 1)] : [i.title, ''];
  const ts = fit(t1, many ? 58 : 66, leftW), y1 = many ? 184 : 204;
  let out = `<image href="${i.logo}" x="${L - 6}" y="${many ? 44 : 50}" width="250" height="75"/>` + txt(L, y1, ts, t1, { a: 'start' }) + txt(L, y1 + ts * 1.06, ts, t2, { a: 'start' });
  const ns = fit(i.name, 50, many ? 560 : leftW), yName = y1 + ts * 1.06 + (many ? 58 : 66); out += txt(L, yName, ns, i.name, { a: 'start', c: GOLD });
  const st = i.stats.slice(0, 4);
  st.forEach((s, j) => { const x = many ? L + j * 146 : L + (j % 2) * 206, y = many ? yName + 82 : yName + 112 + Math.floor(j / 2) * 112; out += txt(x, y, many ? 58 : 74, s.value, { a: 'start', c: 'url(#num)' }) + txt(x + 2, y + (many ? 26 : 30), fit(s.label, many ? 20 : 23, many ? 132 : 190), s.label, { a: 'start', w: 600, ls: 0 }); });
  const r = routePath(i.map.points, i.map.turn), big = n <= 10 ? 1.35 : many ? 0.9 : 1;
  out += `<svg x="${f(mapX)}" y="${f(mapY)}" width="${f(mapW)}" height="${f(mapH)}" viewBox="0 0 ${i.map.width} ${i.map.height}"><path d="${i.map.land}" fill="#383E88" stroke="#141842" stroke-width=".8"/><path d="${i.map.hit}" fill="#E9B94E" stroke="#FFF0B8" stroke-width="1.2"/>${[9, 5.5].map((q) => `<path d="${r}" fill="none" stroke="#FFD98A" stroke-width="${q * big}" opacity=".16"/>`).join('')}<path d="${r}" fill="none" stroke="#FFEDB5" stroke-width="${2.6 * big}" stroke-linecap="round"/>${i.map.points.map(([x, y]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(13 * big)}" fill="url(#bulb)"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(5.4 * big)}" fill="#fff" stroke="#F2B24A" stroke-width="2.4"/>`).join('')}</svg>`;
  out += cityList(i, { x: L, y: area.y, w: w - L * 2, h: area.end - area.y }, { main: '#fff', sub: '#CDD0EE', gap: 0.5, capH: 120, cap: 46, numbers: false });
  return root(w, h, i.bg, i.fontCss, out + pill(w / 2, 1164, 28, i.brand ?? 'time2fest.com'));
}
