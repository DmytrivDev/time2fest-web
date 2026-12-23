/**
 * Картинка стрімера перед надсиланням (SPEC-27): квадрат по центру 256x256 через canvas - так із файла зникають і зайві
 * пікселі, і метадані (місце зйомки). WebP; браузер його не вміє - JPEG; завелика - нижча якість.
 */
import { AVATAR_MAX_BYTES, AVATAR_SIDE } from '@time2fest/contracts';

export type AvatarIssue = 'type' | 'size';
export type AvatarResult = { ok: true; image: Blob } | { ok: false; issue: AvatarIssue };

const QUALITY = [0.9, 0.8, 0.65, 0.5, 0.35] as const;
/** Більший файл навіть не відкриваємо: телефон може не потягнути. */
export const SOURCE_MAX_BYTES = 30 * 1024 * 1024;

/** Найбільший квадрат по центру картинки. */
export function centredSquare(width: number, height: number): { x: number; y: number; side: number } {
  const side = Math.min(width, height);
  return { x: Math.round((width - side) / 2), y: Math.round((height - side) / 2), side };
}

/** Перший варіант стиснення, що вміщається; `encode` повертає `null` або інший тип, коли браузер не вміє цей формат. */
export async function fitAvatar(encode: (type: string, quality: number) => Promise<Blob | null>): Promise<Blob | null> {
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const q of QUALITY) {
      const out = await encode(type, q);
      if (!out || out.type !== type) break;
      if (out.size <= AVATAR_MAX_BYTES) return out;
    }
  }
  return null;
}

async function open(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close(): void } | null> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

export async function cropAvatar(file: Blob): Promise<AvatarResult> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { ok: false, issue: 'type' };
  if (file.size > SOURCE_MAX_BYTES) return { ok: false, issue: 'size' };
  const img = await open(file);
  if (!img || img.width === 0 || img.height === 0) {
    img?.close();
    return { ok: false, issue: 'type' };
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIDE;
    canvas.height = AVATAR_SIDE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, issue: 'type' };
    // Прозорий PNG у JPEG став би чорним - кладемо на колір поверхні сайту.
    ctx.fillStyle = '#1c1c20';
    ctx.fillRect(0, 0, AVATAR_SIDE, AVATAR_SIDE);
    ctx.imageSmoothingQuality = 'high';
    const sq = centredSquare(img.width, img.height);
    ctx.drawImage(img.source, sq.x, sq.y, sq.side, sq.side, 0, 0, AVATAR_SIDE, AVATAR_SIDE);
    const out = await fitAvatar((type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality)));
    return out ? { ok: true, image: out } : { ok: false, issue: 'size' };
  } finally {
    img.close();
  }
}
