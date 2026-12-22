// Знеособлений лічильник воронки реклами (2026-12-22): `POST /api/step` з тілом `c=<кампанія>&a=<оголошення>&s=<крок>`
// (text/plain, `lib/analytics/funnel.ts`) → одна точка у Workers Analytics Engine (`env.FUNNEL`, датасет `t2f_funnel`):
// blobs [кампанія, оголошення, крок], doubles [1], index — кампанія. Година — з часу точки (`toStartOfHour(timestamp)`).
// Нічого іншого не пишемо: ні IP, ні user agent, ні країни, ні ідентифікаторів. Звіт — `dashboard/tools/funnel.mjs`.
// Відкидаємо (відповідь та сама — 204): не POST, чужий сайт, автоматичні клієнти й перевірки посилань (за user agent,
// який лише читаємо), криві значення. Без прив'язки FUNNEL (локально, тести) — 204 без запису.

export interface FunnelDataset {
  writeDataPoint(p: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void;
}

export interface FunnelHit {
  campaign: string;
  content: string;
  step: string;
}

export const FUNNEL_PATH = '/api/step';
export const STEPS = ['entry', 'perks', 'cta', 'signin', 'checkout', 'paid'];
const VALUE = /^[A-Za-z0-9_-]{1,48}$/;
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-external|headless|lighthouse|preview|python|curl|wget|okhttp|axios|node-fetch|go-http|java\//i;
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

export async function funnel(request: Request, env: { FUNNEL?: FunnelDataset }, url: URL): Promise<Response> {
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
  if (!hit || !env.FUNNEL) return noContent();
  try {
    env.FUNNEL.writeDataPoint({ blobs: [hit.campaign, hit.content, hit.step], doubles: [1], indexes: [hit.campaign] });
  } catch {
    /* лічильник не ламає сайт */
  }
  return noContent();
}
