/**
 * Пропорційний масштаб режиму вечірки (`TvScreen`, власник 2026-11-06): макет 1920 × 1080 цілим під будь-яке вікно.
 * Чисті функції без React і плеєра — їх бере й екран вечірки передстартового сайту (`components/prelaunch/TvPrelaunch`).
 */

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
