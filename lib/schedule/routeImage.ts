/**
 * Картинка «Поділитися маршрутом» зі сторінки «Мій графік» (рішення власника 2026-12-18; правки до ескізів того ж дня:
 * «красиво підправити, оформити»). Мова — листівок країни (`lib/prelaunch/countryShareImage.ts`): чорне тло з салют-
 * колами, жовта плашка-ключ, нік з круглим прапором, жовтий рядок чисел, мапа в білій рамці з легким нахилом, унизу
 * «time2fest.com» і підпис «Time2Fest · New Year 2027»; салют — розсип іскор лише на вільному місці. Вікно й формати — ті самі, що «Поділитися шляхом» паспорта (O-SHARE, 9:16 і 1:1).
 *
 * Мапа: світлі кільця всіх країн графіка й одна плавна тонка лінія маршруту через один вузол на пояс, по порядку
 * північ; через лінію зміни дат — за край мапи. Під мапою — ланцюжок круглих прапорів: слот = пояс, до 4 прапорів
 * внахлест наполовину (зверху — перша додана країна), між слотами рисочка; рядки однакової ширини, стрілка «→» переносу
 * завжди в одному стовпці праворуч. Один пояс — великий прапор з містом і часом опівночі.
 * Висота розподіляється сама: розмір прапора й ширина мапи добираються, решта місця — у проміжки (без порожніх смуг).
 * 38 поясів по 4 країни влазять в обидва формати.
 */
import { pointToPercent } from '@/lib/map/model';
import type { PathPoint } from '@/lib/chat/authorPath';
import { SHARE_SIZE, type ShareRatio } from '@/lib/offers/shareImage';
import { SHARE_FONT_FAMILY } from '@/lib/share/shareFont';
import type { SummaryMap } from '@/lib/passport/summaryImage';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ZONE_FILL = { past: '#2a2a2f', live: '#7a3236', next: '#4f3a2c', future: '#4f3a2c' } as const;
const Y = '#FCE286';
const RING = '#ECECEF';
const BG = '#121214';
const CORAL = '#E8837F';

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
  slot: number;
  x: number;
}
interface ChainLayout {
  f: number;
  rows: ChainCell[][];
  h: number;
  /** Ширина блоку (без стовпця стрілки). */
  w: number;
  /** Чи переноситься ланцюжок (тоді праворуч — стовпець стрілки). */
  wraps: boolean;
}

const slotW = (n: number, f: number) => f * (1 + 0.5 * Math.max(0, n - 1));
const gapOf = (f: number) => Math.round(f * 0.7);
const arrowCol = (f: number) => Math.round(f * 0.85);
const rowGapOf = (f: number) => Math.round(f * 0.42);
/** Ширина рядка тексту Manrope 800 (з запасом): ≈ 0.62 кегля на знак. */
const textW = (s: string, size: number) => [...s].length * size * 0.62;

/**
 * Розклад ланцюжка для прапора `f` у ширину `w`: рядки зліва направо; якщо не влазить в один рядок — праворуч стовпець
 * стрілки, а повні рядки розтягнуто на ту саму ширину (проміжки рівні в межах рядка); останній — з початку.
 */
export function chainLayout(slots: readonly RouteSlot[], w: number, f: number): ChainLayout {
  const gap = gapOf(f);
  const widths = slots.map((s) => slotW(s.flagCodes.length, f));
  const natural = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, slots.length - 1);
  if (natural <= w) {
    let x = 0;
    const row = widths.map((sw, i) => {
      const cell = { slot: i, x };
      x += sw + gap;
      return cell;
    });
    return { f, rows: slots.length ? [row] : [], h: slots.length ? f : 0, w: natural, wraps: false };
  }
  const inner = w - arrowCol(f);
  const rows: number[][] = [];
  let cur: number[] = [];
  let x = 0;
  widths.forEach((sw, i) => {
    const lead = cur.length ? gap : 0;
    if (cur.length && x + lead + sw > inner) {
      rows.push(cur);
      cur = [];
      x = 0;
    }
    x += (cur.length ? gap : 0) + sw;
    cur.push(i);
  });
  if (cur.length) rows.push(cur);
  const laid = rows.map((ids, ri) => {
    const sum = ids.reduce((a, i) => a + widths[i]!, 0);
    const last = ri === rows.length - 1;
    const g = !last && ids.length > 1 ? (inner - sum) / (ids.length - 1) : gap;
    let cx = 0;
    return ids.map((i) => {
      const cell = { slot: i, x: cx };
      cx += widths[i]! + g;
      return cell;
    });
  });
  return { f, rows: laid, h: rows.length * f + Math.max(0, rows.length - 1) * rowGapOf(f), w: inner, wraps: true };
}

/**
 * Найбільший прапор, з яким ланцюжок влазить у `w × h`: розмір — функція від кількості рядків (більше поясів — більше
 * рядків — менший прапор), від `max` донизу до 8 px. Повертає `null`, якщо не влазить навіть найменший.
 */
export function fitChain(slots: readonly RouteSlot[], w: number, h: number, max: number, min = 8): ChainLayout | null {
  for (let f = max; f >= min; f -= 1) {
    const l = chainLayout(slots, w, f);
    if (l.h <= h && l.w + (l.wraps ? arrowCol(f) : 0) <= w + 0.5) return l;
  }
  return null;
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

export interface Burst {
  x: number;
  y: number;
  r: number;
  color: string;
  seed: number;
}

/** Повна розкладка картки: що й де стоїть (тест перевіряє межі й перекриття для 1–38 поясів). */
export interface RouteLayout {
  w: number;
  h: number;
  chip: Box & { size: number };
  name: Box & { size: number; flag: Box | null };
  stats: Box & { size: number };
  /** Рамка мапи до повороту і її обрис після повороту. */
  mapFrame: Box | null;
  mapBounds: Box | null;
  mapW: number;
  framePad: number;
  chain: ChainLayout | null;
  chainX: number;
  chainY: number;
  /** Кола прапорів ланцюжка, стрілки й рисочки (обриси). */
  flagBoxes: Box[];
  arrowBoxes: Box[];
  single: { flags: Box; text: Box; f: number; citySize: number; timeSize: number } | null;
  host: Box & { size: number };
  footer: Box & { size: number };
  bursts: Burst[];
}

const MAP_TILT = -1.5;

/** Розкладка картки маршруту: розмір прапора, ширина мапи, проміжки й салют — під кількість поясів. */
export function routeLayout(ratio: ShareRatio, text: RouteImageText, map: SummaryMap | null, slots: readonly RouteSlot[]): RouteLayout {
  const { w, h } = SHARE_SIZE[ratio];
  const story = ratio === 'story';
  const cx = w / 2;
  const side = story ? 80 : 72;
  const textMax = w - 2 * side;

  // Шапка.
  const chipY = story ? 236 : 56;
  const chipH = story ? 68 : 56;
  const chipSize = Math.min(story ? 34 : 28, Math.floor((textMax - 72) / Math.max(1, [...text.kicker].length * 0.62)));
  const chipW = Math.min(textMax, textW(text.kicker, chipSize) + 72);
  const chip = { x: cx - chipW / 2, y: chipY, w: chipW, h: chipH, size: chipSize };
  const nameMax = story ? 104 : 76;
  const flagGap = 0.25;
  const nameUnits = [...text.name].length * 0.62 + (text.nameFlag ? 1 + flagGap : 0);
  const nameSize = Math.min(nameMax, Math.floor(textMax / Math.max(nameUnits, 1)));
  const nameTop = chipY + chipH + (story ? 48 : 26);
  const nameW = nameUnits * nameSize;
  const nameBox = { x: cx - nameW / 2, y: nameTop, w: nameW, h: nameSize * 1.15, size: nameSize };
  const name = { ...nameBox, flag: text.nameFlag ? { x: nameBox.x, y: nameTop + nameSize * 0.12, w: nameSize, h: nameSize } : null };
  const statsSize = Math.min(story ? 44 : 34, Math.floor(textMax / Math.max(1, [...text.stats].length * 0.62)));
  const statsTop = nameTop + nameSize * 1.15 + (story ? 26 : 14);
  const statsW = textW(text.stats, statsSize);
  const stats = { x: cx - statsW / 2, y: statsTop, w: statsW, h: statsSize * 1.2, size: statsSize };

  // Низ: адреса й підпис «Time2Fest · New Year 2027».
  const hostSize = story ? 52 : 38;
  const footSize = story ? 34 : 24;
  const footerBottom = story ? h - 200 : h - 40;
  const footer = { x: cx - textW(text.footer, footSize) / 2, y: footerBottom - footSize * 1.2, w: textW(text.footer, footSize), h: footSize * 1.2, size: footSize };
  const host = { x: cx - textW(text.host, hostSize) / 2, y: footer.y - (story ? 18 : 8) - hostSize * 1.2, w: textW(text.host, hostSize), h: hostSize * 1.2, size: hostSize };

  // Тіло між шапкою й адресою.
  const top = stats.y + stats.h + (story ? 24 : 12);
  const bottom = host.y - (story ? 36 : 20);
  const avail = bottom - top;
  const framePad = story ? 18 : 14;
  const minGap = story ? 40 : 22;
  const maxMapW = story ? w - 2 * 90 : w - 2 * 150;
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

  let mw = map ? maxMapW : 0;
  let chain: ChainLayout | null = null;
  let singleF = singleMax;
  const gaps = (map ? 1 : 0) + (slots.length ? 1 : 0) + 1;
  if (single) {
    // Один пояс: мапа на всю ширину, прапор — скільки лишилось (не більше `singleMax`).
    for (mw = map ? maxMapW : 0; map && mw > maxMapW * 0.4 && avail - mapSpan(mw) - gaps * minGap < singleMax * 0.6; mw -= 20);
    singleF = Math.max(40, Math.min(singleMax, avail - mapSpan(mw) - gaps * minGap));
  } else if (slots.length) {
    // Прапор — функція від кількості рядків: найбільший, що влазить під мапою на всю ширину. Коли він стає дрібнішим
    // за поріг `floor`, ширшає не прапор, а вужчає мапа — і прапор лишається рівно на порозі (більше поясів ніколи не
    // дає більшого прапора).
    const roomFor = (cand: number) => avail - mapSpan(cand) - gaps * minGap;
    chain = fitChain(slots, chainW, roomFor(mw), maxF, floor);
    if (!chain && map) {
      const lo = maxMapW * 0.4;
      for (let cand = maxMapW - 20; cand >= lo && !chain; cand -= 20) {
        const c = chainLayout(slots, chainW, floor);
        if (c.h <= roomFor(cand)) {
          chain = c;
          mw = cand;
        }
      }
    }
    // Не буває до 38 поясів по 4 країни: найменша мапа й поріг.
    if (!chain) {
      chain = chainLayout(slots, chainW, floor);
      mw = map ? maxMapW * 0.4 : 0;
    }
  }
  const mapH = map ? mw * ratioMap + 2 * framePad : 0;
  const chainH = single ? singleF : (chain?.h ?? 0);
  const used = mapSpan(mw) + chainH;
  const g = Math.max(minGap, (avail - used) / gaps);
  let y = top + g;
  let mapFrame: Box | null = null;
  let mapBounds: Box | null = null;
  if (map) {
    const tp = tiltPad(mw);
    mapFrame = { x: cx - mw / 2 - framePad, y: y + tp, w: mw + 2 * framePad, h: mapH };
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
    const citySize = Math.round(singleF * (story ? 0.24 : 0.31));
    const timeSize = Math.round(citySize * 0.66);
    const tw = Math.max(textW(single.city, citySize), textW(single.time, timeSize));
    const total = Math.min(chainW, fw + 40 + tw);
    const x = cx - total / 2;
    const flagsBox = { x, y, w: fw, h: singleF };
    flagBoxes.push(flagsBox);
    singleLay = { flags: flagsBox, text: { x: x + fw + 40, y: y + singleF * 0.46 - citySize, w: tw, h: citySize + timeSize * 1.9 }, f: singleF, citySize, timeSize };
  } else if (chain) {
    const blockW = chain.w + (chain.wraps ? arrowCol(chain.f) : 0);
    chainX = cx - blockW / 2;
    chain.rows.forEach((row, ri) => {
      const ry = y + ri * (chain!.f + rowGapOf(chain!.f));
      for (const cell of row) flagBoxes.push({ x: chainX + cell.x, y: ry, w: slotW(slots[cell.slot]!.flagCodes.length, chain!.f), h: chain!.f });
      if (chain!.wraps && ri < chain!.rows.length - 1) arrowBoxes.push({ x: chainX + chain!.w + arrowCol(chain!.f) * 0.2, y: ry + chain!.f * 0.3, w: arrowCol(chain!.f) * 0.75, h: chain!.f * 0.4 });
    });
  }

  // Салют — лише на вільному місці: кандидати по краях, відкидаємо ті, що зачепили б текст, мапу чи прапори.
  const content: Box[] = [chip, name, stats, host, footer, ...(mapBounds ? [mapBounds] : []), ...flagBoxes, ...arrowBoxes, ...(singleLay ? [singleLay.text] : [])];
  const cands: [number, number, number, string][] = story
    ? [
        [0.16, 0.065, 105, CORAL],
        [0.5, 0.045, 80, '#FFFFFF'],
        [0.84, 0.07, 110, Y],
        [0.14, 0.955, 100, Y],
        [0.5, 0.968, 75, CORAL],
        [0.86, 0.952, 105, '#FFFFFF'],
      ]
    : [
        [0.1, 0.1, 78, CORAL],
        [0.9, 0.09, 72, Y],
        [0.1, 0.91, 70, '#FFFFFF'],
        [0.9, 0.92, 76, CORAL],
      ];
  const bursts: Burst[] = [];
  cands.forEach(([fx, fy, r0, color], i) => {
    for (let r = r0; r >= r0 * 0.5; r -= 6) {
      const b = { x: fx * w - r, y: fy * h - r, w: 2 * r, h: 2 * r };
      if (b.x < 0 || b.y < 0 || b.x + b.w > w || b.y + b.h > h) continue;
      if (content.some((c) => intersects(b, c, 6))) continue;
      bursts.push({ x: fx * w, y: fy * h, r, color, seed: i + 1 });
      break;
    }
  });

  return {
    w,
    h,
    chip,
    name,
    stats,
    mapFrame,
    mapBounds,
    mapW: mw,
    framePad,
    chain,
    chainX,
    chainY: y,
    flagBoxes,
    arrowBoxes,
    single: singleLay,
    host,
    footer,
    bursts,
  };
}

/** Детермінований псевдовипадковий ряд (однакова картка для однакових даних). */
function rng(seed: number): () => number {
  let s = seed * 2654435761;
  return () => {
    s = (s ^ (s >>> 15)) * 2246822507;
    s = (s ^ (s >>> 13)) * 3266489909;
    s ^= s >>> 16;
    return ((s >>> 0) % 100000) / 100000;
  };
}

/**
 * Феєрверк, як на фото з витримкою: м'яке світіння, тонкі іскрові сліди від центру, що яснішають до краю й гаснуть
 * (радіальний градієнт на обведенні), легке провисання вниз, яскраві головки, кілька дрібних іскор, що осипаються.
 */
function burstSvg(b: Burst): string {
  const rand = rng(b.seed);
  const id = `fw${b.seed}`;
  const { x: cx, y: cy, r } = b;
  let out =
    `<radialGradient id="${id}g"><stop offset="0" stop-color="${b.color}" stop-opacity="0.28"/><stop offset="0.5" stop-color="${b.color}" stop-opacity="0.08"/><stop offset="1" stop-color="${b.color}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="${id}s" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}"><stop offset="0.1" stop-color="${b.color}" stop-opacity="0"/><stop offset="0.55" stop-color="${b.color}" stop-opacity="0.55"/><stop offset="0.85" stop-color="#FFFFFF" stop-opacity="0.95"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}g)"/>`;
  const rays = 34 + Math.floor(rand() * 14);
  const sw = Math.max(0.8, r / 70);
  let streaks = '';
  let heads = '';
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + (rand() - 0.5) * 0.22;
    const len = r * (0.62 + rand() * 0.3);
    const droop = r * 0.1 * (0.6 + rand() * 0.8);
    const s0 = len * (0.15 + rand() * 0.2);
    const pt = (d: number) => {
      const t = d / len;
      return { x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d + t * t * droop };
    };
    const p0 = pt(s0);
    const pm = pt((s0 + len) / 2);
    const p1 = pt(len);
    const op = (0.45 + rand() * 0.55).toFixed(2);
    streaks += `<path d="M${p0.x.toFixed(1)} ${p0.y.toFixed(1)}Q${pm.x.toFixed(1)} ${pm.y.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}" stroke-opacity="${op}"/>`;
    heads += `<circle cx="${p1.x.toFixed(1)}" cy="${p1.y.toFixed(1)}" r="${(sw * (0.9 + rand() * 0.9)).toFixed(2)}" opacity="${op}"/>`;
    // Інколи — іскра, що відірвалась і падає нижче.
    if (rand() < 0.3) {
      const q = pt(len * (1.05 + rand() * 0.12));
      heads += `<circle cx="${q.x.toFixed(1)}" cy="${(q.y + droop * 0.6).toFixed(1)}" r="${(sw * 0.6).toFixed(2)}" opacity="${(Number(op) * 0.5).toFixed(2)}"/>`;
    }
  }
  out += `<g fill="none" stroke="url(#${id}s)" stroke-width="${sw.toFixed(2)}" stroke-linecap="round">${streaks}</g>`;
  out += `<g fill="#FFFFFF">${heads}</g>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${(r / 22).toFixed(1)}" fill="#FFFFFF" opacity="0.55"/>`;
  return out;
}

function flagTag(code: string, flags: Record<string, string>, x: number, y: number, f: number, ring: number): string {
  const src = flags[code];
  const c = ring > 0 ? `<circle cx="${x + f / 2}" cy="${y + f / 2}" r="${f / 2 + ring}" fill="${BG}"/>` : '';
  return (
    c +
    (src ? `<image href="${src}" x="${x}" y="${y}" width="${f}" height="${f}"/>` : `<circle cx="${x + f / 2}" cy="${y + f / 2}" r="${f / 2}" fill="#4A4A52"/>`)
  );
}

function chainSvg(slots: readonly RouteSlot[], l: ChainLayout, x0: number, y0: number, flags: Record<string, string>): string {
  const { f } = l;
  const sw = Math.max(1.6, f * 0.07);
  let out = '';
  l.rows.forEach((row, ri) => {
    const y = y0 + ri * (f + rowGapOf(f));
    const cy = y + f / 2;
    row.forEach((cell, ci) => {
      const s = slots[cell.slot]!;
      const x = x0 + cell.x;
      const end = x + slotW(s.flagCodes.length, f);
      const next = row[ci + 1];
      if (next) {
        // Рисочка посередині проміжку, завжди однакової довжини.
        const mid = (end + x0 + next.x) / 2;
        const len = gapOf(f) * 0.55;
        out += `<line x1="${mid - len / 2}" y1="${cy}" x2="${mid + len / 2}" y2="${cy}" stroke="${RING}" stroke-opacity="0.75" stroke-width="${sw}" stroke-linecap="round"/>`;
      }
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

/** Картка маршруту (9:16 або 1:1). `fontStyle` — вбудований шрифт сайту (`shareFontStyle`). */
export function routeSvg(
  ratio: ShareRatio,
  text: RouteImageText,
  map: SummaryMap | null,
  slots: readonly RouteSlot[],
  flags: Record<string, string>,
  fontStyle = '',
): string {
  const L = routeLayout(ratio, text, map, slots);
  const cx = L.w / 2;
  const font = `font-family="${SHARE_FONT_FAMILY}"`;
  let out = `<rect width="${L.w}" height="${L.h}" fill="${BG}"/>`;
  out += L.bursts.map(burstSvg).join('');
  let g = '';
  // Шапка.
  g += `<rect x="${L.chip.x}" y="${L.chip.y}" width="${L.chip.w}" height="${L.chip.h}" rx="${L.chip.h / 2}" fill="rgba(252,226,134,.12)" stroke="rgba(252,226,134,.45)" stroke-width="2"/>`;
  g += `<text x="${cx}" y="${L.chip.y + L.chip.h / 2 + L.chip.size * 0.36}" text-anchor="middle" font-size="${L.chip.size}" font-weight="800" fill="${Y}" letter-spacing="2">${esc(text.kicker)}</text>`;
  const base = L.name.y + L.name.size * 0.95;
  let nx = L.name.x;
  if (text.nameFlag && L.name.flag) {
    g += flagTag(text.nameFlag, flags, L.name.flag.x, L.name.flag.y, L.name.size, 0);
    nx += L.name.size * 1.25;
  }
  g += `<text x="${nx}" y="${base}" font-size="${L.name.size}" font-weight="800" fill="#ECECEF">${esc(text.name)}</text>`;
  g += `<text x="${cx}" y="${L.stats.y + L.stats.size * 0.95}" text-anchor="middle" font-size="${L.stats.size}" font-weight="700" fill="${Y}">${esc(text.stats)}</text>`;
  // Мапа в білій рамці з нахилом.
  if (map && L.mapFrame) {
    const f = L.mapFrame;
    const m = routeMapSvg(map, f.x + L.framePad, f.y + L.framePad, L.mapW);
    g += `<g transform="rotate(${MAP_TILT} ${f.x + f.w / 2} ${f.y + f.h / 2})"><rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" rx="${L.w > 1000 && L.h > 1500 ? 30 : 24}" fill="#ECECEF"/>`;
    g += `<clipPath id="mc"><rect x="${f.x + L.framePad}" y="${f.y + L.framePad}" width="${L.mapW}" height="${m.h}" rx="12"/></clipPath><g clip-path="url(#mc)">${m.svg}</g></g>`;
  }
  // Прапори.
  if (L.single && text.single) {
    const s = slots[0]!;
    const { flags: fb, f, citySize, timeSize } = L.single;
    for (let k = s.flagCodes.length - 1; k >= 0; k--) g += flagTag(s.flagCodes[k]!, flags, fb.x + k * f * 0.5, fb.y, f, 4);
    const tx = L.single.text.x;
    const ty = fb.y + f * 0.46;
    g += `<text x="${tx}" y="${ty}" font-size="${citySize}" font-weight="800" fill="#ECECEF">${esc(text.single.city)}</text>`;
    g += `<text x="${tx}" y="${ty + timeSize * 1.6}" font-size="${timeSize}" font-weight="700" fill="${Y}">${esc(text.single.time)}</text>`;
  } else if (L.chain) {
    g += chainSvg(slots, L.chain, L.chainX, L.chainY, flags);
  }
  // Низ.
  g += `<text x="${cx}" y="${L.host.y + L.host.size * 0.95}" text-anchor="middle" font-size="${L.host.size}" font-weight="800" fill="${Y}">${esc(text.host)}</text>`;
  g += `<text x="${cx}" y="${L.footer.y + L.footer.size * 0.95}" text-anchor="middle" font-size="${L.footer.size}" font-weight="700" fill="#B4B4BC">${esc(text.footer)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${L.w}" height="${L.h}" viewBox="0 0 ${L.w} ${L.h}">
${fontStyle}${out}<g ${font}>${g}</g>
</svg>`;
}
