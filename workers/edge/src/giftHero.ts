/**
 * Вимикач першого екрана подарунка `/pass/#gift` (рішення власника 2026-12-22): ключ KV `gift-hero` у просторі `SITE_STATE`.
 * `off` — сторінка паса віддається з `<html data-gift-hero="off">`, і сайт показує звичайну сторінку паса; секція подарунка й
 * купівля в подарунок працюють далі. Немає ключа, інше значення чи збій KV — екран увімкнено. Команда — `scripts/site/gift-hero.mjs`,
 * без нової збірки й викладення; діє за ~1 хв. Один файл на Worker сайту й на Worker пакета (дзеркало).
 */
export interface FlagKv {
  get(key: string, options?: { cacheTtl?: number }): Promise<string | null>;
}
export const GIFT_HERO_KEY = 'gift-hero';
const PASS = /^\/(?:(?:uk|es|fr|en)\/)?pass\/$/;

export const isPassPage = (req: Request, url: URL): boolean => (req.method === 'GET' || req.method === 'HEAD') && PASS.test(url.pathname);

async function heroOff(kv: FlagKv | undefined): Promise<boolean> {
  if (!kv) return false;
  try {
    return (await kv.get(GIFT_HERO_KEY, { cacheTtl: 60 })) === 'off';
  } catch {
    return false;
  }
}

/** Сторінка паса з урахуванням вимикача; `serve` віддає її як завжди. */
export async function passPage(req: Request, kv: FlagKv | undefined, serve: (req: Request) => Promise<Response>): Promise<Response> {
  if (!(await heroOff(kv))) return serve(req);
  // Без умовних заголовків: інакше 304 лишив би в браузері сторінку з увімкненим екраном.
  const plain = new Headers(req.headers);
  plain.delete('If-None-Match');
  plain.delete('If-Modified-Since');
  const res = await serve(new Request(req.url, { method: req.method, headers: plain }));
  if (res.status !== 200 || !(res.headers.get('Content-Type') ?? '').includes('text/html')) return res;
  const headers = new Headers(res.headers);
  for (const h of ['ETag', 'Last-Modified', 'Content-Length', 'Content-Encoding']) headers.delete(h);
  headers.set('Cache-Control', 'no-store');
  if (req.method === 'HEAD') return new Response(null, { status: 200, headers });
  return new Response((await res.text()).replace(/<html(?=[\s>])/, '<html data-gift-hero="off"'), { status: 200, headers });
}
