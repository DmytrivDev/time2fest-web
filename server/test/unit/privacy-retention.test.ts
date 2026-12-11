/**
 * SPEC-20 (AC-2, AC-5, AC-11, AC-13, AC-16): the pure retention rules and the 13-month guest expiry of the guest
 * cleanup job, on fakes.
 */
import { describe, expect, it } from 'vitest';
import { celebrationWindow, logPruneBefore } from '../../src/domain/ops/schedule';
import { CHAT_KEEP_MS, chatCutoff, chatDueAt, GUEST_EXPIRY_MS } from '../../src/domain/privacy/retention';
import { GUEST_STALE_MS } from '../../src/domain/auth/guestPrune';
import { createGuestPruneJob } from '../../src/ops/guestPrune';
import type { SubjectDataResult } from '../../src/platform/subjectData';
import { createPrivacyRetentionJob } from '../../src/privacy/retention';

const DAY = 86_400_000;
const utc = (s: string) => Date.parse(s);

describe('chat retention rule (AC-2, AC-5)', () => {
  const window = { start: utc('2026-12-31T08:00:00Z'), end: utc('2027-01-01T14:00:00Z') };

  it('outside the holiday: 30 days after sending; inside: 30 days after its end', () => {
    expect(chatDueAt(utc('2026-12-01T00:00:00Z'), window)).toBe(utc('2026-12-31T00:00:00Z'));
    expect(chatDueAt(window.start, window)).toBe(window.end + CHAT_KEEP_MS);
    expect(chatDueAt(window.end, window)).toBe(window.end + CHAT_KEEP_MS);
    expect(chatDueAt(window.end + 1, window)).toBe(window.end + 1 + CHAT_KEEP_MS);
  });

  it('the SQL cut-off deletes exactly the rows whose due time has come', () => {
    const due = (created: number, now: number) => {
      const { before, protect } = chatCutoff(now, window);
      return created < before && !(protect !== null && created >= protect.start && created <= protect.end);
    };
    const created = [window.start - 31 * DAY, window.start - DAY, window.start, window.start + 3_600_000, window.end, window.end + DAY];
    for (const now of [window.end + 29 * DAY, window.end + CHAT_KEEP_MS - 1, window.end + CHAT_KEEP_MS, window.end + 31 * DAY, window.end + 60 * DAY]) {
      for (const c of created) expect(due(c, now), `${c} @ ${now}`).toBe(chatDueAt(c, window) <= now);
    }
  });

  it('a holiday message is kept on day 29 after the end and gone on day 31', () => {
    const c = window.start + 3_600_000;
    expect(chatDueAt(c, window) <= window.end + 29 * DAY).toBe(false);
    expect(chatDueAt(c, window) <= window.end + 31 * DAY).toBe(true);
  });

  it('without a catalog the fallback window applies (never longer than the policy)', () => {
    const w = celebrationWindow(null, utc('2027-01-10T00:00:00Z'));
    expect(w.fallback).toBe(true);
    expect(w.end).toBe(utc('2027-01-01T14:00:00Z'));
  });
});

describe('log alarms (AC-13)', () => {
  it('live 14 days', () => {
    expect(logPruneBefore(utc('2027-01-15T00:00:00Z'))).toBe(utc('2027-01-01T00:00:00Z'));
  });
});

describe('privacy-retention logging (AC-16)', () => {
  it('a failing step is one log line with the step and the pg code, nothing else; other steps still run', async () => {
    const lines: Record<string, unknown>[] = [];
    const log = { info: (f: Record<string, unknown>) => lines.push(f), warn: (f: Record<string, unknown>) => lines.push(f), error: () => {} };
    let queries = 0;
    const db = {
      query: async (sql: string) => {
        queries += 1;
        if (sql.includes('auth_verifications')) throw Object.assign(new Error('secret@example.com'), { code: '42P01' });
        return { rows: [], rowCount: 0 };
      },
      tx: async <T>(fn: (q: { query: (s: string) => Promise<{ rows: never[]; rowCount: number }> }) => Promise<T>) => fn({ query: async () => ({ rows: [], rowCount: 0 }) }),
    };
    const job = createPrivacyRetentionJob({
      lease: { acquire: async () => true, release: async () => {} },
      db: async () => db as never,
      window: async () => ({ start: 0, end: 0 }),
      seasonEnd: () => 0,
      log,
    });
    const r = await job.runNow(utc('2027-03-01T00:00:00Z'));
    expect(r).toMatchObject({ result: 'pruned', failed: ['auth-codes'] });
    expect(queries).toBeGreaterThan(3);
    expect(lines).toEqual([{ event: 'privacy-retention', step: 'auth-codes', outcome: 'failed', pgCode: '42P01' }]);
  });
});

describe('guest expiry after 13 months (AC-11)', () => {
  const now = utc('2028-03-01T00:00:00Z');
  const ok = (results: Record<string, unknown>): SubjectDataResult => ({ ok: true, results, declarative: [] });

  function job(guests: { id: string; last: number; data: boolean }[], eraseOk = true) {
    const deleted: string[] = [];
    const erased: string[] = [];
    const j = createGuestPruneJob({
      lease: { acquire: async () => true, release: async () => {} },
      guests: {
        staleGuests: async () => guests.map((g) => ({ id: g.id, lastActiveAtMs: g.last })),
        deleteIfStale: async (id) => {
          deleted.push(id);
          return true;
        },
      },
      exportSubject: async (id) => (guests.find((g) => g.id === id)?.data ? ok({ chat: ['x'] }) : ok({ auth: null })),
      ownCapability: 'auth',
      async eraseSubject(id) {
        erased.push(id);
        return eraseOk;
      },
      log: { info: () => {}, warn: () => {}, error: () => {} },
    });
    return { j, deleted, erased };
  }

  it('erases a guest with data after 13 months, keeps a younger one, deletes an empty one as before', async () => {
    const { j, deleted, erased } = job([
      { id: 'old-with-data', last: now - GUEST_EXPIRY_MS - 1, data: true },
      { id: 'young-with-data', last: now - GUEST_EXPIRY_MS + DAY, data: true },
      { id: 'empty', last: now - GUEST_STALE_MS - 1, data: false },
    ]);
    expect(await j.run(now)).toEqual({ result: 'pruned', removed: 1, kept: 1, failed: 0, expired: 1 });
    expect(erased).toEqual(['old-with-data']);
    expect(deleted).toEqual(['empty']);
  });

  it('a failed erase keeps the guest for the next run', async () => {
    const { j, erased } = job([{ id: 'old', last: now - GUEST_EXPIRY_MS - 1, data: true }], false);
    expect(await j.run(now)).toEqual({ result: 'pruned', removed: 0, kept: 0, failed: 1 });
    expect(erased).toEqual(['old']);
  });

  it('S20-01: the expiry lands before the shortest 13 calendar months (393 days), after a year', () => {
    expect(GUEST_EXPIRY_MS).toBeLessThan(393 * DAY);
    expect(GUEST_EXPIRY_MS).toBeGreaterThan(365 * DAY);
  });
});
