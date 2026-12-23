/**
 * Пропорційний масштаб режиму вечірки (`TvScreen`, власник 2026-11-06): макет 1920 × 1080 цілим під будь-яке вікно.
 * Чисті функції без React і плеєра — їх бере й екран вечірки передстартового сайту (`components/prelaunch/TvPrelaunch`).
 */

/** Де екран вечірки справді видно (телефон, до 767.98 px, — `/tv-info/` без сцени): `media` preload сцени й рамки. */
export const TV_MEDIA = '(min-width: 768px)';

/** Розмір макета дошки, під який зверстано екран. */
export const TV_DESIGN_W = 1920;
export const TV_DESIGN_H = 1080;

/** Поля лівої колонки по вертикалі й по горизонталі (tv.module.css: .left). */
const LEFT_PAD_V = 60;
const LEFT_PAD_H = 64;
/** Висота таймлайну з відступом зверху: повного й компактного (картки 156 і 66 px; .timeline, .strip, .hintRow). */
const TIMELINE_FULL_H = 353;
const TIMELINE_COMPACT_H = 263;
/** Кілька пікселів нестачі не роблять вікно «просторим»: на 16:9 відео лише трохи вужче, розкладка — як на дошці. */
const ROOMY_TOLERANCE = 16;

/** Чи відео на всю ширину лівої колонки (65 %) не влазить по висоті поруч із повним таймлайном. */
export function tvRoomy(width: number, height: number): boolean {
  const inner = width * 0.65 - LEFT_PAD_H;
  return (inner * 9) / 16 > height - LEFT_PAD_V - TIMELINE_FULL_H + ROOMY_TOLERANCE;
}

/** Ширина лівої колонки на просторому вікні: відео над компактним таймлайном займає її всю. */
export function tvLeftWidth(height: number): number {
  return ((height - LEFT_PAD_V - TIMELINE_COMPACT_H) * 16) / 9 + LEFT_PAD_H;
}

/** Масштаб і розмір макета для вікна: макет цілий уміщується, зайве місце — ширині чи висоті макета. */
export function tvScale(viewW: number, viewH: number): { scale: number; width: number; height: number } {
  const scale = Math.min(viewW / TV_DESIGN_W, viewH / TV_DESIGN_H);
  return { scale, width: viewW / scale, height: viewH / scale };
}

/**
 * Той самий масштаб (`tvScale`, `tvRoomy`, `tvLeftWidth`) скриптом у статичному HTML, одразу після кореня екрана (2026-12-23):
 * екран вечірки видно до JS уже в масштабі вікна, а не 1920 × 1080 без масштабу. Далі — `useTvScale` у `TvScreen`.
 */
export function tvScaleScript(): string {
  return (
    '(function(){var s=document.currentScript,el=s&&s.previousElementSibling;if(!el)return;' +
    'var W=window.innerWidth,H=window.innerHeight,k=Math.min(W/' + TV_DESIGN_W + ',H/' + TV_DESIGN_H + '),w=W/k,h=H/k;' +
    'var roomy=((w*0.65-' + LEFT_PAD_H + ')*9)/16>h-' + LEFT_PAD_V + '-' + TIMELINE_FULL_H + '+' + ROOMY_TOLERANCE + ';' +
    "el.style.setProperty('--tv-s',String(k));el.style.setProperty('--tv-w',w+'px');el.style.setProperty('--tv-h',h+'px');" +
    "if(roomy)el.setAttribute('data-roomy','');" +
    "el.style.setProperty('--tv-cols',roomy?(((h-" + LEFT_PAD_V + '-' + TIMELINE_COMPACT_H + ")*16)/9+" + LEFT_PAD_H + ")+'px minmax(0, 1fr)':'65fr 35fr')})()"
  );
}
