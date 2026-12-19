// «Поділитися маршрутом» (2026-12-18): Worker віддає сторінку /<мова?>/s/ за коротким посиланням /<мова?>/s/<id>.
import { describe, expect, it } from 'vitest';
import { sharePage, shareRoute } from '../../../workers/prelaunch/src/shareRoute';

describe('share route', () => {
  it('maps /s/<id> to the static page of its language', () => {
    expect(sharePage('/s/k7Qx2aM9pZ')).toEqual({ page: '/s/' });
    expect(sharePage('/uk/s/k7Qx2aM9pZ/')).toEqual({ page: '/uk/s/' });
    expect(sharePage('/fr/s/abcdEFGH')).toEqual({ page: '/fr/s/' });
  });

  it('ignores other paths and bad ids', () => {
    for (const p of ['/s/', '/s/abc', '/s/k7Qx2aM9pZ/x', '/de/s/k7Qx2aM9pZ', '/s/k7Qx-2aM9', '/schedule/']) expect(sharePage(p)).toBeNull();
  });

  it('serves the page HTML with 200 and noindex', async () => {
    const seen: string[] = [];
    const env = {
      ASSETS: {
        fetch: (req: Request) => {
          seen.push(new URL(req.url).pathname);
          return Promise.resolve(new Response('<html>s</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
        },
      },
    };
    const url = new URL('https://time2fest.com/uk/s/k7Qx2aM9pZ');
    const res = await shareRoute(new Request(url), env, url)!;
    expect(seen).toEqual(['/uk/s/']);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(await res.text()).toBe('<html>s</html>');
  });
});
