/**
 * Картки «Поділитися» (O-SHARE): формати 9:16 (сторіс) і 1:1 (квадрат). Картка — SVG: прев’ю —
 * `<img src="data:image/svg+xml…">`, «Завантажити зображення» — растеризація того самого SVG у PNG через canvas.
 */

export type ShareRatio = 'story' | 'square';

export const SHARE_SIZE: Record<ShareRatio, { w: number; h: number }> = {
  story: { w: 1080, h: 1920 },
  square: { w: 1080, h: 1080 },
};

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** SVG → PNG через canvas (лише в браузері). Відхиляється, якщо картинку не вдалося намалювати. */
export function svgToPngBlob(svg: string, width: number, height: number, type: 'image/png' | 'image/jpeg' = 'image/png'): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas');
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('blob'))), type, 0.92);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('canvas'));
      }
    };
    img.onerror = () => reject(new Error('image'));
    img.src = svgDataUrl(svg);
  });
}
