// Знеособлений лічильник воронки реклами (2026-12-22): `POST /api/step` з тілом `c=<кампанія>&a=<оголошення>&s=<крок>`
// (text/plain, `lib/analytics/funnel.ts`) → одна точка у Workers Analytics Engine (`env.FUNNEL`, датасет `t2f_funnel`):
// blobs [кампанія, оголошення, крок], doubles [1], index — кампанія. Година — з часу точки (`toStartOfHour(timestamp)`).
// Нічого іншого не пишемо: ні IP (для кроків ігор лише порівнюємо з адресами команди з KV), ні user agent, ні країни, ні ідентифікаторів. Звіт — `dashboard/tools/funnel.mjs`.
// Відкидаємо (відповідь та сама — 204): не POST, чужий сайт, автоматичні клієнти й перевірки посилань (за user agent,
// який лише читаємо), криві значення. Без прив'язки FUNNEL (локально, тести) — 204 без запису.

import type { StateKv } from './siteState';

export interface FunnelDataset {
  writeDataPoint(p: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void;
}

export interface FunnelHit {
  campaign: string;
  content: string;
  step: string;
}

export const FUNNEL_PATH = '/api/step';
/** Кроки ігор: `play` - перша гра у вкладці, `play-<гра>` - кожен початок. */
export const PLAY_STEPS = ['play', 'play-scene', 'play-order', 'play-temperature', 'play-weather'];
/** Завершене «Поділитись» (сторінка «Статистика» власника, 2026-12-30): маршрутом, пасом, іншим. */
export const SHARE_STEPS = ['share-route', 'share-pass', 'share-other'];
export const STEPS = ['entry', 'perks', 'cta', 'signin', 'checkout', 'paid', ...PLAY_STEPS, ...SHARE_STEPS];
/** Ключ KV `SITE_STATE`: адреси команди через пробіл (IPv6 - перші 4 групи); їхні ігри не рахуємо. У коді й журналах їх немає. */
export const OWN_NETS_KEY = 'own-nets';
const VALUE = /^[A-Za-z0-9_-]{1,48}$/;
export const BOT = /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-external|headless|lighthouse|preview|python|curl|wget|okhttp|axios|node-fetch|go-http|java\//i;
const MAX_BODY = 256;

function noContent(): Response {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

/** `c`/`a`/`s` з тіла; `-` — «без мітки». Кривий запит — `null`. */
export function parseFunnelBody(text: unknown): FunnelHit | null {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_BODY) return null;
  const q = new URLSearchParams(text);
  const c = q.get('c');
  const a = q.get('a');
  const s = q.get('s');
  if (!s || !STEPS.includes(s)) return null;
  const ok = (v: string | null): v is string => v === '-' || (typeof v === 'string' && VALUE.test(v));
  if (!ok(c) || !ok(a)) return null;
  // Оголошення без кампанії не буває.
  if (c === '-' && a !== '-') return null;
  return { campaign: c, content: a, step: s };
}

/** IPv4 - як є; IPv6 - мережа /64 (перші 4 групи), бо кожен пристрій удома має свою адресу. */
export function netOf(ip: string): string {
  const s = ip.trim().toLowerCase();
  if (!s.includes(':')) return s;
  const [head = '', tail] = s.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const all = tail === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}

/** Адреси команди з KV (копія на краю живе 5 хв). */
export const readOwnNets = async (kv: StateKv | undefined): Promise<string[]> =>
  ((await kv?.get(OWN_NETS_KEY, { cacheTtl: 300 })) ?? '').split(/\s+/).filter(Boolean);

async function isOwn(request: Request, kv: StateKv | undefined): Promise<boolean> {
  const ip = request.headers.get('cf-connecting-ip');
  if (!ip || !kv) return false;
  try {
    return (await readOwnNets(kv)).includes(netOf(ip));
  } catch {
    return false;
  }
}

/** Запит із нашої ж сторінки й від браузера людини (наскільки видно без збереження чого-небудь). */
export function looksHuman(request: Request, url: URL): boolean {
  const ua = request.headers.get('user-agent') ?? '';
  if (!ua || BOT.test(ua)) return false;
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return false;
  if (!site && !origin) return false;
  return true;
}

export async function funnel(
  request: Request,
  env: { FUNNEL?: FunnelDataset; SITE_STATE?: StateKv },
  url: URL,
  onShare?: (step: string) => void,
): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } });
  if (!looksHuman(request, url)) return noContent();
  const len = Number(request.headers.get('content-length') ?? '0');
  if (len > MAX_BODY) return noContent();
  let text: string;
  try {
    text = await request.text();
  } catch {
    return noContent();
  }
  const hit = parseFunnelBody(text);
  if (!hit) return noContent();
  const share = SHARE_STEPS.includes(hit.step);
  if ((share || PLAY_STEPS.includes(hit.step)) && (await isOwn(request, env.SITE_STATE))) return noContent();
  if (share) onShare?.(hit.step);
  if (!env.FUNNEL) return noContent();
  try {
    env.FUNNEL.writeDataPoint({ blobs: [hit.campaign, hit.content, hit.step], doubles: [1], indexes: [hit.campaign] });
  } catch {
    /* лічильник не ламає сайт */
  }
  return noContent();
}
