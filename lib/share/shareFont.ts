/**
 * Шрифт сайту (Manrope) для картинок «Поділитися»: SVG у `<img>` і на полотні не бачить шрифтів сторінки, тож шрифт
 * вбудовується в сам SVG як `data:`-woff2 (`public/brand/fonts/`, вантажить `useInlineImages`). Немає — системний.
 */
export const SHARE_FONT_SRC = { cyrillic: '/brand/fonts/manrope-cyrillic.woff2', latin: '/brand/fonts/manrope-latin.woff2' };
export const SHARE_FONT_FAMILY = `T2F, Manrope, 'Segoe UI', Arial, sans-serif`;

/** `<style>` з `@font-face` для SVG (порожньо, якщо шрифти ще не завантажені). */
export function shareFontStyle(cyrillic?: string, latin?: string): string {
  const face = (uri: string, range: string) =>
    `@font-face{font-family:T2F;font-weight:200 800;src:url(${uri}) format('woff2')${range ? `;unicode-range:${range}` : ''}}`;
  const css = [cyrillic ? face(cyrillic, 'U+0400-04FF') : '', latin ? face(latin, '') : ''].join('');
  return css ? `<style>${css}</style>` : '';
}
