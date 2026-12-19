/**
 * "Share my schedule" by a short link (owner decision 2026-12-18; contract `@time2fest/contracts` `scheduleShare.ts`).
 * - `share(subject, device, showNick)`: a pass (account or device) else `forbidden`, as the schedule writes. The active
 *   link of the subject is returned with `showNick` updated, or a new one is made: random id (crypto, 10 chars of
 *   `SCHEDULE_SHARE_ID_ALPHABET`), retried on an id clash; a race of two first shares ends on the one active row
 *   (partial unique index).
 * - `disable(subject)`: the active link gets `disabled_at`; sharing again afterwards makes a NEW id. Idempotent.
 * - `read(id)`: public. Unknown or malformed id → `not_found`; turned off → `not_found/gone`. Otherwise the owner's
 *   CURRENT schedule (pruned against the catalog, SPEC-24 AC-35), nick and flag at view time only with `show_nick`.
 *   Never an email or a subject id. `opens` is counted best effort (a failed count never fails the read).
 * Store port (A3): the SQL store below; unit tests use a memory one. Ids are never logged.
 */
import { randomBytes } from 'node:crypto';
import {
  isScheduleShareId,
  SCHEDULE_SHARE_ID_ALPHABET,
  SCHEDULE_SHARE_ID_LENGTH,
  type ApiError,
  type ScheduleShare,
  type SharedSchedule,
} from '@time2fest/contracts';
import { pruneSchedule, scheduleEventIds, type ScheduleCatalog } from '../domain/rights/schedule';
import type { RightsDb } from './ports';

export type ShareResult<T> = { ok: true; value: T } | { ok: false; error: ApiError };

export interface ShareRow {
  subjectId: string;
  showNick: boolean;
  disabled: boolean;
}

export interface ScheduleShareStore {
  /** The active link of the subject, or `null`. */
  active(subject: string): Promise<ScheduleShare | null>;
  setShowNick(id: string, showNick: boolean): Promise<void>;
  /** Inserts an active link (the profile row is created if absent). `id-taken`: the id exists; `active-exists`: a race. */
  insert(subject: string, id: string, showNick: boolean): Promise<'ok' | 'id-taken' | 'active-exists'>;
  /** Turns the active link off; `false` when there was none. */
  disable(subject: string): Promise<boolean>;
  byId(id: string): Promise<ShareRow | null>;
  countOpen(id: string): Promise<void>;
  profileOf(subject: string): Promise<{ nick: string | null; flagCode: string | null; schedule: string[] } | null>;
}

export interface ScheduleShareDeps {
  store(): Promise<ScheduleShareStore>;
  hasPass(subject: string, device: string): Promise<boolean>;
  catalog(): Promise<ScheduleCatalog>;
  /** Random bytes (tests inject a sequence to force a clash). */
  random?: (n: number) => Uint8Array;
  log?: { warn(fields: Record<string, unknown>): void };
}

export interface ScheduleShareService {
  share(subject: string, device: string, showNick: boolean): Promise<ShareResult<ScheduleShare>>;
  disable(subject: string): Promise<ShareResult<{ ok: true }>>;
  read(id: string): Promise<ShareResult<SharedSchedule>>;
}

/** Tries of a fresh id before `unavailable` (a clash among 31^10 ids is already unlikely once). */
const ID_TRIES = 5;

/** A crypto-random id: rejection sampling keeps every letter equally likely (256 is not a multiple of 31). */
export function newShareId(random: (n: number) => Uint8Array = (n) => randomBytes(n)): string {
  const size = SCHEDULE_SHARE_ID_ALPHABET.length;
  const limit = 256 - (256 % size);
  let out = '';
  while (out.length < SCHEDULE_SHARE_ID_LENGTH) {
    for (const b of random(SCHEDULE_SHARE_ID_LENGTH * 2)) {
      if (b >= limit) continue;
      out += SCHEDULE_SHARE_ID_ALPHABET[b % size];
      if (out.length === SCHEDULE_SHARE_ID_LENGTH) break;
    }
  }
  return out;
}

const refuse = <T>(code: ApiError['code'], reason?: string): ShareResult<T> => ({
  ok: false,
  error: reason === undefined ? { code } : { code, reason },
});

export function createScheduleShareService(deps: ScheduleShareDeps): ScheduleShareService {
  const random = deps.random ?? ((n: number) => randomBytes(n));
  return {
    async share(subject, device, showNick) {
      if (!(await deps.hasPass(subject, device))) return refuse('forbidden');
      const store = await deps.store();
      for (let i = 0; i < ID_TRIES; i += 1) {
        const cur = await store.active(subject);
        if (cur !== null) {
          if (cur.showNick !== showNick) await store.setShowNick(cur.id, showNick);
          return { ok: true, value: { id: cur.id, showNick } };
        }
        const id = newShareId(random);
        const out = await store.insert(subject, id, showNick);
        if (out === 'ok') return { ok: true, value: { id, showNick } };
        // `id-taken`: a fresh id next time; `active-exists`: another request made it, the next pass returns it.
      }
      return refuse('unavailable');
    },

    async disable(subject) {
      await (await deps.store()).disable(subject);
      return { ok: true, value: { ok: true } };
    },

    async read(id) {
      if (!isScheduleShareId(id)) return refuse('not_found');
      const store = await deps.store();
      const row = await store.byId(id);
      if (row === null) return refuse('not_found');
      if (row.disabled) return refuse('not_found', 'gone');
      const profile = await store.profileOf(row.subjectId);
      const cat = await deps.catalog();
      const schedule = pruneSchedule(profile?.schedule ?? [], scheduleEventIds(cat));
      await store.countOpen(id).catch(() => deps.log?.warn({ event: 'schedule-share-open', outcome: 'failed' }));
      return {
        ok: true,
        value: {
          nick: row.showNick ? (profile?.nick ?? null) : null,
          flagCode: row.showNick ? (profile?.flagCode ?? null) : null,
          schedule: [...schedule],
        },
      };
    },
  };
}

const UNIQUE_VIOLATION = '23505';

/** The SQL store over the rights pool (`schedule_shares`, migration `20261218_210000_schedule_shares`). */
export function createSqlScheduleShareStore(db: RightsDb): ScheduleShareStore {
  return {
    async active(subject) {
      const r = await db.query<{ id: string; show_nick: boolean }>(
        'SELECT id, show_nick FROM schedule_shares WHERE subject_id = $1 AND disabled_at IS NULL',
        [subject],
      );
      const row = r.rows[0];
      return row === undefined ? null : { id: row.id, showNick: row.show_nick };
    },
    async setShowNick(id, showNick) {
      await db.query('UPDATE schedule_shares SET show_nick = $2 WHERE id = $1', [id, showNick]);
    },
    async insert(subject, id, showNick) {
      try {
        return await db.tx(async (q) => {
          await q.query(
            `INSERT INTO profiles (subject_id, settings, schedule, updated_at) VALUES ($1, '{}'::jsonb, '{}'::text[], now())
             ON CONFLICT (subject_id) DO NOTHING`,
            [subject],
          );
          const ins = await q.query(
            `INSERT INTO schedule_shares (id, subject_id, show_nick, created_at) VALUES ($1, $2, $3, now()) ON CONFLICT DO NOTHING`,
            [id, subject, showNick],
          );
          if (ins.rowCount > 0) return 'ok' as const;
          const taken = await q.query('SELECT 1 FROM schedule_shares WHERE id = $1', [id]);
          return taken.rowCount > 0 ? ('id-taken' as const) : ('active-exists' as const);
        });
      } catch (e) {
        if ((e as { code?: string }).code === UNIQUE_VIOLATION) return 'active-exists';
        throw e;
      }
    },
    async disable(subject) {
      const r = await db.query('UPDATE schedule_shares SET disabled_at = now() WHERE subject_id = $1 AND disabled_at IS NULL', [subject]);
      return r.rowCount > 0;
    },
    async byId(id) {
      const r = await db.query<{ subject_id: string; show_nick: boolean; disabled: boolean }>(
        'SELECT subject_id, show_nick, (disabled_at IS NOT NULL) AS disabled FROM schedule_shares WHERE id = $1',
        [id],
      );
      const row = r.rows[0];
      return row === undefined ? null : { subjectId: row.subject_id, showNick: row.show_nick, disabled: row.disabled };
    },
    async countOpen(id) {
      await db.query('UPDATE schedule_shares SET opens = opens + 1 WHERE id = $1 AND opens < 2147483647', [id]);
    },
    async profileOf(subject) {
      const r = await db.query<{ nick: string | null; flag_code: string | null; schedule: string[] }>(
        'SELECT nick, flag_code, schedule FROM profiles WHERE subject_id = $1',
        [subject],
      );
      const row = r.rows[0];
      return row === undefined ? null : { nick: row.nick, flagCode: row.flag_code, schedule: [...row.schedule] };
    },
  };
}
