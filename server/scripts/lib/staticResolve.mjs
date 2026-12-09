// @ts-check
/**
 * Static-file resolution for `serve-int.mjs` (SPEC-02 W21, SPEC-25 W12): trailingSlash export layout, a path traversal guard,
 * and the 404 page of the locale the missing address belongs to (`/es/nope/` -> `<out>/es/404.html`, else `<out>/404.html`).
 */
import fs from 'node:fs';
import path from 'node:path';

/** Locale prefixes of the assembled full-site output (English lives at the root). */
export const LOCALE_PREFIXES = ['uk', 'es', 'fr'];

/** @param {string} outDir @param {string} urlPath @returns {string | null} an existing file under `outDir`, else null */
export function resolveFile(outDir, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const base = path.resolve(outDir);
  const candidates = decoded.endsWith('/') ? [path.join(decoded, 'index.html')] : [decoded, path.join(decoded, 'index.html')];
  for (const c of candidates) {
    const full = path.resolve(base, '.' + path.sep + c);
    if (full !== base && !full.startsWith(base + path.sep)) return null;
    try {
      if (fs.statSync(full).isFile()) return full;
    } catch {
      /* try next */
    }
  }
  return null;
}

/**
 * The 404 page for a missing address: `<outDir>/<locale>/404.html` when the first segment is a locale prefix and the file
 * exists, else `<outDir>/404.html`, else null. Never leaves `outDir`.
 * @param {string} outDir @param {string} urlPath @returns {string | null}
 */
export function resolveNotFound(outDir, urlPath) {
  const first = /^\/([^/]+)(?:\/|$)/.exec(urlPath)?.[1];
  const names = first && LOCALE_PREFIXES.includes(first) ? [`${first}/404.html`, '404.html'] : ['404.html'];
  const base = path.resolve(outDir);
  for (const n of names) {
    const full = path.join(base, n);
    try {
      if (full.startsWith(base + path.sep) && fs.statSync(full).isFile()) return full;
    } catch {
      /* next */
    }
  }
  return null;
}
