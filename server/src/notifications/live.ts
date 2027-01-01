/**
 * The `live` reminder job (SPEC-19 [П-9], [А13]; AC-35, AC-36, AC-38, AC-10, NFR-4). One moments-registry row
 * `notif-live` on `event-reminder` (event moment − 15 min), late rule `{until: 'event-moment'}`: a run after the event's
 * midnight is skipped by the scheduler (AC-36); the run re-checks the window itself from `group.now` as well.
 * Who already has the `stream` item of the event's main celebration (`streams.ts`) gets no `live` item: the news is the same.
 *
 * Per event of the group: the subjects whose `profiles.schedule` holds the event, with an active pass of the current
 * season (attached to the account, or an unattached pass of the subject's device; revoked/erased excluded → AC-38) and
 * `live` allowed by their settings at this moment (absent row = defaults; off → nothing now and nothing later, AC-10),
 * in pages of 1 000 by subject id → one keyed bulk insert per page (`live:<season>:<eventId>`, a repeat adds nothing).
 * Server sends data only: `params {eventId, flagCode, midnight}`, `href` = the event on its zone page (SPEC-24 AC-20).
 */
import { DEFAULT_NOTIF_SETTINGS, NOTIF_STREAM_SWITCH, type NotifStreamClass } from '@time2fest/contracts';
import { isInReminderWindow, HOWTO_BEFORE } from '@time2fest/rules/time';
import { notifKeys } from '../domain/notifications/keys';
import { coversSeasonSql, firstOpenSeason, type SeasonCtx } from '../domain/rights/passSeason';
import type { Logger } from '../ports';
import type { RightsQuery } from '../rights/ports';
import type { MomentActionGroup, MomentActionRow } from '../scheduler/ports';
import type { NewNotif } from './ports';
import { eventPagePath, type CountryPages } from './zonePage';

export const NOTIF_LIVE_ACTION = 'notif-live';
/** Subjects read and inserted per page. */
export const LIVE_PAGE = 1_000;

export interface LiveCountry extends CountryPages {
  flagCode: string;
}

export interface LiveDeps {
  db(): Promise<RightsQuery>;
  /** Keyed bulk insert + `added` events (`notifications/service.ts`); answers the rows really inserted. */
  createMany(rows: readonly { subject: string; item: NewNotif }[]): Promise<number>;
  season(): SeasonCtx;
  /** The catalog country lookup by ISO valid at server time `now` (cached by the caller). */
  countryOf(now: number): Promise<(iso: string) => LiveCountry | undefined>;
  log: Logger;
}

export interface LiveRunResult {
  events: number;
  created: number;
}

/**
 * Subjects of one page: schedule holds the event, an active pass of `season`, `live` allowed. Holders are computed once
 * per statement (hash join), so the cost stays linear in passes + scheduled profiles (NFR-4).
 */
/** Subjects with an active pass of season `$2` (attached to the account, or an unattached pass of the guest's device). */
export const PASS_HOLDERS_CTE = `
WITH holders AS (
  SELECT x.attached_user_id::text AS subject FROM passes x
   WHERE ${coversSeasonSql('x.season', '$2')} AND x.attached_user_id IS NOT NULL AND x.revoked_at IS NULL AND x.erased_at IS NULL
  UNION
  SELECT u.id::text FROM users u JOIN passes x ON x.device_id = u.device_id
   WHERE u.is_anonymous AND ${coversSeasonSql('x.season', '$2')} AND x.attached_user_id IS NULL AND x.revoked_at IS NULL AND x.erased_at IS NULL
)`;
const PAGE_SQL = `${PASS_HOLDERS_CTE}
SELECT p.subject_id FROM profiles p
  JOIN holders h ON h.subject = p.subject_id
  LEFT JOIN notif_settings s ON s.subject = p.subject_id
 WHERE p.schedule @> ARRAY[$1]::text[] AND p.subject_id > $3
   AND COALESCE(s.enabled, true) AND COALESCE((s.kinds->>'live')::boolean, true)
   AND ($5::text IS NULL OR COALESCE((s.kinds->>$5)::boolean, $6::boolean))
   AND ($7::text IS NULL OR NOT EXISTS (SELECT 1 FROM notifications n WHERE n.subject = p.subject_id AND n.key = $7))
 ORDER BY p.subject_id
 LIMIT $4`;

/**
 * One keyed bulk insert per page of the subjects whose schedule holds `eventId`, with an active pass of `season` and
 * `live` allowed. `stream` = the class whose own switch must be on too; `unlessHas` = who has this item is left out.
 * Returns the rows inserted.
 */
export async function notifyScheduled(
  deps: Pick<LiveDeps, 'db' | 'createMany'>,
  item: NewNotif,
  eventId: string,
  season: string,
  opts: { stream?: NotifStreamClass; unlessHas?: string } = {},
): Promise<number> {
  const q = await deps.db();
  const toggle = opts.stream ? NOTIF_STREAM_SWITCH[opts.stream] : null;
  const byDefault = toggle ? DEFAULT_NOTIF_SETTINGS.kinds[toggle] : true;
  let created = 0;
  let after = '';
  for (;;) {
    const res = await q.query<{ subject_id: string }>(PAGE_SQL, [eventId, season, after, LIVE_PAGE, toggle, byDefault, opts.unlessHas ?? null]);
    const subjects = res.rows.map((r) => r.subject_id);
    if (subjects.length === 0) break;
    created += await deps.createMany(subjects.map((subject) => ({ subject, item })));
    after = subjects[subjects.length - 1] ?? after;
    if (subjects.length < LIVE_PAGE) break;
  }
  return created;
}

/** The event on its zone page (the page opens that event, like `countryHref`); unknown country → home. */
export function liveHref(country: LiveCountry | undefined, eventId: string): string {
  return country ? eventPagePath(country, eventId) : '/';
}

export async function runLive(group: MomentActionGroup, deps: LiveDeps): Promise<LiveRunResult> {
  const season = firstOpenSeason(group.now, deps.season());
  let countryOf: ((iso: string) => LiveCountry | undefined) | undefined;
  let events = 0;
  let created = 0;
  for (const m of group.moments) {
    if (m.kind !== 'event-reminder' || !m.eventId || m.hidden === true) continue;
    const midnight = m.at + HOWTO_BEFORE;
    // AC-36: never after the event's midnight, whatever the scheduler decided.
    if (!isInReminderWindow(group.now, midnight) || group.now >= midnight) continue;
    countryOf ??= await deps.countryOf(group.now);
    const iso = String(m.countryIso ?? '').toUpperCase();
    const country = countryOf(iso);
    const flagCode = country?.flagCode || iso;
    const eventId = m.eventId;
    const base = {
      id: notifKeys.live(season, eventId),
      kind: 'live' as const,
      season,
      params: { eventId, flagCode, midnight },
      href: liveHref(country, eventId),
      createdAt: group.now,
      ...(flagCode ? { flag: flagCode } : {}),
    };
    events += 1;
    created += await notifyScheduled(deps, base, eventId, season, { unlessHas: notifKeys.stream(season, eventId, 'main') });
  }
  deps.log.info({ event: 'notif_live', events, created, lateMs: group.lateMs });
  return { events, created };
}

/** The registry row; `depsOf` is resolved lazily on the first run (like `chat-met`). */
export function createLiveAction(depsOf: () => Promise<LiveDeps>): MomentActionRow {
  return {
    key: NOTIF_LIVE_ACTION,
    capability: 'SPEC-19',
    kinds: ['event-reminder'],
    late: { until: 'event-moment' },
    async run(group) {
      await runLive(group, await depsOf());
    },
  };
}
