// Лічильник воронки реклами (2026-12-22): `POST /api/step` у Worker'і передстарту пише лише кампанію, оголошення й крок.
import { describe, expect, it } from 'vitest';
import { funnel, parseFunnelBody, type FunnelDataset } from '../../../workers/prelaunch/src/funnel';

const worker = { fetch: (r: Request, e: { FUNNEL?: FunnelDataset }) => funnel(r, e, new URL(r.url)) };

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';

function req(body: string, headers: Record<string, string> = {}, method = 'POST') {
  return new Request('https://time2fest.com/api/step', {
    method,
    body: method === 'POST' ? body : undefined,
    headers: { 'user-agent': UA, 'sec-fetch-site': 'same-origin', origin: 'https://time2fest.com', 'content-type': 'text/plain', ...headers },
  });
}

function env() {
  const points: unknown[] = [];
  return { points, env: { FUNNEL: { writeDataPoint: (p: unknown) => void points.push(p) } } };
}

describe('funnel counter route', () => {
  it('writes campaign, content and step only, answers 204 no-store', async () => {
    const { points, env: e } = env();
    const res = await worker.fetch(req('c=nye27-gift&a=gift-short&s=entry'), e);
    expect(res.status).toBe(204);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(points).toEqual([{ blobs: ['nye27-gift', 'gift-short', 'entry'], doubles: [1], indexes: ['nye27-gift'] }]);
  });

  it('counts unmarked steps as "-"', async () => {
    const { points, env: e } = env();
    await worker.fetch(req('c=-&a=-&s=cta'), e);
    expect(points).toEqual([{ blobs: ['-', '-', 'cta'], doubles: [1], indexes: ['-'] }]);
  });

  it('drops bots, link checks, other sites and bad values with the same 204', async () => {
    const { points, env: e } = env();
    const cases = [
      req('c=x&a=y&s=entry', { 'user-agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)' }),
      req('c=x&a=y&s=entry', { 'user-agent': 'meta-externalagent/1.1' }),
      req('c=x&a=y&s=entry', { 'user-agent': 'Mozilla/5.0 HeadlessChrome/131.0' }),
      req('c=x&a=y&s=entry', { 'user-agent': '' }),
      req('c=x&a=y&s=entry', { 'sec-fetch-site': 'cross-site' }),
      req('c=x&a=y&s=entry', { origin: 'https://evil.example' }),
      req('c=x&a=y&s=nope'),
      req('c=x y&a=y&s=entry'),
      req(`c=${'a'.repeat(49)}&a=y&s=entry`),
      req('c=-&a=y&s=entry'),
      req(`c=x&a=y&s=entry&pad=${'z'.repeat(300)}`),
    ];
    for (const r of cases) expect((await worker.fetch(r, e)).status).toBe(204);
    expect(points).toEqual([]);
  });

  it('requires POST and works without the dataset binding', async () => {
    const { env: e } = env();
    expect((await worker.fetch(req('', {}, 'GET'), e)).status).toBe(405);
    expect((await worker.fetch(req('c=x&a=y&s=entry'), {})).status).toBe(204);
  });

  it('parses only known steps and safe values', () => {
    expect(parseFunnelBody('c=nye27-gift&a=gift-short-home&s=paid')).toEqual({ campaign: 'nye27-gift', content: 'gift-short-home', step: 'paid' });
    expect(parseFunnelBody('c=a.b&a=y&s=entry')).toBeNull();
    expect(parseFunnelBody('')).toBeNull();
    expect(parseFunnelBody(42)).toBeNull();
  });
});
