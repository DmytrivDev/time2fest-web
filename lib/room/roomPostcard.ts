/**
 * Картка «Поділитися кімнатою» (рішення власника 2026-12-27, варіант A без підвіконня): феєрверки, заголовок, під гірляндою
 * світла рама з горизонтальними екранами - поточна сцена, прапор і місто кожного вікна кімнати (1-4). 9:16 і 1:1.
 * До свята (`windows` порожні) - запрошення в кімнату 31 грудня: та сама рама з однією сценою першої півночі й рядком
 * «31.12 · перша північ о 12:00 за твоїм часом».
 */
import type { ShareRatio } from '@/lib/offers/shareImage';
import {
  CARD,
  cardSvg,
  centered,
  esc,
  footer,
  garland,
  label,
  n1,
  placeName,
  rectGlow,
  sceneArt,
  uidMaker,
  type CardAssets,
  type CardScene,
} from '@/lib/share/cardArt';
import { fitText } from '@/lib/share/textFit';
import type { InlineImage } from '@/lib/share/useInlineImages';

export interface PostcardWindow extends CardScene {
  city: string;
  flag: InlineImage | undefined;
}

export interface PostcardText {
  /** Білий і жовтий рядки заголовка. */
  title: string;
  line: string;
  /** Лише до свята: рядок під заголовком і підпис під сценою. */
  sub?: string;
  caption?: string;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Пропорції широкої сцени: екран на всю ширину з такими пропорціями показує її цілою. */
const SCENE_ASPECT = 1920 / 823;

export interface RoomCardLayout {
  frame: Box;
  /** Екрани без підписів; підпис - смуга `cap` під екраном. */
  screens: Box[];
  cap: number;
  titleY: number;
  lineY: number;
}

/** Рама й екрани. Екрани завжди горизонтальні: 2 - у сторіс один над одним, у квадраті поруч; 3 - широкий і два; 4 - 2×2. */
export function roomCardLayout(ratio: ShareRatio, count: number): RoomCardLayout {
  const st = ratio === 'story';
  const n = Math.max(1, Math.min(4, count));
  const cap = st ? 82 : 60;
  const p = st ? 30 : 24;
  const low = !st && n === 2;
  const frame: Box = st
    ? { x: 80, y: 668, w: 920, h: n === 1 ? 740 : n === 4 ? 800 : 880 }
    : n === 2
      ? { x: 60, y: 330, w: 960, h: 480 }
      : n === 3
        ? { x: 150, y: 240, w: 780, h: 680 }
        : { x: 90, y: 240, w: 900, h: 680 };
  const rows = n === 1 ? [1] : n === 2 ? (st ? [1, 1] : [2]) : n === 3 ? [1, 2] : [2, 2];
  const inner = { x: frame.x + p, y: frame.y + p, w: frame.w - 2 * p, h: frame.h - p - 6 };
  const free = inner.h - cap * rows.length;
  const wide = Math.min(free, inner.w / SCENE_ASPECT);
  const heights = n === 3 ? [wide, free - wide] : rows.map(() => free / rows.length);
  const screens: Box[] = [];
  let y = inner.y;
  rows.forEach((cols, i) => {
    const w = (inner.w - p * (cols - 1)) / cols;
    for (let j = 0; j < cols; j++) screens.push({ x: inner.x + j * (w + p), y, w, h: heights[i]! });
    y += heights[i]! + cap;
  });
  return { frame, screens, cap, titleY: st ? 470 : low ? 170 : 104, lineY: st ? 560 : low ? 240 : 170 };
}

export function roomPostcardSvg(ratio: ShareRatio, windows: readonly PostcardWindow[], first: CardScene | null, text: PostcardText, assets: CardAssets): string {
  const st = ratio === 'story';
  const uid = uidMaker();
  const live = windows.length > 0;
  const cells = live ? windows.slice(0, 4) : [{ city: '', flag: undefined, image: first?.image, unit: first?.unit }];
  const L = roomCardLayout(ratio, cells.length);
  const F = L.frame;
  let g = '';
  if (live) {
    g += centered(L.titleY, text.title, st ? 920 : 690, st ? 88 : 68, 30) + centered(L.lineY, text.line, st ? 920 : 690, st ? 60 : 44, 24, CARD.yellow);
  } else {
    // Запрошення: два рядки одного кегля й дрібний рядок під ними.
    const size = Math.min(...[text.title, text.line].map((s) => fitText(s, st ? 920 : 690, st ? 84 : 56, 30).size));
    const y = st ? 424 : 80;
    g += centered(y, text.title, 1000, size, size) + centered(y + size * 1.12, text.line, 1000, size, size, CARD.yellow);
    if (text.sub) {
      const f = fitText(text.sub, st ? 920 : 860, st ? 34 : 26, 18, 700);
      g += label(540, st ? 584 : 190, f.text, f.size, { weight: 700, fill: '#B4B4BC', anchor: 'middle' });
    }
  }
  const fill = uid();
  g += rectGlow(uid, F.x - 4, F.y + 4, F.w + 8, F.h + 8, '#5b57c8', 0.45, 26);
  g += `<linearGradient id="${fill}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FBF6EA"/><stop offset="1" stop-color="#DDD3BD"/></linearGradient><rect x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}" rx="24" fill="url(#${fill})" data-room-frame=""/>`;
  L.screens.forEach((b, i) => {
    const c = cells[i]!;
    g += `<rect x="${n1(b.x - 5)}" y="${n1(b.y - 5)}" width="${n1(b.w + 10)}" height="${n1(b.h + 10)}" rx="8" fill="#BDB196"/>${sceneArt(uid, c, b.x, b.y, b.w, b.h, 4)}`;
    // Відблиск скла.
    g += `<path d="M${n1(b.x)} ${n1(b.y + b.h * 0.5)}L${n1(b.x + b.w * 0.34)} ${n1(b.y)}h${n1(b.w * 0.1)}L${n1(b.x)} ${n1(b.y + b.h * 0.66)}Z" fill="#fff" opacity=".055"/>`;
    const cx = b.x + b.w / 2;
    const y = b.y + b.h + L.cap * 0.5 + (st ? 15 : 12);
    const size = st ? 42 : 34;
    if (live) g += `<g data-room-window="${esc(c.city)}">${placeName(cx, y, c.city, c.flag, b.w - 20, size, 20, CARD.dark, 'before')}</g>`;
    else if (text.caption) {
      const f = fitText(text.caption, b.w - 20, size, 20);
      g += label(cx, y, f.text, f.size, { fill: CARD.dark, anchor: 'middle' });
    }
  });
  g += garland(uid, F.x - 40, F.x + F.w + 40, F.y - (st ? 34 : 22), st);
  return cardSvg(ratio, assets, g + footer(ratio, assets, 12));
}
