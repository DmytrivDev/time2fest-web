'use client';

/**
 * Картинки для SVG поширення як `data:`-URI: SVG у `<img>` і на полотні зовнішніх адрес не вантажить (пакет 6.4, 6.8).
 * Для SVG — ще й пропорції (вкладений SVG ігнорує `preserveAspectRatio` картинки, тож обрізку рахуємо самі).
 */
import { useEffect, useState } from 'react';

export interface InlineImage {
  uri: string;
  /** Ширина / висота (для SVG — з атрибутів кореня; растр — з розміру картинки; не вдалося — 1.5). */
  aspect: number;
}

function toDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function load(src: string): Promise<InlineImage> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(String(res.status));
  const blob = await res.blob();
  let aspect = 1.5;
  if (blob.type.includes('svg') || src.endsWith('.svg')) {
    const svg = await blob.text();
    const w = Number(/<svg[^>]*\swidth="([\d.]+)"/.exec(svg)?.[1]);
    const h = Number(/<svg[^>]*\sheight="([\d.]+)"/.exec(svg)?.[1]);
    if (w > 0 && h > 0) aspect = w / h;
    const bytes = new TextEncoder().encode(svg);
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return { uri: `data:image/svg+xml;base64,${btoa(bin)}`, aspect };
  }
  // Растр (сцени `raster.json`, 2,33:1): справжні пропорції, щоб рамка картки й обрізка плитки йшли за кадром.
  if (typeof createImageBitmap === 'function' && blob.type.startsWith('image/')) {
    try {
      const bmp = await createImageBitmap(blob);
      if (bmp.width > 0 && bmp.height > 0) aspect = bmp.width / bmp.height;
      bmp.close();
    } catch {
      // лишається 1.5
    }
  }
  return { uri: await toDataUri(blob), aspect };
}

/** Ще вантажиться: стала порожня мапа до першого результату. */
const PENDING: ReadonlyMap<string, InlineImage> = new Map();
export const isInlinePending = (images: ReadonlyMap<string, InlineImage>): boolean => images === PENDING;

/** Завантажує всі адреси (без дублів); те, що не вдалося, просто відсутнє в мапі. */
export function useInlineImages(srcs: readonly (string | undefined)[]): ReadonlyMap<string, InlineImage> {
  const key = [...new Set(srcs.filter((s): s is string => Boolean(s)))].sort().join('\n');
  const [map, setMap] = useState<ReadonlyMap<string, InlineImage>>(PENDING);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const list = key.split('\n');
    Promise.all(list.map((s) => load(s).then((img) => [s, img] as const, () => null))).then((pairs) => {
      if (!alive) return;
      setMap(new Map(pairs.filter((p): p is readonly [string, InlineImage] => p !== null)));
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return map;
}
