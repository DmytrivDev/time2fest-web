/**
 * Картинка «Поділитися маршрутом» зі сторінки «Мій графік» (рішення власника 2026-12-18 і правки того ж дня). Мова —
 * листівок країни (`lib/prelaunch/countryShareImage.ts`): темне тло з приглушеним розмитим салютом по краях
 * (`public/share/route-bg-*.webp`, з наших сцен ШІ, `scripts/share/route-bg.py`), жовта плашка-ключ, нік з круглим
 * прапором, жовтий рядок чисел, мапа в білій рамці з легким нахилом, унизу «time2fest.com» і «Time2Fest · New Year 2027».
 * Вікно й формати — ті самі, що «Поділитися шляхом» паспорта (O-SHARE, 9:16 і 1:1).
 *
 * Мапа: світлі кільця всіх країн графіка й одна плавна тонка лінія маршруту через один вузол на пояс, по порядку
 * північ; через лінію зміни дат — за край мапи. Під мапою — ланцюжок круглих прапорів: слот = пояс, до 4 прапорів
 * внахлест наполовину (зверху — перша додана країна), між слотами рисочка; рядки однакової ширини, стрілка «→» переносу
 * завжди в одному стовпці праворуч. Один пояс — великий прапор з містом і часом опівночі.
 *
 * Розклад (`routeLayout`) — одне джерело і для малювання, і для тесту меж і перекриттів:
 * - прапор — функція від кількості рядків: найбільший, що влазить під мапою на всю ширину; нижче порогу вужчає мапа;
 * - текст міряється справжніми ширинами шрифту (`lib/share/textFit.ts`): задовгий — менший кегль, на мінімумі — «…»;
 * - запобіжник: якщо ланцюжок не влазить навіть на порозі з найменшою мапою, останній слот стає «+N» (решта поясів),
 *   а не вилазить за край; прапор без файлу — сіре коло.
 */
import { pointToPercent } from '@/lib/map/model';
import type { PathPoint } from '@/lib/chat/authorPath';
import { SHARE_SIZE, type ShareRatio } from '@/lib/offers/shareImage';
import { SHARE_FONT_FAMILY } from '@/lib/share/shareFont';
import { fitText, textWidth, type FittedText } from '@/lib/share/textFit';
import type { SummaryMap } from '@/lib/passport/summaryImage';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ZONE_FILL = { past: '#2a2a2f', live: '#7a3236', next: '#4f3a2c', future: '#4f3a2c' } as const;
const Y = '#FCE286';
const RING = '#ECECEF';
const BG = '#121214';

/** Фон картки (розмитий салют), за форматом; вбудовується в SVG як data-URI (`useInlineImages`). */
export const ROUTE_BG_SRC: Record<ShareRatio, string> = {
  story: '/share/route-bg-story.webp',
  square: '/share/route-bg-square.webp',
};

export interface RouteImageText {
  /** Ключ у плашці: «МІЙ НОВОРІЧНИЙ МАРШРУТ · 2027». */
  kicker: string;
  name: string;
  /** Круглий прапор біля ніку (код), без ніку — немає. */
  nameFlag: string | null;
  /** «7 північ · 8 країн» (однина й множина — словником). */
  stats: string;
  /** «time2fest.com». */
  host: string;
  /** Підпис унизу: «Time2Fest · New Year 2027». */
  footer: string;
  /** Один пояс: місто й час півночі під великим прапором. */
  single?: { city: string; time: string };
  /** Запобіжник «+N»: підпис для N поясів, що не влізли (за замовчуванням «+N»). */
  more?: (n: number) => string;
}

/** Слот ланцюжка — пояс графіка: прапори країн у порядку додавання. */
export interface RouteSlot {
  zoneId: string;
  flagCodes: readonly string[];
}

/** Плавна лінія (Catmull-Rom → криві Безьє) через точки. */
function smoothPath(pts: readonly { x: number; y: number }[]): string {
  if (pts.length < 2) return '';
  let d = `M${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 9, y: p1.y + (p2.y - p0.y) / 9 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 9, y: p2.y - (p3.y - p1.y) / 9 };
    d += `C${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

/** Мапа маршруту: пояси, зустрінуті країни золотом, кільця країн графіка, одна плавна лінія через вузли поясів. */
export function routeMapSvg(map: SummaryMap, x: number, y: number, w: number): { svg: string; h: number } {
  const { meta } = map.geometry;
  const W = meta.width;
  const h = Math.round((w * meta.height) / W);
  const k = W / w; // одиниць мапи на піксель картинки
  const vis = new Set(map.visited.map((v) => `${v.zoneId}:${v.iso}`));
  let paths = '';
  for (const z of map.geometry.zones) {
    const st = map.zoneStates[z.zoneId] ?? 'future';
    paths += `<path d="${z.countries.map((c) => c.d).join('')}" fill="${ZONE_FILL[st]}" stroke="${BG}" stroke-width="0.8"/>`;
    for (const c of z.countries) if (vis.has(`${z.zoneId}:${c.iso}`)) paths += `<path d="${c.d}" fill="#E9C766" stroke="${Y}" stroke-width="1.4"/>`;
  }
  const px = (p: PathPoint) => {
    const pos = pointToPercent(p, meta);
    return { x: (pos.left / 100) * W, y: (pos.top / 100) * meta.height };
  };
  // Вузли поясів по порядку північ; x «розгортаємо», щоб сусідні вузли були не далі пів світу (лінія зміни дат).
  const hubs = map.points.filter((p) => !p.hubOf).map(px);
  const unwrapped: { x: number; y: number }[] = [];
  for (const p of hubs) {
    const prev = unwrapped[unwrapped.length - 1];
    let nx = p.x;
    if (prev) while (nx - prev.x > W / 2) nx -= W;
    if (prev) while (prev.x - nx > W / 2) nx += W;
    unwrapped.push({ x: nx, y: p.y });
  }
  const d = smoothPath(unwrapped);
  // Та сама лінія ще й зі зсувом на ширину світу: частина, що вийшла за край, з'являється з другого боку.
  const line = d
    ? [-W, 0, W]
        .map((dx) => `<path d="${d}" transform="translate(${dx} 0)" fill="none" stroke="${Y}" stroke-width="${(2.6 * k).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>`)
        .join('')
    : '';
  // Мало точок — кільця більші, щоб маршрут з одного-двох поясів було видно.
  const r = (map.points.length <= 3 ? 12 : 6.5) * k;
  const rings = map.points
    .map((p) => {
      const c = px(p);
      return p.planned
        ? `<circle cx="${c.x}" cy="${c.y}" r="${r}" fill="${BG}" stroke="${RING}" stroke-width="${(2.6 * k).toFixed(1)}"/>`
        : `<circle cx="${c.x}" cy="${c.y}" r="${r}" fill="${Y}" stroke="${BG}" stroke-width="${(2 * k).toFixed(1)}"/>`;
    })
    .join('');
  return {
    svg: `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${W} ${meta.height}"><rect width="100%" height="100%" fill="${BG}"/>${paths}${line}${rings}</svg>`,
    h,
  };
}

/** Прямокутник розкладки (для малювання й для тесту меж і перекриттів). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ChainCell {
  /** Індекс слота; `-1` — клітинка «+N». */
  slot: number;
  x: number;
  w: number;
}
export interface ChainLayout {
  f: number;
  rows: ChainCell[][];
  h: number;
  /** Ширина блоку (без стовпця стрілки). */
  w: number;
  /** Чи переноситься ланцюжок (тоді праворуч — стовпець стрілки). */
  wraps: boolean;
  /** Скільки поясів сховано в «+N» (0 — показано всі). */
  more: number;
  moreLabel: string;
}

const slotW = (n: number, f: number) => f * (1 + 0.5 * Math.max(0, n - 1));
const gapOf = (f: number) => Math.round(f * 0.7);
const arrowCol = (f: number) => Math.round(f * 0.85);
const rowGapOf = (f: number) => Math.round(f * 0.42);
const moreSize = (f: number) => Math.max(12, Math.round(f * 0.42));
const moreW = (label: string, f: number) => Math.max(f, textWidth(label, moreSize(f), 800) + f * 0.6);

/** Розклад клітинок заданої ширини в рядки (див. `chainLayout`). */
function layoutCells(ids: readonly number[], widths: readonly number[], w: number, f: number): Omit<ChainLayout, 'more' | 'moreLabel'> {
  const gap = gapOf(f);
  const natural = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, widths.length - 1);
  if (natural <= w) {
    let x = 0;
    const row = widths.map((cw, i) => {
      const cell = { slot: ids[i]!, x, w: cw };
      x += cw + gap;
      return cell;
    });
    return { f, rows: widths.length ? [row] : [], h: widths.length ? f : 0, w: natural, wraps: false };
  }
  const inner = w - arrowCol(f);
  const rows: number[][] = [];
  let cur: number[] = [];
  let x = 0;
  widths.forEach((cw, i) => {
    if (cur.length && x + gap + cw > inner) {
      rows.push(cur);
      cur = [];
      x = 0;
    }
    x += (cur.length ? gap : 0) + cw;
    cur.push(i);
  });
  if (cur.length) rows.push(cur);
  const laid = rows.map((idx, ri) => {
    const sum = idx.reduce((a, i) => a + widths[i]!, 0);
    const last = ri === rows.length - 1;
    const g = !last && idx.length > 1 ? (inner - sum) / (idx.length - 1) : gap;
    let cx = 0;
    return idx.map((i) => {
      const cell = { slot: ids[i]!, x: cx, w: widths[i]! };
      cx += widths[i]! + g;
      return cell;
    });
  });
  // Клітинка ширша за весь рядок (буває лише в крихітній ширині): ширина блоку — по ній, перевірка меж це покаже.
  const widest = Math.max(inner, ...widths);
  return { f, rows: laid, h: rows.length * f + Math.max(0, rows.length - 1) * rowGapOf(f), w: widest, wraps: true };
}

/**
 * Розклад ланцюжка для прапора `f` у ширину `w`: рядки зліва направо; якщо не влазить в один рядок — праворуч стовпець
 * стрілки, а повні рядки розтягнуто на ту саму ширину (проміжки рівні в межах рядка); останній — з початку.
 * `keep` < числа слотів — показати перші `keep` і клітинку «+N» з рештою.
 */
export function chainLayout(slots: readonly RouteSlot[], w: number, f: number, keep = slots.length, more: (n: number) => string = (n) => `+${n}`): ChainLayout {
  const shown = Math.min(keep, slots.length);
  const hidden = slots.length - shown;
  const ids = slots.slice(0, shown).map((_, i) => i);
  const widths = slots.slice(0, shown).map((s) => slotW(s.flagCodes.length, f));
  const moreLabel = hidden > 0 ? more(hidden) : '';
  if (hidden > 0) {
    ids.push(-1);
    widths.push(moreW(moreLabel, f));
  }
  return { ...layoutCells(ids, widths, w, f), more: hidden, moreLabel };
}

const fitsW = (l: ChainLayout, w: number) => l.w + (l.wraps ? arrowCol(l.f) : 0) <= w + 0.5;

/**
 * Найбільший прапор, з яким ланцюжок влазить у `w × h`: розмір — функція від кількості рядків (більше поясів — більше
 * рядків — менший прапор), від `max` донизу до `min`. Повертає `null`, якщо не влазить навіть на `min`.
 */
export function fitChain(slots: readonly RouteSlot[], w: number, h: number, max: number, min = 8): ChainLayout | null {
  for (let f = max; f >= min; f -= 1) {
    const l = chainLayout(slots, w, f);
    if (l.h <= h && fitsW(l, w)) return l;
  }
  return null;
}

/** Запобіжник: найбільше перших поясів, що влазять разом із «+N» на прапорі `f`. */
function truncatedChain(slots: readonly RouteSlot[], w: number, h: number, f: number, more?: (n: number) => string): ChainLayout {
  for (let keep = slots.length - 1; keep >= 1; keep--) {
    const l = chainLayout(slots, w, f, keep, more);
    if (l.h <= h && fitsW(l, w)) return l;
  }
  return chainLayout(slots, w, f, 0, more);
}

/** Обрис повернутої на `deg` рамки (вісь-орієнтований). */
function rotatedBox(b: Box, deg: number): Box {
  const a = (Math.abs(deg) * Math.PI) / 180;
  const w = b.w * Math.cos(a) + b.h * Math.sin(a);
  const h = b.w * Math.sin(a) + b.h * Math.cos(a);
  return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
}

export const intersects = (a: Box, b: Box, pad = 0) =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

/** Рядок тексту в розкладці: що саме написано (можливо, скорочено), кегль і обрис. */
export type TextBox = Box & FittedText;

/** Повна розкладка картки: що й де стоїть (тест перевіряє межі й перекриття для будь-яких комбінацій). */
export interface RouteLayout {
  w: number;
  h: number;
  /** Найменший відступ від краю кадру для вмісту. */
  margin: number;
  /** Поріг прапора ланцюжка. */
  floor: number;
  chip: TextBox & { pill: Box };
  name: TextBox & { flag: Box | null };
  stats: TextBox;
  /** Рамка мапи до повороту і її обрис після повороту. */
  mapFrame: Box | null;
  mapBounds: Box | null;
  mapW: number;
  framePad: number;
  chain: ChainLayout | null;
  chainX: number;
  chainY: number;
  /** Обриси клітинок ланцюжка (слоти й «+N») і стрілок переносу. */
  flagBoxes: Box[];
  arrowBoxes: Box[];
  single: { flags: Box; f: number; city: TextBox; time: TextBox } | null;
  host: TextBox;
  footer: TextBox;
}

const MAP_TILT = -1.5;

/** Розкладка картки маршруту: розмір прапора, ширина мапи, кеглі й проміжки — під кількість поясів і довжину текстів. */
export function routeLayout(ratio: ShareRatio, text: RouteImageText, map: SummaryMap | null, slots: readonly RouteSlot[]): RouteLayout {
  const { w, h } = SHARE_SIZE[ratio];
  const story = ratio === 'story';
  const cx = w / 2;
  const side = story ? 80 : 72;
  const textMax = w - 2 * side;
  const centered = (t: FittedText, y: number, lead = 1.2): TextBox => ({ ...t, x: cx - t.width / 2, y, w: t.width, h: t.size * lead });

  // Шапка: плашка-ключ, нік з прапором, числа.
  const chipY = story ? 236 : 56;
  const chipH = story ? 68 : 56;
  const kick = fitText(text.kicker, textMax - 72, story ? 34 : 28, story ? 22 : 18, 800, 0, 2);
  const pillW = kick.width + 72;
  const chip = { ...kick, x: cx - kick.width / 2, y: chipY + chipH / 2 - kick.size * 0.6, w: kick.width, h: kick.size * 1.2, pill: { x: cx - pillW / 2, y: chipY, w: pillW, h: chipH } };
  const flagEm = text.nameFlag ? 1.25 : 0;
  const nm = fitText(text.name, textMax, story ? 104 : 76, story ? 56 : 40, 800, flagEm);
  const nameTop = chipY + chipH + (story ? 48 : 26);
  const nameBox = centered(nm, nameTop, 1.15);
  const name = { ...nameBox, flag: text.nameFlag ? { x: nameBox.x, y: nameTop + nm.size * 0.12, w: nm.size, h: nm.size } : null };
  const statsTop = nameTop + nm.size * 1.15 + (story ? 26 : 14);
  const stats = centered(fitText(text.stats, textMax, story ? 44 : 34, story ? 26 : 22, 700), statsTop);

  // Низ: адреса й підпис «Time2Fest · New Year 2027».
  const footFit = fitText(text.footer, textMax, story ? 34 : 24, story ? 22 : 18, 700);
  const footerBottom = story ? h - 200 : h - 40;
  const footer = centered(footFit, footerBottom - footFit.size * 1.2);
  const hostFit = fitText(text.host, textMax, story ? 52 : 38, story ? 30 : 24, 800);
  const host = centered(hostFit, footer.y - (story ? 18 : 8) - hostFit.size * 1.2);

  // Тіло між шапкою й адресою.
  const top = stats.y + stats.h + (story ? 24 : 12);
  const bottom = host.y - (story ? 36 : 20);
  const avail = bottom - top;
  const framePad = story ? 18 : 14;
  const minGap = story ? 40 : 22;
  const maxMapW = story ? w - 2 * 90 : w - 2 * 150;
  const minMapW = maxMapW * 0.4;
  const chainW = w - 2 * side;
  const single = slots.length === 1 && text.single ? text.single : null;
  const singleMax = story ? 240 : 140;
  const ratioMap = map ? map.geometry.meta.height / map.geometry.meta.width : 0;
  const floor = story ? 48 : 32;
  const maxF = story ? 116 : 80;
  const tiltPad = (mw: number) => {
    const fr = { x: 0, y: 0, w: mw + 2 * framePad, h: mw * ratioMap + 2 * framePad };
    return (rotatedBox(fr, MAP_TILT).h - fr.h) / 2;
  };
  /** Висота мапи з рамкою й запасом на нахил. */
  const mapSpan = (mw: number) => (map ? mw * ratioMap + 2 * framePad + 2 * tiltPad(mw) : 0);
  const gaps = (map ? 1 : 0) + (slots.length ? 1 : 0) + 1;
  const roomFor = (mw: number) => avail - mapSpan(mw) - gaps * minGap;

  let mw = map ? maxMapW : 0;
  let chain: ChainLayout | null = null;
  let singleF = singleMax;
  if (single) {
    // Один пояс: мапа на всю ширину, прапор — скільки лишилось (не більше `singleMax`); поруч місце для міста й часу.
    for (; map && mw > minMapW && roomFor(mw) < singleMax * 0.6; mw -= 20);
    const n = slots[0]!.flagCodes.length;
    const byWidth = (chainW * 0.6) / (1 + 0.5 * Math.max(0, n - 1));
    singleF = Math.max(40, Math.min(singleMax, roomFor(mw), byWidth));
  } else if (slots.length) {
    // Прапор — функція від кількості рядків: найбільший, що влазить під мапою на всю ширину. Коли він став би меншим за
    // поріг, вужчає мапа, а прапор лишається рівно на порозі (більше поясів ніколи не дає більшого прапора).
    chain = fitChain(slots, chainW, roomFor(mw), maxF, floor);
    for (let cand = maxMapW - 20; !chain && map && cand >= minMapW; cand -= 20) {
      const c = chainLayout(slots, chainW, floor, slots.length, text.more);
      if (c.h <= roomFor(cand) && fitsW(c, chainW)) {
        chain = c;
        mw = cand;
      }
    }
    // Запобіжник: найменша мапа, поріг і «+N» замість поясів, що не влізли.
    if (!chain) {
      mw = map ? minMapW : 0;
      chain = truncatedChain(slots, chainW, roomFor(mw), floor, text.more);
    }
  }
  const mapH = map ? mw * ratioMap + 2 * framePad : 0;
  const chainH = single ? singleF : (chain?.h ?? 0);
  const g = Math.max(minGap, (avail - mapSpan(mw) - chainH) / gaps);
  let y = top + g;
  let mapFrame: Box | null = null;
  let mapBounds: Box | null = null;
  if (map) {
    mapFrame = { x: cx - mw / 2 - framePad, y: y + tiltPad(mw), w: mw + 2 * framePad, h: mapH };
    mapBounds = rotatedBox(mapFrame, MAP_TILT);
    y += mapSpan(mw) + g;
  }
  const flagBoxes: Box[] = [];
  const arrowBoxes: Box[] = [];
  let chainX = 0;
  let singleLay: RouteLayout['single'] = null;
  if (single) {
    const n = slots[0]!.flagCodes.length;
    const fw = slotW(n, singleF);
    const tw = chainW - fw - 40;
    const city = fitText(single.city, tw, Math.round(singleF * (story ? 0.24 : 0.31)), story ? 30 : 22, 800);
    const time = fitText(single.time, tw, Math.round(city.size * 0.66), story ? 22 : 16, 700);
    const total = fw + 40 + Math.max(city.width, time.width);
    const x = cx - total / 2;
    const flags = { x, y, w: fw, h: singleF };
    flagBoxes.push(flags);
    const base = y + singleF * 0.46;
    const tx = x + fw + 40;
    singleLay = {
      flags,
      f: singleF,
      city: { ...city, x: tx, y: base - city.size * 0.95, w: city.width, h: city.size * 1.2 },
      time: { ...time, x: tx, y: base + time.size * 1.6 - time.size * 0.95, w: time.width, h: time.size * 1.2 },
    };
  } else if (chain) {
    const c = chain;
    chainX = cx - (c.w + (c.wraps ? arrowCol(c.f) : 0)) / 2;
    c.rows.forEach((row, ri) => {
      const ry = y + ri * (c.f + rowGapOf(c.f));
      for (const cell of row) flagBoxes.push({ x: chainX + cell.x, y: ry, w: cell.w, h: c.f });
      if (c.wraps && ri < c.rows.length - 1) arrowBoxes.push({ x: chainX + c.w + arrowCol(c.f) * 0.2, y: ry + c.f * 0.3, w: arrowCol(c.f) * 0.75, h: c.f * 0.4 });
    });
  }

  return { w, h, margin: story ? 48 : 32, floor, chip, name, stats, mapFrame, mapBounds, mapW: mw, framePad, chain, chainX, chainY: y, flagBoxes, arrowBoxes, single: singleLay, host, footer };
}

function flagTag(code: string, flags: Record<string, string>, x: number, y: number, f: number, ring: number): string {
  const src = flags[code];
  const c = ring > 0 ? `<circle cx="${x + f / 2}" cy="${y + f / 2}" r="${f / 2 + ring}" fill="${BG}"/>` : '';
  // Прапора немає (невідомий код, не завантажився) — сіре коло, а не дірка.
  return c + (src ? `<image href="${esc(src)}" x="${x}" y="${y}" width="${f}" height="${f}"/>` : `<circle cx="${x + f / 2}" cy="${y + f / 2}" r="${f / 2}" fill="#4A4A52"/>`);
}

function chainSvg(slots: readonly RouteSlot[], l: ChainLayout, x0: number, y0: number, flags: Record<string, string>): string {
  const { f } = l;
  const sw = Math.max(1.6, f * 0.07);
  let out = '';
  l.rows.forEach((row, ri) => {
    const y = y0 + ri * (f + rowGapOf(f));
    const cy = y + f / 2;
    row.forEach((cell, ci) => {
      const x = x0 + cell.x;
      const next = row[ci + 1];
      if (next) {
        // Рисочка посередині проміжку, завжди однакової довжини.
        const mid = (x + cell.w + x0 + next.x) / 2;
        const len = gapOf(f) * 0.55;
        out += `<line x1="${mid - len / 2}" y1="${cy}" x2="${mid + len / 2}" y2="${cy}" stroke="${RING}" stroke-opacity="0.75" stroke-width="${sw}" stroke-linecap="round"/>`;
      }
      if (cell.slot < 0) {
        // Запобіжник «+N»: решта поясів однією плашкою.
        out += `<rect x="${x}" y="${y}" width="${cell.w}" height="${f}" rx="${f / 2}" fill="rgba(252,226,134,.12)" stroke="rgba(252,226,134,.45)" stroke-width="${sw}"/>`;
        out += `<text x="${x + cell.w / 2}" y="${cy + moreSize(f) * 0.36}" text-anchor="middle" font-size="${moreSize(f)}" font-weight="800" fill="${Y}">${esc(l.moreLabel)}</text>`;
        return;
      }
      const s = slots[cell.slot]!;
      for (let k = s.flagCodes.length - 1; k >= 0; k--) out += flagTag(s.flagCodes[k]!, flags, x + k * f * 0.5, y, f, sw);
    });
    if (l.wraps && ri < l.rows.length - 1) {
      // Стрілка переносу — в одному стовпці для всіх рядків.
      const a = x0 + l.w + arrowCol(f) * 0.22;
      const b = x0 + l.w + arrowCol(f) * 0.9;
      const k = f * 0.17;
      out += `<path d="M${a} ${cy}H${b}M${b - k} ${cy - k}L${b} ${cy}L${b - k} ${cy + k}" fill="none" stroke="${Y}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
  });
  return out;
}

/**
 * Картка маршруту (9:16 або 1:1). `fontStyle` — вбудований шрифт сайту (`shareFontStyle`), `bg` — фон із розмитим
 * салютом (data-URI `ROUTE_BG_SRC[ratio]`; без нього — чисте темне тло).
 */
export function routeSvg(
  ratio: ShareRatio,
  text: RouteImageText,
  map: SummaryMap | null,
  slots: readonly RouteSlot[],
  flags: Record<string, string>,
  fontStyle = '',
  bg = '',
): string {
  const L = routeLayout(ratio, text, map, slots);
  const cx = L.w / 2;
  const font = `font-family="${SHARE_FONT_FAMILY}"`;
  let out = `<rect width="${L.w}" height="${L.h}" fill="${BG}"/>`;
  if (bg) out += `<image href="${esc(bg)}" x="0" y="0" width="${L.w}" height="${L.h}" preserveAspectRatio="xMidYMid slice"/>`;
  let g = '';
  // Шапка.
  const p = L.chip.pill;
  g += `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${p.h / 2}" fill="rgba(252,226,134,.12)" stroke="rgba(252,226,134,.45)" stroke-width="2"/>`;
  g += `<text x="${cx}" y="${p.y + p.h / 2 + L.chip.size * 0.36}" text-anchor="middle" font-size="${L.chip.size}" font-weight="800" fill="${Y}" letter-spacing="2">${esc(L.chip.text)}</text>`;
  const base = L.name.y + L.name.size * 0.95;
  let nx = L.name.x;
  if (text.nameFlag && L.name.flag) {
    g += flagTag(text.nameFlag, flags, L.name.flag.x, L.name.flag.y, L.name.size, 0);
    nx += L.name.size * 1.25;
  }
  g += `<text x="${nx}" y="${base}" font-size="${L.name.size}" font-weight="800" fill="#ECECEF">${esc(L.name.text)}</text>`;
  g += `<text x="${cx}" y="${L.stats.y + L.stats.size * 0.95}" text-anchor="middle" font-size="${L.stats.size}" font-weight="700" fill="${Y}">${esc(L.stats.text)}</text>`;
  // Мапа в білій рамці з нахилом.
  if (map && L.mapFrame) {
    const f = L.mapFrame;
    const m = routeMapSvg(map, f.x + L.framePad, f.y + L.framePad, L.mapW);
    g += `<g transform="rotate(${MAP_TILT} ${f.x + f.w / 2} ${f.y + f.h / 2})"><rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" rx="${ratio === 'story' ? 30 : 24}" fill="#ECECEF"/>`;
    g += `<clipPath id="mc"><rect x="${f.x + L.framePad}" y="${f.y + L.framePad}" width="${L.mapW}" height="${m.h}" rx="12"/></clipPath><g clip-path="url(#mc)">${m.svg}</g></g>`;
  }
  // Прапори.
  if (L.single) {
    const s = slots[0]!;
    const { flags: fb, f, city, time } = L.single;
    for (let k = s.flagCodes.length - 1; k >= 0; k--) g += flagTag(s.flagCodes[k]!, flags, fb.x + k * f * 0.5, fb.y, f, 4);
    g += `<text x="${city.x}" y="${city.y + city.size * 0.95}" font-size="${city.size}" font-weight="800" fill="#ECECEF">${esc(city.text)}</text>`;
    g += `<text x="${time.x}" y="${time.y + time.size * 0.95}" font-size="${time.size}" font-weight="700" fill="${Y}">${esc(time.text)}</text>`;
  } else if (L.chain) {
    g += chainSvg(slots, L.chain, L.chainX, L.chainY, flags);
  }
  // Низ.
  g += `<text x="${cx}" y="${L.host.y + L.host.size * 0.95}" text-anchor="middle" font-size="${L.host.size}" font-weight="800" fill="${Y}">${esc(L.host.text)}</text>`;
  g += `<text x="${cx}" y="${L.footer.y + L.footer.size * 0.95}" text-anchor="middle" font-size="${L.footer.size}" font-weight="700" fill="#B4B4BC">${esc(L.footer.text)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${L.w}" height="${L.h}" viewBox="0 0 ${L.w} ${L.h}">
${fontStyle}${out}<g ${font}>${g}</g>
</svg>`;
}
