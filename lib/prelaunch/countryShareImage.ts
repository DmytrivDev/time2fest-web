/**
 * Картинка «Поділитись» сторінки країни (пакет 6.4): сцена країни в білій рамці, як у листівки-ачівки набору (чорне тло,
 * салют-кола, жовтий акцент), 9:16 і 1:1. Сцена — уже вбудований `data:`-URI (картинка йде в `<img>` і полотно, зовнішні
 * адреси всередині SVG там не вантажаться); немає — темно-синій прямокутник у кольорах сцен.
 */
import { SHARE_SIZE, type ShareRatio } from '@/lib/offers/shareImage';
import { SHARE_FONT_FAMILY } from '@/lib/share/shareFont';

export interface CountryShareText {
  /** «31 грудня · 22:45 за твоїм часом». */
  chip: string;
  /** Назва країни (чи «місто · країна»). */
  title: string;
  /** «Зустрінемо Новий рік разом». */
  line: string;
  /** «time2fest.com». */
  host: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const Y = '#FCE286';

/** Довгі назви — менший шрифт (приблизна ширина знака Manrope 800 ≈ 0.6 кегля). */
function titleSize(title: string, max: number, width: number): number {
  return Math.min(max, Math.floor(width / (Math.max(title.length, 1) * 0.6)));
}

export interface ShareScene {
  uri: string;
  /** Ширина / висота сцени (3:2 — 1.5, широка — 2.4): вкладений SVG ігнорує `preserveAspectRatio` картинки. */
  aspect: number;
}

export function countryShareSvg(ratio: ShareRatio, scene: ShareScene | null, text: CountryShareText, fontStyle = ''): string {
  const { w, h } = SHARE_SIZE[ratio];
  const story = ratio === 'story';
  const cx = w / 2;
  const font = `font-family="${SHARE_FONT_FAMILY}"`;
  const bursts = (
    [
      [0.13, 0.04, '#E8837F', 2.2],
      [0.37, 0.07, '#FFFFFF', 1.8],
      [0.7, 0.07, '#E8837F', 1.5],
      [0.11, 0.95, '#FFFFFF', 1.7],
      [0.34, 0.97, '#E8837F', 2.5],
      [0.62, 0.945, '#FFFFFF', 1.4],
      [0.84, 0.975, '#E8837F', 2.1],
    ] as const
  )
    .map(([x, y, c, s]) => `<use href="#bf" transform="translate(${x * w} ${y * h}) scale(${story ? s : s * 0.7})" style="color:${c}"/>`)
    .join('');
  const chipY = story ? 250 : 80;
  const chipW = Math.min(w - 160, text.chip.length * 19 + 72);
  const tSize = titleSize(text.title, story ? 110 : 88, w - 160);
  const titleY = chipY + 68 + tSize * 1.15;
  const lineY = titleY + (story ? 90 : 66);
  const cardX = story ? 90 : 170;
  const cardW = w - 2 * cardX;
  // Рамка — у пропорціях сцени (сцена не обрізається з боків); у сторіс — посередині між рядком і адресою.
  const cardH = Math.min(story ? 860 : 470, scene ? cardW / scene.aspect : 600);
  const hostY = story ? h - 210 : h - 80;
  const cardY = story ? Math.round((lineY + 40 + hostY - 90 - cardH) / 2) : lineY + 50;
  // Сцена накриває рамку повністю (як `object-fit: cover`), надлишок обрізає `clipPath`.
  const iw = scene ? (cardW / cardH > scene.aspect ? cardW : cardH * scene.aspect) : 0;
  const ih = scene ? iw / scene.aspect : 0;
  const sceneTag = scene
    ? `<image href="${scene.uri}" x="${cardX + (cardW - iw) / 2}" y="${cardY + (cardH - ih) / 2}" width="${iw}" height="${ih}"/>`
    : `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" fill="#272445"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
${fontStyle}<defs><g id="bf"><circle r="15" fill="none" stroke="currentColor" stroke-width="13" stroke-dasharray="1.4 6.5"/><circle r="26" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="0.1 6.7"/><circle r="2.6" fill="currentColor"/></g>
<clipPath id="sc"><rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="16"/></clipPath></defs>
<rect width="${w}" height="${h}" fill="#121214"/>
<g opacity="0.38">${bursts}</g>
<g ${font}>
<rect x="${cx - chipW / 2}" y="${chipY}" width="${chipW}" height="68" rx="34" fill="rgba(252,226,134,.12)" stroke="rgba(252,226,134,.45)" stroke-width="2"/>
<text x="${cx}" y="${chipY + 46}" text-anchor="middle" font-size="34" font-weight="800" fill="${Y}">${esc(text.chip)}</text>
<text x="${cx}" y="${titleY}" text-anchor="middle" font-size="${tSize}" font-weight="800" fill="#ECECEF">${esc(text.title)}</text>
<text x="${cx}" y="${lineY}" text-anchor="middle" font-size="${story ? 44 : 34}" font-weight="700" fill="${Y}">${esc(text.line)}</text>
<g transform="rotate(-2 ${cx} ${cardY + cardH / 2})">
<rect x="${cardX - 20}" y="${cardY - 20}" width="${cardW + 40}" height="${cardH + 40}" rx="34" fill="#ECECEF"/>
<g clip-path="url(#sc)">${sceneTag}</g>
</g>
<text x="${cx}" y="${hostY}" text-anchor="middle" font-size="${story ? 52 : 40}" font-weight="800" fill="${Y}">${esc(text.host)}</text>
${story ? `<text x="${cx}" y="${hostY + 80}" text-anchor="middle" font-size="40" font-weight="800" fill="#E8484B">TIME2FEST<tspan fill="${Y}" font-size="24" font-weight="700" dx="14">celebrate the world</tspan></text>` : ''}
</g>
</svg>`;
}
