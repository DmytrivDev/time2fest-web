import { describe, expect, it } from 'vitest';
import { isPassPage, passPage, type FlagKv } from '../../../workers/edge/src/giftHero';

const HTML = '<!DOCTYPE html><html lang="en"><body>pass</body></html>';
const kv = (v: string | null): FlagKv => ({ get: async () => v });
const page = async (flag: FlagKv | undefined, init: RequestInit = {}) => {
  let seen: Request | undefined;
  const res = await passPage(new Request('https://time2fest.com/pass/', init), flag, async (r) => {
    seen = r;
    return new Response(HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', ETag: '"1"', 'X-Frame-Options': 'SAMEORIGIN' } });
  });
  return { res, seen: seen!, text: await res.text() };
};

describe('gift first screen switch', () => {
  it('matches only the pass page of each language', () => {
    const at = (p: string, method = 'GET') => isPassPage(new Request(`https://time2fest.com${p}`, { method }), new URL(`https://time2fest.com${p}`));
    for (const p of ['/pass/', '/uk/pass/', '/es/pass/', '/fr/pass/', '/pass/?utm_source=meta&fbclid=x']) expect(at(p)).toBe(true);
    for (const p of ['/', '/passport/', '/pass/x/', '/de/pass/']) expect(at(p)).toBe(false);
    expect(at('/pass/', 'POST')).toBe(false);
  });

  it('is on without a value, without KV and when KV fails', async () => {
    const broken: FlagKv = { get: async () => Promise.reject(new Error('down')) };
    for (const f of [kv(null), kv('on'), undefined, broken]) expect((await page(f)).text).toBe(HTML);
  });

  it('off marks the page, drops validators and keeps security headers', async () => {
    const { res, seen, text } = await page(kv('off'), { headers: { 'If-None-Match': '"1"' } });
    expect(text).toContain('<html data-gift-hero="off" lang="en">');
    expect(seen.headers.has('If-None-Match')).toBe(false);
    expect(res.headers.has('ETag')).toBe(false);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
  });
});
