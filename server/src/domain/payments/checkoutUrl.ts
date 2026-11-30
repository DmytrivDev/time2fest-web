/**
 * SPEC-17 S17-03: where a buyer may be sent to pay. A `checkout_url` from Creem is accepted only on `https:` at
 * `creem.io` or a subdomain of it; the fake Creem's loopback page only when the client itself talks to a loopback
 * base (the `test` class: `CREEM_API_BASE` / the doors' fake base are loopback-only there). Pure.
 */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLoopbackOrigin(raw: string): boolean {
  try {
    return LOOPBACK.has(new URL(raw).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isAllowedCheckoutUrl(raw: string, allowLoopback: boolean): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.username !== '' || url.password !== '') return false;
  const host = url.hostname.toLowerCase();
  if (url.protocol === 'https:' && (host === 'creem.io' || host.endsWith('.creem.io'))) return true;
  return allowLoopback && (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK.has(host);
}
