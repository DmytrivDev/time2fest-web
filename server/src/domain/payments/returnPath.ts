/**
 * `returnPath` of a checkout start (SPEC-17 AC-8, [А4]), ring 1 — pure. Only a path on the site's own origin is kept:
 * a single leading `/`, no `//`, no `\`, no scheme, no control characters (raw or percent-decoded), at most 512
 * characters. Anything else becomes `/`.
 */
const MAX = 512;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function decodedOnce(path: string): string | null {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}

export function safeReturnPath(path: unknown): string {
  if (typeof path !== 'string' || path.length === 0 || path.length > MAX) return '/';
  if (!path.startsWith('/')) return '/';
  const decoded = decodedOnce(path);
  if (decoded === null) return '/';
  for (const p of [path, decoded]) {
    // A leading `/` already rules out a scheme; `//host` and `/\host` are protocol-relative in browsers.
    if (!p.startsWith('/') || p.startsWith('//') || p.includes('\\') || CONTROL.test(p)) return '/';
  }
  return path;
}
