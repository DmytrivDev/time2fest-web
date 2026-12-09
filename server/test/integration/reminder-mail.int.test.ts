/**
 * SPEC-19 W50 — the stream-start reminder letters (AC-59, AC-60, AC-61, AC-63, NFR-7, NFR-10, NFR-11) over the real
 * Postgres and the local Mailpit (never a live mailbox): `runReminderMail` with the process mail service.
 * - eligible account with 2 events of one midnight → ONE letter listing both, one-click headers, class reminder;
 *   unverified / no pass / toggle off / guest → none; two runs → still one (claim before send, AC-63);
 * - AC-60: a run 9 min after T−15 sends nothing and counts `reminder.skipped-late`;
 * - NFR-7: ceiling 100, sent 20, estimate 40 → alarm `mail/reminder-capacity`; a refused send raises it too and is not retried;
 * - NFR-10: no email, token or id in the log lines.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOWTO_BEFORE, type SeasonMoment } from '@time2fest/rules/time';
import { firstOpenSeason } from '../../src/domain/rights/passSeason';
import { seasonCtxOf } from '../../src/endpoints/deps';
import { unsubscribeKeyOfEnv } from '../../src/endpoints/unsubscribe';
import type { MailService } from '../../src/mail/ports';
import { NOTIF_REMINDER_MAIL_ACTION, runReminderMail, type ReminderDeps } from '../../src/notifications/reminderMail';
import { momentActionsFor } from '../../src/registries/moments';
import type { RightsQuery } from '../../src/rights/ports';
import type { MomentActionGroup } from '../../src/scheduler/ports';
import { MAILPIT_API, countMessages, waitForMessage } from '../support/mailpit';
import { testEmail } from '../support/testEmail';
import { bootHarness, captureLog, MIN, type Harness, type LogLine } from './scheduler-support';

describe('reminder mails at T−15', { timeout: 300_000 }, () => {
  let h: Harness;
  let a: SeasonMoment;
  let b: SeasonMoment;
  let season = '';
  let alarms: { code: string }[] = [];
  let lines: LogLine[] = [];
  let mailOverride: MailService | undefined;
  const orderSubjects: string[] = [];

  const group = (ms: readonly SeasonMoment[], now: number): MomentActionGroup => ({
    action: NOTIF_REMINDER_MAIL_ACTION,
    at: ms[0]?.at ?? now,
    moments: ms,
    consequenceId: `test:${randomUUID()}`,
    now,
    lateMs: Math.max(0, now - (ms[0]?.at ?? now)),
    runEpoch: 0,
  });
  const deps = (): ReminderDeps => ({
    db: async () => h.pool as unknown as RightsQuery,
    mail: () => mailOverride ?? h.deps.mail,
    from: () => 'Time2Fest <code@mail.time2fest.com>',
    siteUrl: () => 'https://time2fest.com',
    unsubscribeKey: () => unsubscribeKeyOfEnv(h.deps.env.vars, 'test'),
    season: () => seasonCtxOf(h.deps),
    countryOf: async () => (iso) => ({ slug: `land-${iso.toLowerCase()}`, name: { en: `Land ${iso}`, uk: `Земля ${iso}` } }),
    alarm: { raise: (x) => alarms.push({ code: x.code }) },
    log: captureLog(lines).log,
  });
  const run = (ms: readonly SeasonMoment[], now: number) => runReminderMail(group(ms, now), deps());

  async function account(o: { verified?: boolean; pass?: boolean; reminders?: boolean; guest?: boolean; schedule: string[] }): Promise<{ id: string; email: string }> {
    const id = randomUUID();
    const email = testEmail('rem');
    const device = `dev-${randomUUID()}`;
    await h.pool.query(
      `INSERT INTO users (id, name, email, email_verified, is_anonymous, device_id, updated_at) VALUES ($1, '', $2, $3, $4, $5, now())`,
      [id, email, o.verified ?? true, o.guest ?? false, device],
    );
    if (o.pass !== false) {
      if (o.guest) await h.pool.query(`INSERT INTO passes (season, source, grant_ref, device_id, issued_at) VALUES ($1, 'purchase', $2, $3, now())`, [season, `rem-${id}`, device]);
      else
        await h.pool.query(
          `INSERT INTO passes (season, source, grant_ref, attached_user_id, issued_at, attached_at) VALUES ($1, 'purchase', $2, $3::uuid, now(), now())`,
          [season, `rem-${id}`, id],
        );
    }
    await h.pool.query(`INSERT INTO profiles (subject_id, settings, schedule, updated_at) VALUES ($1, $2::jsonb, $3::text[], now())`, [
      id,
      JSON.stringify({ reminderEmails: o.reminders ?? true }),
      o.schedule,
    ]);
    return { id, email };
  }
  /** An order row of `subject` in `locale`, last updated at `updatedAt` (the reminder reads the newest one). */
  async function orderOf(subject: string, locale: string, updatedAt: number): Promise<void> {
    orderSubjects.push(subject);
    await h.pool.query(
      `INSERT INTO orders (id, client_id, subject, product_key, creem_product_id, price_cents, currency, price_version, status, consent_age18_at, consent_supply_at, consent_text_version, locale, return_path, created_at, updated_at)
       VALUES ($1, $2, $3, 'pass', 'prod_x', 700, 'USD', 1, 'paid', 1, 1, '2026-11-26', $4, '/pass', $5, $5)`,
      [randomUUID(), `c-${randomUUID()}`, subject, locale, updatedAt],
    );
  }
  const claims = async (id: string) => (await h.pool.query('SELECT outcome FROM reminder_mails WHERE subject = $1', [id])).rows;

  beforeAll(async () => {
    h = await bootHarness();
    const found = momentActionsFor('test').find((r) => r.key === NOTIF_REMINDER_MAIL_ACTION);
    expect(found?.late).toEqual({ within: 300_000 });
    const moments = await h.moments();
    const reminders = moments.filter((m) => m.kind === 'event-reminder' && m.eventId && m.hidden !== true);
    a = reminders[0] as SeasonMoment;
    // A second event of the same midnight (same instant).
    b = { ...a, eventId: `${a.eventId}-twin`, key: `${a.key}-twin` } as SeasonMoment;
    season = firstOpenSeason(a.at, seasonCtxOf(h.deps));
    await h.clock({ at: a.at, frozen: true });
  }, 120_000);

  afterAll(async () => {
    if (h && orderSubjects.length > 0) await h.pool.query('DELETE FROM orders WHERE subject = ANY($1::text[])', [orderSubjects]);
    await h?.close();
  }, 120_000);

  it('AC-59/AC-63: two events of one midnight → one letter listing both, one-click headers; a rerun and a second node add none', async () => {
    const ok = await account({ schedule: [String(a.eventId), String(b.eventId)] });
    const unverified = await account({ verified: false, schedule: [String(a.eventId)] });
    const free = await account({ pass: false, schedule: [String(a.eventId)] });
    const off = await account({ reminders: false, schedule: [String(a.eventId)] });
    const guest = await account({ guest: true, schedule: [String(a.eventId)] });
    lines = [];
    const first = await run([a, b], a.at);
    expect(first.sent).toBe(1);
    const msg = await waitForMessage(MAILPIT_API, ok.email);
    expect(msg.text).toContain(`Land ${String(a.countryIso).toUpperCase()}`);
    expect((msg.text.match(/\/country\//g) ?? []).length).toBe(2);
    expect(JSON.stringify(msg.headers).toLowerCase()).toContain('list-unsubscribe-post');
    expect(msg.text).toMatch(/https:\/\/time2fest\.com\/api\/unsubscribe\/reminders\?t=[A-Za-z0-9_-]+/);
    for (const x of [unverified, free, off, guest]) expect(await countMessages(MAILPIT_API, x.email)).toBe(0);
    // A second run and a second node (same claim table) → nothing more.
    expect((await run([a, b], a.at + 1_000)).sent).toBe(0);
    expect((await Promise.all([run([a, b], a.at + 2_000), run([a, b], a.at + 2_000)])).reduce((n, r) => n + r.sent, 0)).toBe(0);
    expect(await countMessages(MAILPIT_API, ok.email)).toBe(1);
    expect(await claims(ok.id)).toEqual([{ outcome: 'sent' }]);
    // NFR-10: no email, token or subject id in the log.
    const logged = JSON.stringify(lines);
    expect(logged).not.toContain(ok.email);
    expect(logged).not.toContain(ok.id);
    expect(logged).not.toMatch(/reminders\?t=/);
    expect(lines.some((l) => l.fields.metric === 'reminder.mails')).toBe(true);
  });

  it('AC-60: a run 9 min after T−15 sends nothing and counts reminder.skipped-late', async () => {
    const late = await account({ schedule: [String(a.eventId)] });
    lines = [];
    const out = await run([a], a.at + 9 * MIN);
    expect(out.sent).toBe(0);
    expect(lines.some((l) => l.fields.metric === 'reminder.skipped-late')).toBe(true);
    expect(await countMessages(MAILPIT_API, late.email)).toBe(0);
    expect(await claims(late.id)).toEqual([]);
  });

  it('after midnight nothing is sent', async () => {
    const x = await account({ schedule: [String(a.eventId)] });
    expect((await run([a], a.at + HOWTO_BEFORE)).sent).toBe(0);
    expect(await claims(x.id)).toEqual([]);
  });

  it('NFR-7: ceiling 100, sent 20, estimate 40 → alarm mail/reminder-capacity (letters still go)', async () => {
    const sentTo: string[] = [];
    mailOverride = {
      async send(m) {
        sentTo.push(m.to);
        return { ok: true, provider: 'fake' };
      },
      async countsToday() {
        return { primary: { sent: 20, ceiling: 100 }, fallback: { sent: 0, ceiling: 0 } };
      },
    };
    // The 40 estimate: a dedicated midnight whose schedule holds a fresh event id.
    const ev = `cap-${randomUUID()}`;
    const only = { ...a, eventId: ev, key: `${a.key}-${ev}` } as SeasonMoment;
    for (let i = 0; i < 40; i += 1) await account({ schedule: [ev] });
    alarms = [];
    const out = await run([only], a.at);
    expect(out.eligible).toBe(40);
    expect(alarms.filter((x) => x.code === 'mail/reminder-capacity')).toHaveLength(1);
    expect(sentTo).toHaveLength(40);
  });

  it('AC-61: a refused send (class reminder over 80 %) raises the alarm, stops, and is not retried', async () => {
    mailOverride = {
      async send() {
        return { ok: false, reason: 'unavailable' };
      },
    };
    const ev = `ref-${randomUUID()}`;
    const only = { ...a, eventId: ev, key: `${a.key}-${ev}` } as SeasonMoment;
    const x = await account({ schedule: [ev] });
    alarms = [];
    const out = await run([only], a.at);
    expect(out.sent).toBe(0);
    expect(alarms.map((y) => y.code)).toEqual(['mail/reminder-capacity']);
    expect(await claims(x.id)).toEqual([{ outcome: 'refused' }]);
    mailOverride = undefined;
    expect((await run([only], a.at + 1_000)).sent).toBe(0);
    expect(await countMessages(MAILPIT_API, x.email)).toBe(0);
  });

  it('SPEC-25 AC-40: the letter follows the latest order language (es then fr → French); a pass without an order → English', async () => {
    const ev = `loc-${randomUUID()}`;
    const only = { ...a, eventId: ev, key: `${a.key}-${ev}` } as SeasonMoment;
    const withOrders = await account({ schedule: [ev] });
    await orderOf(withOrders.id, 'es', 1_000);
    await orderOf(withOrders.id, 'fr', 2_000);
    const noOrder = await account({ schedule: [ev] });
    alarms = [];
    expect((await run([only], a.at)).sent).toBe(2);
    const fr = await waitForMessage(MAILPIT_API, withOrders.email);
    expect(fr.html).toContain('<html lang="fr"');
    expect(fr.subject).toContain('Nouvel An');
    expect(fr.text).toContain('https://time2fest.com/fr/');
    const en = await waitForMessage(MAILPIT_API, noOrder.email);
    expect(en.html).toContain('<html lang="en"');
    expect(en.subject).toContain('New Year');
    expect(en.text).not.toContain('time2fest.com/fr/');
  });
});
