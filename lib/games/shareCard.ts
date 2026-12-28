/**
 * Картка «Поділитися» грою (рішення власника 2026-12-28): картинка гри з «Ігор», назва, результат і запрошення зіграти.
 * Картинки - `public/share/games/<гра>.jpg` (знімає `scripts/games/share-art.mjs`); вони ж - прев'ю посилання на гру.
 */
import type { ShareRatio } from '@/lib/offers/shareImage';
import { CARD, cardSvg, centered, esc, footer, label, rectGlow, uidMaker, type CardAssets } from '@/lib/share/cardArt';
import type { InlineImage } from '@/lib/share/useInlineImages';
import type { GameId } from './types';

export const gameArtSrc = (game: GameId): string => `/share/games/${game}.jpg`;
const ART_ASPECT = 1200 / 630;

export interface GameCardText {
  title: string;
  ask: string;
  /** Лише з результатом. */
  score?: { mine: string; points: string; max: string };
}

export function gameCardSvg(ratio: ShareRatio, text: GameCardText, art: InlineImage | undefined, assets: CardAssets): string {
  const st = ratio === 'story';
  const uid = uidMaker();
  const { score } = text;
  const w = st ? 920 : score ? 620 : 860;
  const h = Math.round(w / ART_ASPECT);
  const x = (1080 - w) / 2;
  const y = st ? (score ? 520 : 640) : 178;
  const clip = uid();
  let g = centered(st ? (score ? 440 : 550) : 118, text.title, st ? 920 : 860, st ? 84 : 66, 34);
  g += rectGlow(uid, x - 4, y + 4, w + 8, h + 8, '#5b57c8', 0.45, 26);
  g += `<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="28"/></clipPath><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="28" fill="#1B1D44"/>`;
  if (art) g += `<image href="${esc(art.uri)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})"/>`;
  g += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="28" fill="none" stroke="#F4EEDF" stroke-opacity=".85" stroke-width="5"/>`;
  const end = y + h;
  if (score) {
    g += label(540, end + (st ? 96 : 62), score.mine, st ? 40 : 30, { weight: 700, fill: '#C9C9D2', anchor: 'middle' });
    g += label(540, end + (st ? 288 : 188), score.points, st ? 210 : 140, { fill: CARD.yellow, anchor: 'middle' });
    g += label(540, end + (st ? 356 : 236), score.max, st ? 44 : 34, { weight: 700, anchor: 'middle' });
    g += centered(end + (st ? 500 : 330), text.ask, st ? 920 : 900, st ? 66 : 50, 28);
  } else g += centered(end + (st ? 150 : 130), text.ask, st ? 920 : 900, st ? 70 : 58, 28, CARD.yellow);
  return cardSvg(ratio, assets, g + footer(ratio, assets));
}
