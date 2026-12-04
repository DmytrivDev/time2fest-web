import { afterAll, beforeAll } from 'vitest';
import { createHttpPassport } from '@/lib/api/http/passport';
import { createHttpRating } from '@/lib/api/http/rating';
import type { ProfileFetch } from '@/lib/api/http/profile';
import { getData } from '@/lib/data/load';
import { isRateableEvent } from '@time2fest/rules/rating';
import { ratingCloseAt } from '@time2fest/rules/time';
import { describeDomain } from './rating.suite';

const BASE = process.env.T2F_SERVER_URL ?? '';
const ORIGIN = process.env.T2F_HTTP_ORIGIN ?? 'http://localhost:3000';

/** Minimal cookie jar by name (one host): stores `set-cookie`, drops deleted cookies. */
class Jar {
  private readonly cookies = new Map<string, string>();
  store(headers: Headers): void {
    for (const line of headers.getSetCookie()) {
      const [pair = '', ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const maxAge = attrs.map((a) => /^\s*max-age=(-?\d+)/i.exec(a)?.[1]).find((v) => v !== undefined);
      if (value === '' || (maxAge !== undefined && Number(maxAge) <= 0)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function door(path: string, body: unknown): Promise<{ status: number }> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status };
}

const data = getData();
const london = data.events.find((e) => e.cityId.includes('london') && isRateableEvent(e)) ?? data.events.find((e) => isRateableEvent(e))!;
const M = london.midnightMs;

async function clockTo(ms: number): Promise<void> {
  const r = await door('/api/_test/clock', { at: ms, frozen: true });
  if (r.status !== 200) throw new Error(`clock door ${r.status}`);
}

function makeSubject() {
  const jar = new Jar();
  const raw = async (input: string, init: { method: string; headers?: Record<string, string>; body?: string }) => {
    const headers: Record<string, string> = { origin: ORIGIN, ...init.headers };
    const cookie = jar.header();
    if (cookie) headers.cookie = cookie;
    const res = await fetch(`${BASE}${input}`, { method: init.method, headers, body: init.body });
    jar.store(res.headers);
    return res;
  };
  const fetchLike = raw as unknown as ProfileFetch;
  return {
    svc: createHttpRating({ fetch: fetchLike, transport: null }),
    // The stamp by the production path (SPEC-14): presence beat before m, claim after m + 15 s.
    async stamp(eventId: string) {
      const passport = createHttpPassport({ fetch: fetchLike, transport: null });
      await clockTo(M - 1_000);
      const beat = await passport.beat({ eventIds: [eventId], source: 'tv', openedAt: M - 1_000 });
      if (!beat.ok) throw new Error(`beat → ${beat.error.code}`);
      await clockTo(M + 16_000);
      const claim = await passport.claim({ eventId, source: 'tv', at: M + 16_000 });
      if (!claim.ok) throw new Error(`claim → ${claim.error.code}/${claim.error.reason ?? ''}`);
    },
  };
}

beforeAll(async () => {
  const r = await door('/api/_test/reset', {});
  if (r.status !== 200) throw new Error(`reset door ${r.status}`);
  await clockTo(M + 16_000);
}, 60_000);

afterAll(async () => {
  await door('/api/_test/clock', { at: Date.now(), speed: 1, frozen: false });
});

describeDomain('rating (http)', {
  makeSubject,
  event: () => ({ eventId: london.id, momentMs: M }),
  unrateableEventId: () => data.events.find((e) => !isRateableEvent(e))?.id,
  closeRating: () => clockTo(ratingCloseAt(data) + 60_000),
});
