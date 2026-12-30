/**
 * SQL of «Статистика» (owner decision 2026-12-30), ring 3 over the `RightsDb` port. Every statement runs in a short transaction
 * with its own time limit, so a slow moment of the database costs one missing block of the page and nothing else.
 */
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { CountryRow, DayCount, StatsAnswer, StatsSnapshot } from './schema';

export const STATEMENT_TIMEOUT_MS = 1_500;
/** Minutes of the charts are kept this long. */
const KEEP_MINUTES = 3 * 24 * 60;
/** The status of money that is going back or already went back. */
const REFUNDING = `('refundNeeded', 'refundRequested', 'refundDue')`;

export interface DayRow {
  day: string;
  metric: string;
  country: string;
  n: number;
  people: number;
}
export interface MinuteRow {
  metric: string;
  minute: number;
  n: number;
}

const num = (v: unknown): number => Number(v ?? 0);

export const limited = <T>(db: RightsDb, run: (q: RightsQuery) => Promise<T>): Promise<T> =>
  db.tx(async (q) => {
    await q.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
    return run(q);
  });

/** Totals so far: only a larger number replaces a stored one, so a repeated or late delivery changes nothing. */
export async function saveDays(q: RightsQuery, rows: readonly DayRow[]): Promise<void> {
  if (rows.length === 0) return;
  await q.query(
    `INSERT INTO site_stat_days AS t (day, metric, country, n, people)
     SELECT * FROM unnest($1::date[], $2::text[], $3::text[], $4::int[], $5::int[])
     ON CONFLICT (metric, day, country) DO UPDATE SET n = GREATEST(t.n, excluded.n), people = GREATEST(t.people, excluded.people)
     WHERE excluded.n > t.n OR excluded.people > t.people`,
    [rows.map((r) => r.day), rows.map((r) => r.metric), rows.map((r) => r.country), rows.map((r) => r.n), rows.map((r) => r.people)],
  );
}

export async function saveMinutes(q: RightsQuery, rows: readonly MinuteRow[]): Promise<void> {
  if (rows.length === 0) return;
  await q.query(
    `INSERT INTO site_stat_minutes AS t (metric, minute, n)
     SELECT * FROM unnest($1::text[], $2::int[], $3::int[])
     ON CONFLICT (metric, minute) DO UPDATE SET n = excluded.n WHERE excluded.n > t.n`,
    [rows.map((r) => r.metric), rows.map((r) => r.minute), rows.map((r) => r.n)],
  );
}

export const pruneMinutes = (q: RightsQuery, minute: number) => q.query('DELETE FROM site_stat_minutes WHERE minute < $1', [minute - KEEP_MINUTES]);

/** Notes a delivery of the edge; the answer is the switch. */
export async function delivered(q: RightsQuery, now: number, since: number | null): Promise<boolean> {
  const { rows } = await q.query(`UPDATE site_stats_state SET last_ms = $1, since_ms = COALESCE(since_ms, $2::bigint) WHERE id = 1 RETURNING enabled`, [now, since]);
  return rows[0]?.enabled !== false;
}

export async function readAnswer(q: RightsQuery): Promise<StatsAnswer> {
  const { rows } = await q.query('SELECT enabled, snapshot FROM site_stats_state WHERE id = 1');
  return { enabled: rows[0]?.enabled !== false, snapshot: (rows[0]?.snapshot as StatsSnapshot | null | undefined) ?? null };
}

export const isEnabled = async (q: RightsQuery): Promise<boolean> => (await q.query('SELECT enabled FROM site_stats_state WHERE id = 1')).rows[0]?.enabled !== false;

export async function setEnabled(q: RightsQuery, enabled: boolean): Promise<void> {
  await q.query('UPDATE site_stats_state SET enabled = $1 WHERE id = 1', [enabled]);
}

export async function saveSnapshot(q: RightsQuery, snapshot: StatsSnapshot): Promise<void> {
  await q.query('UPDATE site_stats_state SET snapshot = $1::jsonb, computed_ms = $2 WHERE id = 1', [JSON.stringify(snapshot), snapshot.at]);
}

export async function visitsOf(q: RightsQuery, today: string, yesterday: string): Promise<NonNullable<StatsSnapshot['visits']>> {
  const state = (await q.query('SELECT since_ms, last_ms FROM site_stats_state WHERE id = 1')).rows[0];
  const { rows } = await q.query(
    `SELECT country, count(*) AS days, sum(n) AS n, sum(people) AS people,
            sum(n) FILTER (WHERE day = $1::date) AS n1, sum(people) FILTER (WHERE day = $1::date) AS p1,
            sum(n) FILTER (WHERE day = $2::date) AS n2, sum(people) FILTER (WHERE day = $2::date) AS p2
     FROM site_stat_days WHERE metric = 'visits' GROUP BY country`,
    [today, yesterday],
  );
  const all = rows.find((r) => r.country === '*');
  const list = (n: string, p: string): CountryRow[] =>
    rows
      .filter((r) => r.country !== '*' && num(r[n]) > 0)
      .map((r) => ({ c: String(r.country), visits: num(r[n]), people: num(r[p]) }))
      .sort((a, b) => b.people - a.people || b.visits - a.visits || (a.c < b.c ? -1 : 1));
  const day = (n: string, p: string): DayCount => ({ visits: num(all?.[n]), people: num(all?.[p]) });
  return {
    since: state?.since_ms == null ? null : num(state.since_ms),
    lastAt: state?.last_ms == null ? null : num(state.last_ms),
    today: day('n1', 'p1'),
    yesterday: all?.n2 == null ? null : day('n2', 'p2'),
    total: { ...day('n', 'people'), days: num(all?.days) },
    countriesToday: list('n1', 'p1'),
    countriesTotal: list('n', 'people'),
  };
}

export async function accountsOf(q: RightsQuery, dayStart: number): Promise<NonNullable<StatsSnapshot['accounts']>> {
  const { rows } = await q.query(
    `SELECT count(*) AS total, count(*) FILTER (WHERE created_at >= to_timestamp($1::double precision / 1000)) AS today FROM users WHERE is_anonymous IS NOT TRUE`,
    [dayStart],
  );
  return { total: num(rows[0]?.total), today: num(rows[0]?.today) };
}

/** Paid orders by kind; money on its way back counts as returned; an erased account's payment is still a payment. Free passes apart. */
export async function passOf(q: RightsQuery, dayStart: number): Promise<NonNullable<StatsSnapshot['pass']>> {
  const orders = await q.query(
    `SELECT CASE WHEN o.status = 'refunded' OR o.internal IN ${REFUNDING} THEN 'refunded' WHEN g.order_id IS NOT NULL THEN 'gifted' ELSE 'bought' END AS kind,
            count(*) AS n, sum(o.price_cents) AS cents, count(*) FILTER (WHERE o.paid_at >= $1) AS today
     FROM orders o LEFT JOIN gifts g ON g.order_id = o.id WHERE o.status IN ('paid', 'refunded') GROUP BY 1`,
    [dayStart],
  );
  const free = await q.query(
    `SELECT count(*) FILTER (WHERE grant_ref LIKE 'streamer-invite:%') AS streamers, count(*) FILTER (WHERE source = 'admin') AS admin
     FROM passes WHERE revoked_at IS NULL AND (source = 'admin' OR grant_ref LIKE 'streamer-invite:%')`,
  );
  const of = (kind: string) => {
    const r = orders.rows.find((x) => x.kind === kind);
    return { count: num(r?.n), cents: num(r?.cents), today: num(r?.today) };
  };
  const { count, cents } = of('refunded');
  return { bought: of('bought'), gifted: of('gifted'), refunded: { count, cents }, freeStreamers: num(free.rows[0]?.streamers), freeAdmin: num(free.rows[0]?.admin) };
}

export async function sharesOf(q: RightsQuery, today: string, dayStart: number): Promise<NonNullable<StatsSnapshot['shares']>> {
  const { rows } = await q.query(
    `SELECT metric, sum(n) AS total, sum(n) FILTER (WHERE day = $1::date) AS today FROM site_stat_days WHERE metric LIKE 'share-%' GROUP BY metric`,
    [today],
  );
  const links = (await q.query('SELECT count(*) AS total, count(*) FILTER (WHERE created_at >= to_timestamp($1::double precision / 1000)) AS today FROM schedule_shares', [dayStart])).rows[0];
  const of = (metric: string) => {
    const r = rows.find((x) => x.metric === metric);
    return { total: num(r?.total), today: num(r?.today) };
  };
  return { routeLinks: { total: num(links?.total), today: num(links?.today) }, route: of('share-route'), passport: of('share-pass'), other: of('share-other') };
}

/** Comments per minute since `fromMinute` (index only). */
export async function commentMinutes(q: RightsQuery, fromMinute: number): Promise<{ minute: number; n: number }[]> {
  const { rows } = await q.query(
    `SELECT (created_at / 60000)::int AS minute, count(*) AS n FROM chat_messages WHERE kind = 'regular' AND created_at >= $1 GROUP BY 1`,
    [fromMinute * 60_000],
  );
  return rows.map((r) => ({ minute: num(r.minute), n: num(r.n) }));
}

/**
 * Comments ever written: chat messages are erased after a month, so each day's count is kept. The first pass counts every stored
 * day, later ones only the last two (`recent`).
 */
export async function commentsOf(q: RightsQuery, today: string, recent: readonly DayRow[]): Promise<NonNullable<StatsSnapshot['comments']>> {
  const known = await q.query(`SELECT 1 FROM site_stat_days WHERE metric = 'comments' LIMIT 1`);
  if (known.rows.length === 0) {
    await q.query(
      `INSERT INTO site_stat_days (day, metric, n)
       SELECT (to_timestamp(created_at / 1000.0) AT TIME ZONE 'Europe/Kyiv')::date, 'comments', count(*) FROM chat_messages WHERE kind = 'regular' GROUP BY 1
       ON CONFLICT DO NOTHING`,
    );
  } else await saveDays(q, recent);
  const { rows } = await q.query(`SELECT sum(n) AS total, sum(n) FILTER (WHERE day = $1::date) AS today FROM site_stat_days WHERE metric = 'comments'`, [today]);
  const hidden = await q.query(`SELECT count(*) AS n FROM chat_messages WHERE kind = 'regular' AND moderation = 'hidden'`);
  return { total: num(rows[0]?.total), today: num(rows[0]?.today), hidden: num(hidden.rows[0]?.n) };
}

export async function minutesOf(q: RightsQuery, metric: string, fromMinute: number): Promise<{ minute: number; n: number }[]> {
  const { rows } = await q.query('SELECT minute, n FROM site_stat_minutes WHERE metric = $1 AND minute >= $2', [metric, fromMinute]);
  return rows.map((r) => ({ minute: num(r.minute), n: num(r.n) }));
}

/** Letters of all counted days (UTC days, as the mail provider counts them). */
export async function mailTotalOf(q: RightsQuery): Promise<{ total: number; since: number | null }> {
  const { rows } = await q.query(`SELECT sum(n) AS total, extract(epoch FROM min(day)) * 1000 AS since FROM site_stat_days WHERE metric = 'mail'`);
  return { total: num(rows[0]?.total), since: rows[0]?.since == null ? null : num(rows[0].since) };
}
