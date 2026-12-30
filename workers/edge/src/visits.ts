// Відвідування сайту для сторінки «Статистика» власника (рішення 2026-12-30), без cookies і без запису на пристрій. Відвідування -
// це запит HTML-сторінки, який край і так обслуговує; рахуємо його ПІСЛЯ відповіді (`waitUntil`).
//
// Унікальні: SHA-256(сіль доби | мережа | user agent) одразу стискається до пари «комірка, ранг» HyperLogLog (`workers/stats/src/hll.ts`).
// Адреса, user agent і сама сума не виходять з цієї функції: ні в базу, ні в журнал, ні в лічильник. Сіль - одна на добу,
// випадкова, після доби її немає ніде. Браузер із «Global Privacy Control» чи «Do Not Track» - лише відвідування, без суми.
//
// Ізолят збирає цифри у пам'яті й раз на 10-25 с віддає одним запитом у лічильник `t2f-stats` (Durable Object). Раз на хвилину cron
// переносить підсумки на сервер. Будь-який збій тут тихий: сайт його не помічає.
import type { EdgeEnv } from './env';
import { BOT, netOf, readOwnNets } from './funnel';
import { runOriginCheck } from './originCheck';
import { EDGE_NOW_HEADER } from './proxy';
import { shareOnce, type Slots } from './shareOnce';
import { isStatefulPath } from './siteState';
import { kyivDay } from '../../stats/src/day';
import { hllSlot } from '../../stats/src/hll';
import type { AddAnswer, AddBody, SaltAnswer, TakeAnswer } from '../../stats/src/protocol';

/** Підмножина прив'язки Durable Object. */
export interface StatsNamespace {
  idFromName(name: string): unknown;
  get(id: never): { fetch(url: string, init?: RequestInit): Promise<Response> };
}

type StatsEnv = Pick<EdgeEnv, 'STATS' | 'SITE_STATE' | 'ORIGIN_URL' | 'T2F_EDGE_SECRET'>;

export const INGEST_PATH = '/api/site-stats/ingest';
export const SIGN_HEADER = 'x-t2f-stats-sign';
/** Вимкнений облік ізолят перепитує раз на 5 хвилин. */
const OFF_MS = 300_000;
const OWN_NETS_MS = 300_000;
const SALT_BUDGET_MS = 3_000;
const PUMP_TIMEOUT_MS = 10_000;

/** Мережі великих дата-центрів: звідти ходять перевірки й роботи, а не глядачі. */
const HOSTING_ASN = new Set([
  16509, 14618, 15169, 396982, 8075, 14061, 24940, 16276, 63949, 45102, 132203, 45090, 136907, 31898, 20473, 51167, 32934,
]);

/** Чи це людина, що відкрила сторінку. Переходи всередині сайту сторінку не перезапитують, тож окремо не рахуються. */
export function isVisit(req: Request, url: URL, res: Pick<Response, 'status' | 'headers'>): boolean {
  if (req.method !== 'GET' || (res.status !== 200 && res.status !== 304)) return false;
  if (!isStatefulPath(url.pathname) || url.pathname.startsWith('/api/') || url.pathname.endsWith('.txt')) return false;
  if (res.status === 200 && !(res.headers.get('content-type') ?? '').includes('text/html')) return false;
  const h = req.headers;
  if (/prefetch|prerender/i.test(`${h.get('sec-purpose') ?? ''} ${h.get('purpose') ?? ''}`)) return false;
  const ua = h.get('user-agent') ?? '';
  if (!ua.startsWith('Mozilla/') || BOT.test(ua)) return false;
  const dest = h.get('sec-fetch-dest');
  // Старі Safari заголовків `Sec-Fetch-*` не шлють: тоді дивимось на `Accept`.
  if (dest ? dest !== 'document' : !(h.get('accept') ?? '').includes('text/html')) return false;
  const asn = (req as { cf?: { asn?: number } }).cf?.asn;
  return asn === undefined || !HOSTING_ASN.has(asn);
}

// ---- Пам'ять ізоляту: лише значення, не проміси (див. `shareOnce.ts`).

interface CountryTally {
  v: number;
  regs: Map<number, number>;
}
interface DayTally {
  minutes: Record<string, number>;
  countries: Map<string, CountryTally>;
  steps: Record<string, number>;
}

let days = new Map<string, DayTally>();
let salt: { day: string; value: string } | null = null;
const saltSlots: Slots<string | null> = new Map();
let ownNets: { list: string[]; readAt: number } | null = null;
let offUntil = 0;
let delayMs = 10_000;
/** Коли чийсь фоновий запит віддасть зібране; минуло - наступне відвідування береться саме. */
let flushAt = 0;

/** Лише для тестів. */
export function resetVisitsMemory(): void {
  days = new Map();
  salt = null;
  saltSlots.clear();
  ownNets = null;
  offUntil = 0;
  delayMs = 10_000;
  flushAt = 0;
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const call = (env: StatsEnv, path: string, init?: RequestInit): Promise<Response> => {
  const ns = env.STATS!;
  return ns.get(ns.idFromName('site') as never).fetch(`https://stats${path}`, init);
};

function tallyOf(day: string): DayTally {
  let t = days.get(day);
  if (!t) days.set(day, (t = { minutes: {}, countries: new Map(), steps: {} }));
  return t;
}

async function isTeam(ip: string, env: StatsEnv, now: number): Promise<boolean> {
  if (!ownNets || now - ownNets.readAt > OWN_NETS_MS) {
    ownNets = { list: await readOwnNets(env.SITE_STATE), readAt: now };
  }
  return ownNets.list.includes(netOf(ip));
}

/** Сіль доби; `null` - облік вимкнено або лічильник не відповів. */
async function saltOf(day: string, env: StatsEnv): Promise<string | null> {
  if (salt?.day === day) return salt.value;
  return shareOnce(saltSlots, day, SALT_BUDGET_MS, async () => {
    try {
      const got = (await (await call(env, '/salt')).json()) as SaltAnswer;
      if ('off' in got) {
        offUntil = Date.now() + OFF_MS;
        if (got.pump) await carry(env);
        return null;
      }
      salt = { day, value: got.salt };
      return got.salt;
    } catch {
      return null;
    }
  });
}

/** Одне відвідування: додати до цифр ізоляту й, якщо час, віддати їх. Ніколи не кидає. */
export async function countVisit(req: Request, env: StatsEnv): Promise<void> {
  try {
    const now = Date.now();
    if (now < offUntil) return;
    const ip = req.headers.get('cf-connecting-ip') ?? '';
    if (await isTeam(ip, env, now)) return;
    const day = kyivDay(now);
    const objects = req.headers.get('sec-gpc') === '1' || req.headers.get('dnt') === '1';
    let slot: [number, number] | null = null;
    if (!objects && ip) {
      const value = await saltOf(day, env);
      if (value) {
        const text = `${value}|${netOf(ip)}|${req.headers.get('user-agent') ?? ''}`;
        slot = hllSlot(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
      }
      if (Date.now() < offUntil) return;
    }
    const raw = (req as { cf?: { country?: string } }).cf?.country ?? '';
    const country = /^[A-Z]{2}$/.test(raw) ? raw : 'XX';
    const t = tallyOf(day);
    const minute = String(Math.floor(now / 60_000));
    t.minutes[minute] = (t.minutes[minute] ?? 0) + 1;
    let c = t.countries.get(country);
    if (!c) t.countries.set(country, (c = { v: 0, regs: new Map() }));
    c.v += 1;
    if (slot && slot[1] > (c.regs.get(slot[0]) ?? 0)) c.regs.set(slot[0], slot[1]);
    await deliver(env, now);
  } catch {
    /* лічильник не ламає сайт */
  }
}

/** Завершене «Поділитись» (`share-*`, вже перевірене в `funnel.ts`). Ніколи не кидає. */
export async function countShare(env: StatsEnv, step: string): Promise<void> {
  try {
    const now = Date.now();
    if (!env.STATS || now < offUntil) return;
    const { steps } = tallyOf(kyivDay(now));
    steps[step] = (steps[step] ?? 0) + 1;
    await deliver(env, now);
  } catch {
    /* лічильник не ламає сайт */
  }
}

async function deliver(env: StatsEnv, now: number): Promise<void> {
  let pump = false;
  if (now < flushAt) return;
  flushAt = now + delayMs + 1_000;
  await pause(delayMs);
  flushAt = 0;
  const batch = days;
  days = new Map();
  for (const [day, t] of batch) {
    const countries: AddBody['countries'] = {};
    for (const [c, x] of t.countries) countries[c] = { v: x.v, r: [...x.regs].flat() };
    const body: AddBody = { day, minutes: t.minutes, countries, steps: t.steps };
    const answer = (await (await call(env, '/add', { method: 'POST', body: JSON.stringify(body) })).json()) as AddAnswer;
    if (answer.off) offUntil = Date.now() + OFF_MS;
    if (answer.delayMs >= 1_000 && answer.delayMs <= 25_000) delayMs = answer.delayMs;
    pump ||= answer.pump === true;
  }
  if (pump) await carry(env);
}

// ---- Підсумки лічильника - на сервер. Несе їх фоновий запит відвідувача, коли лічильник скаже (`pump`), а не cron: запит cron-а до
// `o.*` проходить фаєрвол зони, і правило «block direct access to tunnel hosts» відповідає йому 403.

/** Підпис тіла секретом краю: чужий запит на цю адресу край теж переслав би, але підписати його не може. */
export async function signStats(secret: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sum = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`site-stats\n${body}`)));
  return [...sum].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface PumpDeps {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  log: (line: string) => void;
}

const PUMP_DEPS: PumpDeps = { fetch: (input, init) => fetch(input, init), now: Date.now, log: (line) => console.log(line) };

/** Що робить фоновий запит на прохання лічильника: несе суми й раз на хвилину питає сервер, чи він живий (та сама причина: з cron-а
 * запит до `o.*` не проходить фаєрвол, і тривога «сервер упав» бачила б лише 403). */
async function carry(env: StatsEnv): Promise<void> {
  await Promise.all([
    pumpStats(env, PUMP_DEPS),
    runOriginCheck(env as EdgeEnv, { ...PUMP_DEPS, everyMs: 50_000 }).catch(() => console.log('origin-check: failed')),
  ]);
}

/** Ніколи не кидає; недоставлене піде наступного разу, бо це підсумки доби, а не різниця. */
export async function pumpStats(env: StatsEnv, deps: PumpDeps): Promise<void> {
  const secret = env.T2F_EDGE_SECRET;
  if (!env.STATS || !env.ORIGIN_URL || !secret) return;
  try {
    const taken = await (await call(env, '/take')).text();
    const res = await deps.fetch(new URL(env.ORIGIN_URL).origin + INGEST_PATH, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-t2f-edge': secret,
        'x-t2f-client': ';',
        [EDGE_NOW_HEADER]: String(Math.trunc(deps.now())),
        [SIGN_HEADER]: await signStats(secret, taken),
      },
      body: taken,
      redirect: 'manual',
      signal: AbortSignal.timeout(PUMP_TIMEOUT_MS),
    });
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => undefined);
      deps.log(`site-stats: origin ${res.status}`);
      return;
    }
    // Вимикач - один, у базі сервера; лічильник його лише повторює.
    const answer = (await res.json()) as { ok?: boolean; value?: { enabled?: unknown } };
    const want = answer.value?.enabled;
    if (typeof want === 'boolean' && want !== (JSON.parse(taken) as TakeAnswer).enabled) {
      await call(env, '/enabled', { method: 'POST', body: want ? '1' : '0' });
    }
  } catch {
    deps.log('site-stats: failed');
  }
}
