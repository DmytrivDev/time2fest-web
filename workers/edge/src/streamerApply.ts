// Заявка на Streamer Pass зі сторінки `/apply/` (рішення власника 2026-12-26): `POST /api/streamers/apply` обробляє край, на
// сервер запит не йде. Зберігаємо у приватному R2 (`opsBucketOf`: production - `time2fest-prod-ops`, дзеркало - свій), тож ні
// міграції бази, ні нової версії сервера не треба. Пас тут не видається ніколи: код створює власник на панелі.
// - Повтор (той самий канал чи пошта) дає ту саму відповідь, нового запису немає: дописуємо в `also` наявної заявки.
// - Проти сміття: лише зі своєї сторінки, приховане поле, 20 спроб на адресу за добу UTC, не більше 1000 заявок разом.
// - IP не зберігаємо: лише добовий відбиток (HMAC із датою), який крон прибирає після півночі UTC. У журнали нічого не йде.
import { APPLY_ALSO_MAX, APPLY_KEEP_DAYS, APPLY_KEYS, APPLY_LOCALES, APPLY_TRAP, applyChannelKey, checkApply, cleanApplyUtm, type StoredApplication } from '../../../packages/contracts/src/streamerApply';
import { opsBucketOf, type EdgeEnv } from './env';
import { unavailable } from './responses';

export { APPLY_PATH } from '../../../packages/contracts/src/streamerApply';
/** З запасом: мобільні мережі ховають за однією адресою багатьох людей. */
export const APPLY_PER_DAY = 20;
export const APPLY_TOTAL_MAX = 1_000;
const MAX_BODY = 4_096;
const DAY_MS = 86_400_000;

/** Що саме край бере від прив'язки R2 (умовний запис і перелік). */
export interface ApplyBucket {
  get(key: string): Promise<{ text(): Promise<string>; etag: string } | null>;
  /** `null` - умова не виконалась, нічого не записано. */
  put(key: string, value: string, options?: { onlyIf?: Headers | { etagMatches: string }; customMetadata?: Record<string, string>; httpMetadata?: { contentType: string } }): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  list(options: { prefix: string; limit?: number; cursor?: string; include?: string[] }): Promise<{
    objects: { key: string; uploaded: Date; customMetadata?: Record<string, string> }[];
    truncated: boolean;
    cursor?: string;
  }>;
}
interface Store {
  bucket: ApplyBucket;
  prefix: string;
}

export function applyStoreOf(env: EdgeEnv): Store | null {
  const ops = opsBucketOf(env);
  const bucket = ops?.bucket as unknown as Partial<ApplyBucket> | undefined;
  return ops && typeof bucket?.list === 'function' && typeof bucket.delete === 'function' ? { bucket: bucket as ApplyBucket, prefix: ops.prefix } : null;
}

const reply = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
const refuse = (status: number, code: string, more: object = {}): Response => reply(status, { ok: false, error: { code, ...more } });
const accepted = (): Response => reply(200, { ok: true, value: { status: 'received' } });

const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async (s: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

/** Адреса, за якою рахуємо спроби: IPv6 - мережа /64, як на сервері. */
export function addressOf(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.toLowerCase().split('::');
  const left = head === '' ? [] : head.split(':');
  const right = tail === undefined || tail === '' ? [] : tail.split(':');
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}

async function fingerprint(secret: string, day: string, ip: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(`streamer-apply:${day}:${addressOf(ip)}`))).slice(0, 32);
}

const absent = () => new Headers({ 'If-None-Match': '*' });

/** Ще одна спроба за сьогодні; `false` - ліміт. Одночасні запити не перестрибують його: запис лише поверх прочитаного. */
async function admit({ bucket, prefix }: Store, day: string, who: string): Promise<boolean> {
  const key = `${prefix}${APPLY_KEYS.ip}${day}/${who}`;
  for (let i = 0; i < 4; i += 1) {
    const cur = await bucket.get(key);
    const n = cur ? Number(await cur.text()) || 0 : 0;
    if (n >= APPLY_PER_DAY) return false;
    if ((await bucket.put(key, String(n + 1), { onlyIf: cur ? { etagMatches: cur.etag } : absent() })) !== null) return true;
  }
  return false;
}

const optionsOf = (at: number) => ({ customMetadata: { at: String(at) }, httpMetadata: { contentType: 'application/json' } });

/** Повтор: дописати інше з нової заявки до наявної. `false` - заявки вже немає. */
async function remember({ bucket, prefix }: Store, id: string, next: StoredApplication): Promise<boolean> {
  const key = `${prefix}${APPLY_KEYS.app}${id}.json`;
  for (let i = 0; i < 3; i += 1) {
    const cur = await bucket.get(key);
    if (!cur) return false;
    const app = JSON.parse(await cur.text()) as StoredApplication;
    const { channelUrl, platform, name, channelName, email, at, utm } = next;
    const known = [app, ...(app.also ?? [])].some((a) => a.channelUrl === channelUrl && a.email === email);
    if (known || (app.also?.length ?? 0) >= APPLY_ALSO_MAX) return true;
    const value = JSON.stringify({ ...app, also: [...(app.also ?? []), { at, channelUrl, platform, name, channelName, email, ...(utm ? { utm } : {}) }] });
    if ((await bucket.put(key, value, { ...optionsOf(app.at), onlyIf: { etagMatches: cur.etag } })) !== null) return true;
  }
  return true;
}

async function save(store: Store, app: StoredApplication): Promise<boolean> {
  const { bucket, prefix } = store;
  const mailKey = `${prefix}${APPLY_KEYS.mail}${await sha256(app.email)}`;
  const mark = await bucket.get(mailKey);
  if (mark && (await remember(store, await mark.text(), app))) return true;
  if ((await bucket.list({ prefix: `${prefix}${APPLY_KEYS.app}`, limit: APPLY_TOTAL_MAX })).objects.length >= APPLY_TOTAL_MAX) return false;
  const created = await bucket.put(`${prefix}${APPLY_KEYS.app}${app.id}.json`, JSON.stringify(app), { ...optionsOf(app.at), onlyIf: absent() });
  if (created === null) await remember(store, app.id, app);
  await bucket.put(mailKey, app.id);
  return true;
}

export async function streamerApply(req: Request, env: EdgeEnv, url: URL, now: number): Promise<Response> {
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } });
  if (req.headers.get('origin') !== url.origin) return refuse(403, 'forbidden');
  if (!/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) return refuse(415, 'validation');
  if (Number(req.headers.get('content-length') ?? '0') > MAX_BODY) return refuse(413, 'validation');
  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    const parsed: unknown = text.length > MAX_BODY ? null : JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return refuse(400, 'validation');
    body = parsed as Record<string, unknown>;
  } catch {
    return refuse(400, 'validation');
  }
  // Приховане поле заповнив скрипт: відповідь як завжди, запису немає.
  if (typeof body[APPLY_TRAP] === 'string' && body[APPLY_TRAP] !== '') return accepted();
  const checked = checkApply(body);
  if (!checked.ok) return refuse(400, 'validation', { reason: Object.keys(checked.errors)[0] });
  const store = applyStoreOf(env);
  if (!store || !env.T2F_EDGE_SECRET) return unavailable();
  try {
    const day = new Date(now).toISOString().slice(0, 10);
    const who = await fingerprint(env.T2F_EDGE_SECRET, day, req.headers.get('cf-connecting-ip') ?? '');
    if (!(await admit(store, day, who))) return refuse(429, 'rate_limited');
    const id = (await sha256(applyChannelKey(checked.value.channelUrl))).slice(0, 32);
    const locale = APPLY_LOCALES.find((l) => l === body.locale) ?? 'en';
    const utm = cleanApplyUtm(body.utm);
    return (await save(store, { id, at: now, locale, ...(utm ? { utm } : {}), ...checked.value })) ? accepted() : refuse(429, 'rate_limited');
  } catch {
    return unavailable();
  }
}

/** Крон, раз на годину о :01: відбитки минулих діб і заявки, старші за `APPLY_KEEP_DAYS` (разом із позначкою пошти й рішенням). */
export const isPurgeMinute = (now: number): boolean => new Date(now).getUTCMinutes() === 1;

/** Заявку переписав сервер (стирання даних одного з двох заявників): дати в метаданих немає, вона всередині. */
async function atOf(bucket: ApplyBucket, o: { key: string }): Promise<number> {
  if (!o.key.includes(`/${APPLY_KEYS.app}`)) return 0;
  const cur = await bucket.get(o.key);
  return cur ? Number((JSON.parse(await cur.text()) as Partial<StoredApplication>).at) || 0 : 0;
}

export async function purgeApplications(env: EdgeEnv, now: number): Promise<number> {
  const store = applyStoreOf(env);
  if (!store) return 0;
  const { bucket, prefix } = store;
  const today = `${prefix}${APPLY_KEYS.ip}${new Date(now).toISOString().slice(0, 10)}/`;
  const before = now - APPLY_KEEP_DAYS * DAY_MS;
  const due: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: `${prefix}streamer-apply/`, include: ['customMetadata'], ...(cursor ? { cursor } : {}) });
    for (const o of page.objects) {
      if (o.key.startsWith(`${prefix}${APPLY_KEYS.ip}`)) {
        if (!o.key.startsWith(today)) due.push(o.key);
        continue;
      }
      if ((Number(o.customMetadata?.at) || (await atOf(bucket, o)) || o.uploaded.getTime()) >= before) continue;
      due.push(o.key);
      const id = o.key.startsWith(`${prefix}${APPLY_KEYS.app}`) ? o.key.slice(prefix.length + APPLY_KEYS.app.length) : null;
      if (id) due.push(`${prefix}${APPLY_KEYS.decision}${id}`);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const keys = [...new Set(due)];
  for (let i = 0; i < keys.length; i += 1_000) await bucket.delete(keys.slice(i, i + 1_000));
  return keys.length;
}
