// "Share my schedule" by a short link (owner decision 2026-12-18): id shape and randomness, one link per account,
// a new id after turning the link off, pass required, the public read (live schedule, nick hidden, gone / not found,
// best-effort open count) over a memory store; the route rows and their rate rows.
import { isScheduleShareId, SCHEDULE_SHARE_ID_ALPHABET } from '@time2fest/contracts';
import { scheduleShareBody, scheduleShareSchema, sharedScheduleSchema } from '@time2fest/contracts/schemas';
import { describe, expect, it } from 'vitest';
import { scheduleCatalogFrom } from '../../src/domain/rights/schedule';
import { rateLimitRegistry } from '../../src/registries/rateLimits';
import { routeRegistry } from '../../src/registries/routes';
import {
  createScheduleShareService,
  newShareId,
  type ScheduleShareStore,
  type ShareRow,
} from '../../src/rights/scheduleShare';

const cat = scheduleCatalogFrom({
  events: [
    { eventId: 'ev-a', zoneId: 'Z1', countryIso: 'AA' },
    { eventId: 'ev-b', zoneId: 'Z1', countryIso: 'BB' },
  ],
  cities: [
    { cityId: 'c-a', zoneId: 'Z1', countryIso: 'AA' },
    { cityId: 'c-b', zoneId: 'Z1', countryIso: 'BB' },
  ],
});

interface Row extends ShareRow {
  id: string;
  opens: number;
}

function memoryStore(profiles: Record<string, { nick: string | null; flagCode: string | null; schedule: string[] }> = {}) {
  const rows: Row[] = [];
  let failCount = false;
  const store: ScheduleShareStore = {
    async active(subject) {
      const r = rows.find((x) => x.subjectId === subject && !x.disabled);
      return r === undefined ? null : { id: r.id, showNick: r.showNick };
    },
    async setShowNick(id, showNick) {
      const r = rows.find((x) => x.id === id);
      if (r) r.showNick = showNick;
    },
    async insert(subject, id, showNick) {
      if (rows.some((x) => x.id === id)) return 'id-taken';
      if (rows.some((x) => x.subjectId === subject && !x.disabled)) return 'active-exists';
      rows.push({ id, subjectId: subject, showNick, disabled: false, opens: 0 });
      return 'ok';
    },
    async disable(subject) {
      const r = rows.find((x) => x.subjectId === subject && !x.disabled);
      if (r) r.disabled = true;
      return r !== undefined;
    },
    async byId(id) {
      const r = rows.find((x) => x.id === id);
      return r === undefined ? null : { subjectId: r.subjectId, showNick: r.showNick, disabled: r.disabled };
    },
    async countOpen(id) {
      if (failCount) throw new Error('db down');
      const r = rows.find((x) => x.id === id);
      if (r) r.opens += 1;
    },
    async profileOf(subject) {
      return profiles[subject] ?? null;
    },
  };
  return { store, rows, profiles, failOpens: () => (failCount = true) };
}

function service(opts: { pass?: boolean; random?: (n: number) => Uint8Array; profiles?: Parameters<typeof memoryStore>[0] } = {}) {
  const mem = memoryStore(opts.profiles);
  const warns: unknown[] = [];
  const svc = createScheduleShareService({
    store: async () => mem.store,
    hasPass: async () => opts.pass ?? true,
    catalog: async () => cat,
    ...(opts.random ? { random: opts.random } : {}),
    log: { warn: (f) => warns.push(f) },
  });
  return { svc, ...mem, warns };
}

describe('share ids', () => {
  it('10 chars of the alphabet, no look-alikes, different each time', () => {
    expect(SCHEDULE_SHARE_ID_ALPHABET).not.toMatch(/[01ilo]/);
    const ids = new Set(Array.from({ length: 500 }, () => newShareId()));
    expect(ids.size).toBe(500);
    for (const id of ids) {
      expect(id).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{10}$/);
      expect(isScheduleShareId(id)).toBe(true);
    }
  });

  it('rejection sampling: bytes past the last full alphabet cycle are skipped', () => {
    // 248 = 8 * 31 is the first byte that would bias the draw; 0 → '2', 30 → 'z'.
    const bytes = [255, 248, 0, 30, 31, 62, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
    expect(newShareId(() => Uint8Array.from(bytes))).toBe('2z22345678');
  });

  it('isScheduleShareId refuses other shapes', () => {
    for (const bad of ['', 'abc', 'abcdefghjk1', 'ABCDEFGHJK', 'abcdefghj0', 'abcdefghjl', 'abcdefghj/', 42, null]) {
      expect(isScheduleShareId(bad)).toBe(false);
    }
  });
});

describe('share / disable', () => {
  it('no pass → forbidden, nothing stored', async () => {
    const { svc, rows } = service({ pass: false });
    expect(await svc.share('s1', 'd1', true)).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(rows).toHaveLength(0);
  });

  it('one link per account: sharing again returns the same id and updates showNick', async () => {
    const { svc, rows } = service();
    const a = await svc.share('s1', 'd1', true);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(isScheduleShareId(a.value.id)).toBe(true);
    const b = await svc.share('s1', 'd1', false);
    expect(b).toEqual({ ok: true, value: { id: a.value.id, showNick: false } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.showNick).toBe(false);
    const other = await svc.share('s2', 'd2', true);
    expect(other.ok && other.value.id).not.toBe(a.value.id);
  });

  it('after turning the link off, sharing again makes a NEW id; disable is idempotent', async () => {
    const { svc } = service();
    const a = await svc.share('s1', 'd1', true);
    expect(await svc.disable('s1')).toEqual({ ok: true, value: { ok: true } });
    expect(await svc.disable('s1')).toEqual({ ok: true, value: { ok: true } });
    const b = await svc.share('s1', 'd1', true);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(b.value.id).not.toBe(a.value.id);
  });

  it('an id clash draws a fresh id', async () => {
    const seq = [Uint8Array.from(Array(20).fill(0)), Uint8Array.from(Array(20).fill(0)), Uint8Array.from(Array(20).fill(1))];
    let i = 0;
    const { svc } = service({ random: () => seq[Math.min(i++, seq.length - 1)]! });
    const a = await svc.share('s1', 'd1', true);
    const b = await svc.share('s2', 'd2', true);
    expect(a).toEqual({ ok: true, value: { id: '2222222222', showNick: true } });
    expect(b).toEqual({ ok: true, value: { id: '3333333333', showNick: true } });
  });
});

describe('public read', () => {
  const profiles = { s1: { nick: 'Ann', flagCode: 'UA', schedule: ['ev-a', 'ev-gone', 'ev-b'] } };

  it('the owner\'s current schedule (unknown ids pruned), nick and flag; opens counted', async () => {
    const { svc, rows, profiles: p } = service({ profiles: structuredClone(profiles) });
    const s = await svc.share('s1', 'd1', true);
    if (!s.ok) throw new Error('share failed');
    const r = await svc.read(s.value.id);
    expect(r).toEqual({ ok: true, value: { nick: 'Ann', flagCode: 'UA', schedule: ['ev-a', 'ev-b'] } });
    expect(sharedScheduleSchema.safeParse(r.ok && r.value).success).toBe(true);
    p.s1!.schedule = ['ev-b'];
    p.s1!.nick = 'Anna';
    expect(await svc.read(s.value.id)).toEqual({ ok: true, value: { nick: 'Anna', flagCode: 'UA', schedule: ['ev-b'] } });
    expect(rows[0]!.opens).toBe(2);
  });

  it('showNick false → no nick and no flag ("Traveller")', async () => {
    const { svc } = service({ profiles: structuredClone(profiles) });
    const s = await svc.share('s1', 'd1', false);
    if (!s.ok) throw new Error('share failed');
    expect(await svc.read(s.value.id)).toEqual({ ok: true, value: { nick: null, flagCode: null, schedule: ['ev-a', 'ev-b'] } });
  });

  it('no profile row → empty schedule, no nick', async () => {
    const { svc } = service();
    const s = await svc.share('s9', 'd9', true);
    if (!s.ok) throw new Error('share failed');
    expect(await svc.read(s.value.id)).toEqual({ ok: true, value: { nick: null, flagCode: null, schedule: [] } });
  });

  it('turned off → not_found/gone; unknown or malformed → not_found', async () => {
    const { svc } = service({ profiles: structuredClone(profiles) });
    const s = await svc.share('s1', 'd1', true);
    if (!s.ok) throw new Error('share failed');
    await svc.disable('s1');
    expect(await svc.read(s.value.id)).toEqual({ ok: false, error: { code: 'not_found', reason: 'gone' } });
    expect(await svc.read('2345678923')).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(await svc.read('../etc')).toEqual({ ok: false, error: { code: 'not_found' } });
  });

  it('a failing open count never fails the read', async () => {
    const { svc, failOpens, warns } = service({ profiles: structuredClone(profiles) });
    const s = await svc.share('s1', 'd1', true);
    if (!s.ok) throw new Error('share failed');
    failOpens();
    expect((await svc.read(s.value.id)).ok).toBe(true);
    expect(warns).toEqual([{ event: 'schedule-share-open', outcome: 'failed' }]);
  });
});

describe('wire and routes', () => {
  it('body and response schemas are strict', () => {
    expect(scheduleShareBody.safeParse({ showNick: true }).success).toBe(true);
    expect(scheduleShareBody.safeParse({ showNick: true, subject: 'x' }).success).toBe(false);
    expect(scheduleShareBody.safeParse({}).success).toBe(false);
    expect(scheduleShareSchema.safeParse({ id: newShareId(), showNick: false }).success).toBe(true);
    expect(scheduleShareSchema.safeParse({ id: 'short', showNick: false }).success).toBe(false);
    expect(sharedScheduleSchema.safeParse({ nick: null, flagCode: null, schedule: [], email: 'a@b.c' }).success).toBe(false);
  });

  it('three rows, none public; writes need a subject only on create; rate rows exist', () => {
    const rows = routeRegistry.filter((r) => r.key.startsWith('schedule-share-'));
    expect(rows.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      'DELETE /api/schedule/share',
      'GET /api/schedule/share/:id',
      'POST /api/schedule/share',
    ]);
    for (const r of rows) expect(r.public).toBeUndefined();
    expect(rows.find((r) => r.method === 'POST')?.subject).toBe('required');
    expect(rows.find((r) => r.method === 'GET')?.subject).toBeUndefined();
    expect(rows.find((r) => r.method === 'DELETE')?.subject).toBeUndefined();
    const keys = new Set(rateLimitRegistry.map((r) => r.key));
    for (const r of rows) expect(keys.has(r.rateLimit ?? '')).toBe(true);
    expect(rateLimitRegistry.find((r) => r.key === 'schedule-share-read')?.keys).toEqual(['ipDay']);
  });
});
