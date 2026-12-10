/**
 * Profiles (SPEC-11 W20; AC-27 … AC-36, EC-5, EC-6): `get`, `patch`, `checkNick` for the subject of the session.
 * Order of a patch: nick verdict (`block` → the rule's reason, `review` → `forbidden`) → flag → settings → one
 * upsert in a transaction (`nick_key` unique index: `23505` → `taken`); then the `profile` event. A patch with only
 * `detectedFlag` (or nothing) is a no-op success. The nick text is never logged: neither here nor in the errors.
 */
import type { ApiError } from '@time2fest/contracts';
import type { ProfileWire } from '@time2fest/contracts/schemas';
import { isAllowedFlag } from '../domain/rights/flags';
import { nickDisplay, nickKey } from '../domain/rights/nick';
import { pruneSchedule } from '../domain/rights/schedule';
import { applySettingsPatch, settingsOf } from '../domain/rights/settings';
import { decodeEmailChange, emailChangeIdentifier } from '../domain/rights/signInMethods';
import type { VerdictService } from '../moderation/verdict';
import type { AccountFacts, RightsDb, RightsQuery } from './ports';

export type ProfileResult<T> = { ok: true; value: T } | { ok: false; error: ApiError };

export interface ProfilePatchInput {
  nick?: string;
  flagCode?: string;
  settings?: Record<string, unknown>;
}

export interface CatalogRefs {
  countryIsos: ReadonlySet<string>;
  zoneIds: ReadonlySet<string>;
  /** SPEC-24 AC-35: the catalog's event ids; a stored schedule is read without the ids it does not have. */
  eventIds: ReadonlySet<string>;
}

export interface ProfileServiceDeps {
  db(): Promise<RightsDb>;
  verdict(): VerdictService;
  refs(): Promise<CatalogRefs>;
  /** Publishes the `profile` event to the subject; never throws. */
  publish(subject: string): Promise<void>;
  /** A catalog read failure on the read path (the schedule is then returned as stored). */
  log: { warn(entry: Record<string, unknown>): void };
}

export interface ProfileService extends AccountFacts {
  get(subject: string, edgeCountry: string): Promise<ProfileWire>;
  patch(subject: string, patch: ProfilePatchInput, edgeCountry: string): Promise<ProfileResult<ProfileWire>>;
  checkNick(subject: string, nick: string): Promise<ProfileResult<null>>;
  /** The profile row exists with this nick key held by another subject. */
  nickTaken(db: RightsQuery, key: string, subject: string): Promise<boolean>;
}

interface Row extends Record<string, unknown> {
  nick: string | null;
  flag_code: string | null;
  settings: unknown;
  schedule: string[];
}

/** The 30 s gap between two codes (SPEC-10 FR-ID-03; `auth/codeLimits.ts` `CODE_GAP_MS`). */
const EMAIL_CODE_GAP_MS = 30_000;

type Extras = { googleLinked: boolean; pendingEmail: ProfileWire['pendingEmail'] };

const NICK_REASONS = new Set(['short', 'long', 'link', 'forbidden']);

function refuse(reason: string, code: ApiError['code'] = 'validation'): { ok: false; error: ApiError } {
  return { ok: false, error: { code, reason } };
}

const INVALID: { ok: false; error: ApiError } = { ok: false, error: { code: 'validation', reason: 'invalid-input' } };

const isUnique = (err: unknown, depth = 0): boolean =>
  depth < 4 && err !== null && typeof err === 'object' && ((err as { code?: unknown }).code === '23505' || isUnique((err as { cause?: unknown }).cause, depth + 1));

export function createProfileService(deps: ProfileServiceDeps): ProfileService {
  /** `null` = the nick may be used; otherwise the refusal. */
  async function nickVerdict(nick: string): Promise<{ ok: false; error: ApiError } | null> {
    const v = await deps.verdict().verdict({ kind: 'nick', text: nick });
    if (v.outcome === 'allow') return null;
    if (v.outcome === 'review') return refuse('forbidden');
    return refuse(v.reason !== undefined && NICK_REASONS.has(v.reason) ? v.reason : 'forbidden');
  }

  async function extras(db: RightsQuery, subject: string): Promise<Extras> {
    const g = await db.query(
      `SELECT 1 FROM user_accounts WHERE provider_id = 'google' AND user_id::text = $1 LIMIT 1`,
      [subject],
    );
    // The pending email change (W31): the newest live row of the account's own identifier.
    const p = await db.query<{ value: string; expires_at: Date | string }>(
      `SELECT value, expires_at FROM auth_verifications WHERE identifier = $1 AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1`,
      [emailChangeIdentifier(subject)],
    );
    const row = p.rows[0];
    const v = row === undefined ? undefined : decodeEmailChange(row.value);
    const pendingEmail =
      row === undefined || v === undefined
        ? null
        : {
            email: v.email,
            sentAt: v.sentAt,
            resendAt: v.sentAt + EMAIL_CODE_GAP_MS,
            expiresAt: new Date(row.expires_at).getTime(),
            attemptsLeft: v.attemptsLeft,
          };
    return { googleLinked: g.rowCount > 0, pendingEmail };
  }

  const detected = (country: string): string | null => (country === 'unknown' || country === '' ? null : country);

  /**
   * The catalog's event ids for pruning a stored schedule (`pruneSchedule`, as the schedule write path). The catalog
   * cannot be read → a warning, and the schedule is returned as stored (a profile read never fails on the catalog).
   */
  async function knownEvents(refs?: CatalogRefs): Promise<ReadonlySet<string> | undefined> {
    if (refs !== undefined) return refs.eventIds;
    try {
      return (await deps.refs()).eventIds;
    } catch (err) {
      deps.log.warn({ event: 'profile-schedule-prune', outcome: 'catalog-unavailable', error: err instanceof Error ? err.name : 'error' });
      return undefined;
    }
  }

  function wire(row: Row | undefined, x: Extras, edgeCountry: string, known?: ReadonlySet<string>): ProfileWire {
    return {
      nick: row?.nick ?? null,
      flagCode: row?.flag_code ?? null,
      detectedFlag: detected(edgeCountry),
      settings: settingsOf(row?.settings),
      schedule: known === undefined ? (row?.schedule ?? []) : pruneSchedule(row?.schedule ?? [], known),
      googleLinked: x.googleLinked,
      pendingEmail: x.pendingEmail,
    };
  }

  async function readRow(db: RightsQuery, subject: string, lock = false): Promise<Row | undefined> {
    const res = await db.query<Row>(
      `SELECT nick, flag_code, settings, schedule FROM profiles WHERE subject_id = $1${lock ? ' FOR UPDATE' : ''}`,
      [subject],
    );
    return res.rows[0];
  }

  return {
    async get(subject, edgeCountry) {
      const db = await deps.db();
      const [row, x, known] = await Promise.all([readRow(db, subject), extras(db, subject), knownEvents()]);
      return wire(row, x, edgeCountry, known);
    },

    async userExists(subject) {
      const res = await (await deps.db()).query('SELECT 1 FROM users WHERE id::text = $1', [subject]);
      return res.rowCount > 0;
    },

    async hasNick(subject) {
      const res = await (await deps.db()).query<{ nick: string | null }>('SELECT nick FROM profiles WHERE subject_id = $1', [subject]);
      const nick = res.rows[0]?.nick;
      return typeof nick === 'string' && nick !== '';
    },

    async nickTaken(db, key, subject) {
      const res = await db.query('SELECT 1 FROM profiles WHERE nick_key = $1 AND subject_id <> $2 LIMIT 1', [key, subject]);
      return res.rowCount > 0;
    },

    async checkNick(subject, raw) {
      // The same string `patch` judges and stores (S11-08).
      const nick = nickDisplay(raw);
      const bad = await nickVerdict(nick);
      if (bad) return bad;
      if (await this.nickTaken(await deps.db(), nickKey(nick), subject)) return refuse('taken');
      return { ok: true, value: null };
    },

    async patch(subject, patch, edgeCountry) {
      const db = await deps.db();
      const nick = patch.nick === undefined ? undefined : nickDisplay(patch.nick);
      if (nick !== undefined) {
        const bad = await nickVerdict(nick);
        if (bad) return bad;
      }
      const refs = patch.flagCode !== undefined || patch.settings !== undefined ? await deps.refs() : undefined;
      if (patch.flagCode !== undefined && !isAllowedFlag(patch.flagCode, refs!.countryIsos)) return INVALID;
      const touches = nick !== undefined || patch.flagCode !== undefined || (patch.settings !== undefined && Object.keys(patch.settings).length > 0);
      if (!touches) return { ok: true, value: await this.get(subject, edgeCountry) };

      let result: ProfileResult<ProfileWire>;
      try {
        result = await db.tx(async (q) => {
          const current = await readRow(q, subject, true);
          let settings = settingsOf(current?.settings);
          if (patch.settings !== undefined) {
            const applied = applySettingsPatch(settings, patch.settings, refs!);
            if (!applied.ok) return INVALID;
            settings = applied.value;
          }
          const nextNick = nick ?? current?.nick ?? null;
          const nextFlag = patch.flagCode ?? current?.flag_code ?? null;
          await q.query(
            `INSERT INTO profiles (subject_id, nick, nick_key, flag_code, settings, schedule, updated_at)
             VALUES ($1, $2, $3, $4, $5::jsonb, $6::text[], now())
             ON CONFLICT (subject_id) DO UPDATE SET nick = EXCLUDED.nick, nick_key = EXCLUDED.nick_key,
               flag_code = EXCLUDED.flag_code, settings = EXCLUDED.settings, updated_at = now()`,
            [subject, nextNick, nextNick === null ? null : nickKey(nextNick), nextFlag, JSON.stringify(settings), current?.schedule ?? []],
          );
          const row = await readRow(q, subject);
          return { ok: true, value: wire(row, await extras(q, subject), edgeCountry, await knownEvents(refs)) } as ProfileResult<ProfileWire>;
        });
      } catch (err) {
        if (isUnique(err)) return refuse('taken');
        throw err;
      }
      if (result.ok) await deps.publish(subject);
      return result;
    },
  };
}
