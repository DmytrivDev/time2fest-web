// t2f-stats: one Durable Object that adds up the visit counts of every edge isolate («Статистика» of the owner's page, 2026-12-30).
// A Worker of its own, without routes: the site's Worker only calls it in the background, so a failure here never reaches a page,
// and the site's Worker keeps its plain version history (no Durable Object migration in it).
//
// Kept: numbers per day and country, HyperLogLog registers of the current and the previous day, visits per minute of the last
// hours. Never kept: addresses, user agents, their hashes. The day's salt lives in memory and in KV with an expiry at the end of
// the Kyiv day - not in this object's storage, which Cloudflare can restore for 30 days.
import { kyivDay, kyivDayEnd } from './day';
import { HLL_M, hllCount } from './hll';
import { ALL, type AddAnswer, type AddBody, type SaltAnswer, type TakeAnswer } from './protocol';

interface Kv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options: { expiration: number }): Promise<void>;
}
interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
}
interface State {
  storage: Storage;
  blockConcurrencyWhile<T>(run: () => Promise<T>): Promise<T>;
}
export interface StatsEnv {
  SITE_STATE?: Kv;
}

interface Row {
  v: number;
  r: Uint8Array;
}

const SALT_KEY = 'stats-salt';
/** Minutes kept for a late delivery to the server. */
const KEEP_MINUTES = 360;
/** The storage API takes at most 128 keys per call. */
const PUT_KEYS = 100;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const COUNTRY = /^[A-Z][A-Z0-9]$/;
const STEP = /^share-[a-z]{1,16}$/;
/** Deliveries per minute → how long isolates collect. A cancelled background task is limited to 30 s, so never longer than 25. */
const delayFor = (perMinute: number): number => (perMinute < 120 ? 10_000 : perMinute < 600 ? 18_000 : 25_000);

/** The totals go to the server at most this often. */
const PUMP_EVERY_MS = 15_000;

const count = (n: unknown, max = 1_000_000): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : 0);

// workerd takes every export of the entry for a handler or a class: nothing else may be exported here.
export class SiteStats {
  private rows = new Map<string, Row>();
  private steps = new Map<string, Record<string, number>>();
  private minutes: Record<string, number> = {};
  private enabled = true;
  private salt: { day: string; value: string } | null = null;
  private saltRead: Promise<string> | null = null;
  private pumpAt = 0;
  private rate = { minute: 0, now: 0, last: 0 };

  constructor(
    private readonly state: State,
    private readonly env: StatsEnv,
  ) {
    void state.blockConcurrencyWhile(async () => {
      this.rows = await state.storage.list<Row>({ prefix: 'd:' });
      this.steps = await state.storage.list<Record<string, number>>({ prefix: 's:' });
      this.minutes = (await state.storage.get<Record<string, number>>('minutes')) ?? {};
      this.enabled = (await state.storage.get<boolean>('enabled')) ?? true;
    });
  }

  async fetch(req: Request): Promise<Response> {
    const now = Date.now();
    switch (new URL(req.url).pathname) {
      case '/salt':
        return Response.json(await this.saltOf(now));
      case '/add':
        return Response.json(await this.add((await req.json()) as AddBody, now));
      case '/take':
        return Response.json(await this.take(now));
      case '/enabled':
        this.enabled = (await req.text()) === '1';
        await this.state.storage.put({ enabled: this.enabled });
        return Response.json({ enabled: this.enabled });
      default:
        return new Response(null, { status: 404 });
    }
  }

  /** One isolate per `PUMP_EVERY_MS` is told to deliver; a delivery that fails is made good by the next one (day totals). */
  private pump(now: number): { pump?: true } {
    if (now < this.pumpAt) return {};
    this.pumpAt = now + PUMP_EVERY_MS;
    return { pump: true };
  }

  private async saltOf(now: number): Promise<SaltAnswer> {
    if (!this.enabled) return { off: true, ...this.pump(now) };
    const day = kyivDay(now);
    if (this.salt?.day === day) return { salt: this.salt.value };
    // One reader at a time: two first requests of a day must not make two salts.
    this.saltRead ??= this.readSalt(day, now).finally(() => {
      this.saltRead = null;
    });
    return { salt: await this.saltRead };
  }

  private async readSalt(day: string, now: number): Promise<string> {
    const key = `${SALT_KEY}:${day}`;
    let value = (await this.env.SITE_STATE?.get(key)) ?? null;
    if (!value) {
      value = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
      // KV refuses an expiry closer than 60 s; the last minutes of a day then keep the salt in memory only.
      const end = Math.floor(kyivDayEnd(now) / 1000);
      if (end - now / 1000 > 90) await this.env.SITE_STATE?.put(key, value, { expiration: end });
    }
    this.salt = { day, value };
    return value;
  }

  private async add(body: AddBody, now: number): Promise<AddAnswer> {
    const minute = Math.floor(now / 60_000);
    if (this.rate.minute !== minute) this.rate = { minute, now: 0, last: this.rate.minute === minute - 1 ? this.rate.now : 0 };
    this.rate.now += 1;
    const delayMs = delayFor(Math.max(this.rate.now, this.rate.last));
    if (!this.enabled) return { off: true, delayMs, ...this.pump(now) };
    // Today's counts, or yesterday's that were on the way at midnight.
    if (!DAY.test(body.day) || (body.day !== kyivDay(now) && body.day !== kyivDay(now - 600_000))) return { delayMs };

    const dirty: Record<string, unknown> = {};
    const touch = (country: string): Row => {
      const key = `d:${body.day}:${country}`;
      let row = this.rows.get(key);
      if (!row) this.rows.set(key, (row = { v: 0, r: new Uint8Array(HLL_M) }));
      dirty[key] = row;
      return row;
    };
    for (const [c, got] of Object.entries(body.countries ?? {})) {
      if (!COUNTRY.test(c)) continue;
      const own = touch(c);
      const all = touch(ALL);
      const v = count(got.v);
      own.v += v;
      all.v += v;
      const r = Array.isArray(got.r) ? got.r : [];
      for (let i = 0; i + 1 < r.length; i += 2) {
        const at = r[i]!;
        const rank = Math.min(60, count(r[i + 1]));
        if (!Number.isInteger(at) || at < 0 || at >= HLL_M) continue;
        if (rank > own.r[at]!) own.r[at] = rank;
        if (rank > all.r[at]!) all.r[at] = rank;
      }
    }
    for (const [name, n] of Object.entries(body.steps ?? {})) {
      if (!STEP.test(name)) continue;
      const key = `s:${body.day}`;
      const day = this.steps.get(key) ?? {};
      day[name] = (day[name] ?? 0) + count(n);
      this.steps.set(key, day);
      dirty[key] = day;
    }
    for (const [m, n] of Object.entries(body.minutes ?? {})) {
      const at = Number(m);
      if (!Number.isInteger(at) || at > minute + 1 || at < minute - 30) continue;
      this.minutes[m] = (this.minutes[m] ?? 0) + count(n);
      dirty.minutes = this.minutes;
    }
    await this.save(dirty);
    return { delayMs, ...this.pump(now) };
  }

  private async save(entries: Record<string, unknown>): Promise<void> {
    const all = Object.entries(entries);
    for (let i = 0; i < all.length; i += PUT_KEYS) await this.state.storage.put(Object.fromEntries(all.slice(i, i + PUT_KEYS)));
  }

  /** The totals for the server; also forgets the days before yesterday and the old minutes. */
  private async take(now: number): Promise<TakeAnswer> {
    const today = kyivDay(now);
    const yesterday = kyivDay(now - 86_400_000);
    const keep = (key: string): boolean => key.slice(2, 12) === today || key.slice(2, 12) === yesterday;
    const old = [...this.rows.keys(), ...this.steps.keys()].filter((k) => !keep(k));
    for (const k of old) {
      this.rows.delete(k);
      this.steps.delete(k);
    }
    for (let i = 0; i < old.length; i += PUT_KEYS) await this.state.storage.delete(old.slice(i, i + PUT_KEYS));
    const from = Math.floor(now / 60_000) - KEEP_MINUTES;
    for (const m of Object.keys(this.minutes)) if (Number(m) < from) delete this.minutes[m];
    return {
      v: 1,
      at: now,
      enabled: this.enabled,
      days: [yesterday, today].map((day) => ({
        day,
        rows: [...this.rows].filter(([k]) => k.startsWith(`d:${day}:`)).map(([k, row]) => [k.slice(13), row.v, Math.min(row.v, hllCount(row.r))]),
        steps: this.steps.get(`s:${day}`) ?? {},
      })),
      minutes: Object.entries(this.minutes).map(([m, n]) => [Number(m), n]),
    };
  }
}

export default {
  /** No routes lead here; anything that does arrive gets a plain 404. */
  fetch(): Response {
    return new Response(null, { status: 404 });
  },
};
