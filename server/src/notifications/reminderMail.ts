/**
 * The stream-start reminder mail job (SPEC-19 [П-11], W50; AC-59, AC-60, AC-61, AC-63, NFR-7, NFR-10, NFR-11).
 * One moments-registry row `notif-reminder-mail` on `event-reminder` (T−15), late rule `{within: 300 000}`: a run more than
 * 5 min late sends nothing (metric `reminder.skipped-late`). One call per instant: all the events of that midnight are
 * grouped per eligible account (not a guest, verified email, active pass of the season, `profiles.settings.reminderEmails`
 * on) and ONE letter lists them. The claim `reminder_mails (subject, season, midnight_ms)` is inserted BEFORE the send
 * (`ON CONFLICT DO NOTHING`): a second run or a second node finds it taken and sends nothing (AC-63). A refused or failed
 * send is never retried (AC-61); the refusal of class `reminder` raises alarm `mail/reminder-capacity`.
 * Only stream-start reminders are mailed: never `pay`/`account` kinds. Emails, tokens and texts are never logged.
 */
import { HOWTO_BEFORE } from '@time2fest/rules/time';
import { isCapacityShort } from '../domain/notifications/capacity';
import { encodeUnsubscribe } from '../domain/notifications/unsubscribe';
import { firstOpenSeason, type SeasonCtx } from '../domain/rights/passSeason';
import type { Logger } from '../ports';
import type { MailService } from '../mail/ports';
import { reminderMail, reminderMailId } from '../mail/templates/reminder';
import { consentMailLocale, sitePage } from '../mail/templates/passPurchaseConsent';
import type { RightsQuery } from '../rights/ports';
import type { MomentActionGroup, MomentActionRow } from '../scheduler/ports';
import { PASS_HOLDERS_CTE } from './live';
import { eventPagePath, type CountryPages } from './zonePage';

export const NOTIF_REMINDER_MAIL_ACTION = 'notif-reminder-mail';
/** A run later than this after T−15 sends nothing (AC-60). */
export const REMINDER_LATE_MS = 300_000;
export const REMINDER_PAGE = 500;
const SEND_CHUNK = 10;

export interface ReminderCountry extends CountryPages {
  /** Names by locale (uk/en/es/fr), as in the catalog. */
  name: Readonly<Record<string, string | null | undefined>>;
}

/**
 * The country name in the letter's locale: the catalog name of that locale, else `Intl.DisplayNames` by ISO (what the site
 * uses for non-uk names), else the catalog `en`, else the slug. Never the Ukrainian name in a non-uk letter.
 */
export function reminderCountryName(locale: string, iso: string, c: ReminderCountry): string {
  const own = c.name[locale];
  // The stored catalog keeps a missing translation as `null`, not as an absent key.
  if (own) return own;
  if (locale === 'uk') return c.name.en || c.slug;
  try {
    const shown = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' }).of(iso);
    if (shown !== undefined && shown !== '') return shown;
  } catch {
    // an unknown ISO code or no ICU data: fall through to the catalog `en`
  }
  return c.name.en || c.slug;
}

export interface ReminderDeps {
  db(): Promise<RightsQuery>;
  /** `undefined` without a mail service (nothing is claimed then). */
  mail(): MailService | undefined;
  from(): string;
  siteUrl(): string;
  /** The unsubscribe key (`unsubscribeKeyOf(T2F_AUTH_SECRET)`). */
  unsubscribeKey(): Buffer;
  season(): SeasonCtx;
  countryOf(now: number): Promise<(iso: string) => ReminderCountry | undefined>;
  /** The city of an event in the letter's language; optional — without it the letter shows no city line. */
  cityOf?(now: number): Promise<(eventId: string, locale: 'uk' | 'en' | 'es' | 'fr') => string | undefined>;
  alarm: { raise(a: { level: 'page' | 'log'; source: string; code: string; details?: Record<string, unknown> }): void };
  log: Logger;
}

export interface ReminderRunResult {
  eligible: number;
  sent: number;
  skipped: number;
}

const WHERE = `
  FROM profiles p
  JOIN holders h ON h.subject = p.subject_id
  JOIN users u ON u.id::text = p.subject_id
 WHERE NOT COALESCE(u.is_anonymous, false) AND u.email_verified AND u.email <> ''
   AND p.settings->>'reminderEmails' = 'true' AND p.schedule && $1::text[]`;
const COUNT_SQL = `${PASS_HOLDERS_CTE} SELECT count(*)::int AS n ${WHERE}`;
const PAGE_SQL = `${PASS_HOLDERS_CTE}
SELECT p.subject_id, u.email, ARRAY(SELECT e FROM unnest(p.schedule) e WHERE e = ANY($1::text[])) AS events,
       (SELECT o.locale FROM orders o WHERE o.subject = p.subject_id ORDER BY o.updated_at DESC LIMIT 1) AS locale
  ${WHERE.replace('WHERE', 'WHERE p.subject_id > $3 AND')}
 ORDER BY p.subject_id LIMIT $4`;

interface Recipient extends Record<string, unknown> {
  subject_id: string;
  email: string;
  events: string[];
  locale: string | null;
}

export async function runReminderMail(group: MomentActionGroup, deps: ReminderDeps): Promise<ReminderRunResult> {
  const result: ReminderRunResult = { eligible: 0, sent: 0, skipped: 0 };
  const metric = (name: string, extra: Record<string, unknown> = {}) => deps.log.info({ event: 'metric', metric: name, ...extra });
  // AC-60: more than 5 min after T−15 → no letter (the scheduler's late rule filters first; this is the same check).
  if (group.lateMs > REMINDER_LATE_MS || group.now - group.at > REMINDER_LATE_MS) {
    metric('reminder.skipped-late', { lateMs: group.lateMs });
    return result;
  }
  const events = new Map<string, string>(); // eventId -> country iso, in group order
  let midnight = 0;
  for (const m of group.moments) {
    if (m.kind !== 'event-reminder' || !m.eventId || m.hidden === true) continue;
    const mid = m.at + HOWTO_BEFORE;
    if (group.now >= mid) continue;
    midnight = mid;
    events.set(m.eventId, String(m.countryIso ?? '').toUpperCase());
  }
  if (events.size === 0) return result;
  const svc = deps.mail();
  if (svc === undefined) return result;
  const sender: MailService = svc;
  const season = firstOpenSeason(group.now, deps.season());
  const eventIds = [...events.keys()];
  const q = await deps.db();

  const count = (await q.query<{ n: number }>(COUNT_SQL, [eventIds, season])).rows[0]?.n ?? 0;
  result.eligible = count;
  if (count === 0) return result;
  let alarmed = false;
  const alarm = () => {
    if (alarmed) return;
    alarmed = true;
    deps.alarm.raise({ level: 'log', source: 'mail', code: 'mail/reminder-capacity' });
  };
  try {
    const counts = await svc.countsToday?.();
    if (counts !== undefined && isCapacityShort(count, counts.primary)) alarm();
  } catch {
    // A failed counter read never stops the letters.
  }

  const countryOf = await deps.countryOf(group.now);
  const cityOf = deps.cityOf ? await deps.cityOf(group.now) : () => undefined;
  const key = deps.unsubscribeKey();
  const site = deps.siteUrl();
  let refused = false;
  let refusedCount = 0;

  async function one(r: Recipient): Promise<void> {
    const claim = await q.query(
      'INSERT INTO reminder_mails (subject, season, midnight_ms, claimed_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING 1 AS ok',
      [r.subject_id, season, midnight, group.now],
    );
    if (claim.rows.length === 0) {
      result.skipped += 1;
      return;
    }
    const locale = consentMailLocale(r.locale);
    const list = r.events.flatMap((eventId) => {
      const c = countryOf(events.get(eventId) ?? '');
      if (c === undefined) return [];
      const name = reminderCountryName(locale, events.get(eventId) ?? '', c);
      // Five places of the United States in one letter differ only by the city.
      const city = cityOf(eventId, locale) || undefined;
      return [{ name, iso: events.get(eventId) ?? '', url: sitePage(site, locale, eventPagePath(c, eventId)), city }];
    });
    let outcome = 'sent';
    if (list.length === 0) {
      outcome = 'no-events';
    } else {
      const id = reminderMailId(key, r.subject_id, season, midnight);
      const res = await sender.send(
        reminderMail({
          id,
          from: deps.from(),
          to: r.email,
          locale,
          events: list,
          unsubscribeUrl: `${site}/api/unsubscribe/reminders?t=${encodeUnsubscribe(r.subject_id, key)}`,
          siteUrl: site,
          midnightMs: midnight,
        }),
      );
      if (res.ok) result.sent += 1;
      else if (res.reason === 'unavailable') {
        outcome = 'refused';
        refused = true;
        refusedCount += 1;
        alarm();
      } else outcome = 'recipient';
    }
    await q.query('UPDATE reminder_mails SET sent_at = $4, outcome = $5 WHERE subject = $1 AND season = $2 AND midnight_ms = $3', [
      r.subject_id,
      season,
      midnight,
      group.now,
      outcome,
    ]);
  }

  let after = '';
  while (!refused) {
    const page = (await q.query<Recipient>(PAGE_SQL, [eventIds, season, after, REMINDER_PAGE])).rows;
    if (page.length === 0) break;
    for (let i = 0; i < page.length && !refused; i += SEND_CHUNK) {
      await Promise.all(
        page.slice(i, i + SEND_CHUNK).map((r) =>
          one(r).catch((err: unknown) => {
            deps.log.warn({ event: 'reminder.error', err: err instanceof Error ? err.name : 'error' });
          }),
        ),
      );
    }
    after = page[page.length - 1]?.subject_id ?? after;
    if (page.length < REMINDER_PAGE) break;
  }
  if (result.sent > 0) metric('reminder.sent', { count: result.sent });
  if (refusedCount > 0) metric('reminder.refused', { count: refusedCount });
  metric('reminder.mails', { eligible: result.eligible, sent: result.sent, skipped: result.skipped });
  deps.log.info({ event: 'notif_reminder_mail', events: eventIds.length, eligible: result.eligible, sent: result.sent, lateMs: group.lateMs });
  return result;
}

/** The registry row; `depsOf` is resolved lazily on the first run. */
export function createReminderMailAction(depsOf: () => Promise<ReminderDeps>): MomentActionRow {
  return {
    key: NOTIF_REMINDER_MAIL_ACTION,
    capability: 'SPEC-19',
    kinds: ['event-reminder'],
    late: { within: REMINDER_LATE_MS },
    async run(group) {
      await runReminderMail(group, await depsOf());
    },
  };
}
