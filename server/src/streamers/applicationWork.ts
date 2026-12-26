/**
 * What the server does about an application of `/apply/` (owner decision 2026-12-26), ring 3: the ONE path of the owner's
 * decision for the Telegram bot and the dashboard (`ops streamers:applications`), and the letter with the link.
 *
 * - The application stays in the private R2 bucket (`applications.ts`); the table `streamer_application_work` has one row per
 *   application without personal data. Every change happens under the row's lock, so a double tap, the bot together with the
 *   dashboard, or a repeat after a failure give one code and one letter.
 * - The decision object in R2 (`decision/<id>.json`) is a copy for the dashboard, written after the row (`store`).
 * - The letter: the row is claimed (`sending`) BEFORE the send. A clear refusal is tried again later; a send without a clear
 *   answer (a timeout, a crash) is never repeated by itself: the owner sees «unknown» and decides.
 * - A decision made by the dashboard before this code (an object without a row) is taken over as it is, without a letter.
 * Times are real time (`wall`), not the site clock. Names, emails, codes and links never reach a log line.
 */
import { createHash } from 'node:crypto';
import { APPLY_KEYS, CHANNEL_NAME_MAX, platformOfUrl, streamerInviteLink, type StoredApplication } from '@time2fest/contracts';
import type { InviteInput } from '../domain/streamers/invites';
import type { InfoMailResult, MailService } from '../mail/ports';
import { streamerApprovedMail } from '../mail/templates/streamerApproved';
import type { Alarm } from '../ports';
import type { RightsDb, RightsQuery } from '../rights/ports';
import { forgetApplicant, readText, type ApplicationsBucket } from './applications';
import type { StreamersService } from './service';
import { isUuid, streamersStore } from './store';

export const APPLICATION_ID = /^[0-9a-f]{32}$/;
export type ApplicationAction = 'approve' | 'reject' | 'reopen' | 'resend';
export type ApplicationBy = 'telegram' | 'dashboard';
export type ApplicationState = 'new' | 'approved' | 'rejected';
export type ApplicationRefusal = 'gone' | 'changed' | 'approved' | 'rejected' | 'invite-used' | 'invite-revoked' | 'mail-sent';
export type MailState = 'due' | 'sending' | 'sent' | 'failed';

export interface WorkRow {
  id: string;
  state: ApplicationState;
  rev: number;
  storedRev: number;
  notifyAt: number | null;
  messageId: number | null;
  shown: string | null;
  shownRev: number;
  mailState: MailState | null;
  mailReason: string | null;
  mailAt: number | null;
  erasedAt: number | null;
}
export type DecideResult = { ok: true; state: ApplicationState; repeated: boolean } | { ok: false; refusal: ApplicationRefusal };

/** The copy of the row in R2; `by` and `mail` are absent in the objects written by the dashboard itself. */
interface StoredDecision {
  state: 'approved' | 'rejected';
  at: number;
  by?: ApplicationBy;
  code?: string;
  link?: string;
  mail?: { state: MailState; at?: number; reason?: string };
}

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Pauses before a refused letter is tried again; after the last one it is given up. */
export const MAIL_RETRY_MS = [MIN, 5 * MIN, 30 * MIN, 2 * HOUR] as const;
const NO_ROOM_RETRY_MS = 30 * MIN;
const MAIL_GIVE_UP_MS = 24 * HOUR;
/** A letter claimed this long ago has no process behind it any more. */
export const MAIL_STUCK_MS = 5 * MIN;
const MAIL_BATCH = 10;

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const s = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const rowOf = (r: Record<string, unknown>): WorkRow => ({
  id: String(r.id),
  state: r.state as ApplicationState,
  rev: Number(r.rev),
  storedRev: Number(r.stored_rev),
  notifyAt: n(r.notify_at),
  messageId: n(r.message_id),
  shown: s(r.shown),
  shownRev: Number(r.shown_rev),
  mailState: s(r.mail_state) as MailState | null,
  mailReason: s(r.mail_reason),
  mailAt: n(r.mail_at),
  erasedAt: n(r.erased_at),
});
const COLS = 'id, state, rev, stored_rev, notify_at, message_id, shown, shown_rev, mail_state, mail_reason, mail_at, erased_at';

/** Which applicant a button was about: another person of the same channel may take the application over after an erasure. */
export const applicantTag = (app: Pick<StoredApplication, 'id' | 'at' | 'channelUrl'>): string =>
  createHash('sha256').update(`${app.id}:${app.at}:${app.channelUrl}`).digest('hex').slice(0, 8);

/** The invitation of an application: the channel name greets the person and becomes the nick, cut to what an invitation takes. */
export function inviteOfApplication(app: StoredApplication): InviteInput {
  let name = '';
  for (const ch of app.channelName) {
    if ((name + ch).length > CHANNEL_NAME_MAX) break;
    name += ch;
  }
  name = name.trim();
  return { nick: name, platform: platformOfUrl(app.channelUrl), channelName: name, channelUrl: app.channelUrl, locale: app.locale };
}

const LOCK = `SELECT ${COLS} FROM streamer_application_work WHERE id = $1 FOR UPDATE`;

export interface ApplicationWorkDeps {
  db(): Promise<RightsDb>;
  bucket(): ApplicationsBucket | null;
  streamers: Pick<StreamersService, 'issueForApplication'>;
  mail(): MailService | undefined;
  /** The site the links lead to. */
  siteUrl(): string;
  alarm: Alarm;
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
  wall?: () => number;
}

export type ApplicationWork = ReturnType<typeof createApplicationWork>;

export function createApplicationWork(deps: ApplicationWorkDeps) {
  const wall = deps.wall ?? Date.now;
  const bucket = (): ApplicationsBucket => {
    const b = deps.bucket();
    if (!b) throw new Error('applications: no bucket');
    return b;
  };
  const key = (kind: keyof typeof APPLY_KEYS, id: string): string => `${bucket().prefix}${APPLY_KEYS[kind]}${id}${kind === 'app' || kind === 'decision' ? '.json' : ''}`;

  async function read<T>(k: string): Promise<T | null> {
    const raw = await readText(bucket().objects, k);
    return raw === null ? null : (JSON.parse(raw) as T);
  }
  const application = (id: string): Promise<StoredApplication | null> => read<StoredApplication>(key('app', id));
  const remove = async (k: string): Promise<void> => {
    const { objects } = bucket();
    if (!objects.delete) throw new Error('applications: the store cannot delete');
    await objects.delete(k);
  };

  async function row(id: string): Promise<WorkRow | null> {
    const r = await (await deps.db()).query(`SELECT ${COLS} FROM streamer_application_work WHERE id = $1`, [id]);
    return r.rows[0] === undefined ? null : rowOf(r.rows[0]);
  }

  /** The row under its lock; made when missing. A decision the dashboard wrote into R2 itself is taken over, without a letter. */
  async function lock(q: RightsQuery, id: string): Promise<WorkRow> {
    const at = wall();
    await q.query('INSERT INTO streamer_application_work (id, created_at) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, at]);
    const have = rowOf((await q.query(LOCK, [id])).rows[0]!);
    if (have.state !== 'new' || have.erasedAt !== null || have.storedRev < have.rev) return have;
    const old = await read<StoredDecision>(key('decision', id));
    if (old?.state !== 'approved' && old?.state !== 'rejected') return have;
    const invite = old.code ? await streamersStore.inviteByCode(q, old.code) : null;
    // The dashboard issued it for this very application (not an older gift of the channel): the page says so too.
    const app = invite ? await application(id) : null;
    if (invite && app && invite.createdAt >= app.at) await q.query(`UPDATE streamer_invites SET origin = 'application' WHERE id = $1::uuid`, [invite.id]);
    const r = await q.query(
      `UPDATE streamer_application_work SET state = $2, decided_at = $3, decided_by = 'dashboard', invite_id = $4::uuid, notify_at = COALESCE(notify_at, $5),
         rev = rev + 1, stored_rev = rev + 1 WHERE id = $1 RETURNING ${COLS}`,
      [id, old.state, Number(old.at) || at, invite?.id ?? null, at],
    );
    return rowOf(r.rows[0]!);
  }

  /** Copies the row's decision into R2 for the dashboard; under the lock, so an older state never replaces a newer one. */
  async function store(id: string): Promise<void> {
    await (await deps.db()).tx(async (q) => {
      const r = (await q.query(`SELECT w.*, w.invite_id::text AS invite FROM streamer_application_work w WHERE w.id = $1 FOR UPDATE`, [id])).rows[0];
      if (!r || Number(r.stored_rev) >= Number(r.rev)) return;
      const have = rowOf(r);
      if (have.state === 'new') await remove(key('decision', id));
      // An application that is gone leaves no decision behind.
      else {
        const app = await application(id);
        if (app) {
        const code = await codeOf(q, r.invite);
        const decision: StoredDecision = {
          state: have.state,
          at: Number(r.decided_at),
          by: r.decided_by as ApplicationBy,
          ...(code !== null ? { code, link: streamerInviteLink(deps.siteUrl(), app.locale, code) } : {}),
          ...(have.mailState ? { mail: { state: have.mailState, ...(have.mailAt !== null ? { at: have.mailAt } : {}), ...(have.mailReason ? { reason: have.mailReason } : {}) } } : {}),
        };
        await bucket().objects.put(key('decision', id), JSON.stringify(decision), 'application/json');
        }
      }
      await q.query('UPDATE streamer_application_work SET stored_rev = $2 WHERE id = $1', [id, have.rev]);
    });
  }
  const codeOf = async (q: RightsQuery, id: unknown): Promise<string | null> => {
    if (typeof id !== 'string' || !isUuid(id)) return null;
    return (await q.query<{ code: string }>('SELECT code FROM streamer_invites WHERE id = $1::uuid AND erased_at IS NULL', [id])).rows[0]?.code ?? null;
  };
  /** The row is what counts; a copy that failed is written by the next pass of the worker. */
  const storeSoon = (id: string): Promise<void> => store(id).catch(() => deps.log.warn({ event: 'streamer-application', result: 'copy-failed' }));

  async function decide(input: { id: string; action: ApplicationAction; by: ApplicationBy; tag?: string }): Promise<DecideResult> {
    const { id, action, by } = input;
    const refuse = (refusal: ApplicationRefusal): DecideResult => ({ ok: false, refusal });
    if (!APPLICATION_ID.test(id) || !(await application(id))) return refuse('gone');
    const result = await (await deps.db()).tx(async (q): Promise<DecideResult> => {
      const have = await lock(q, id);
      const app = await application(id);
      if (!app || have.erasedAt !== null) return refuse('gone');
      if (input.tag !== undefined && input.tag !== applicantTag(app)) return refuse('changed');
      const at = wall();
      const same = (): DecideResult => ({ ok: true, state: have.state, repeated: true });
      switch (action) {
        case 'approve': {
          if (have.state === 'approved') return same();
          if (have.state === 'rejected') return refuse('rejected');
          const invite = await deps.streamers.issueForApplication(q, inviteOfApplication(app));
          if (invite.revokedAt !== null) return refuse('invite-revoked');
          if (invite.usedAt !== null || invite.erasedAt !== null) return refuse('invite-used');
          await q.query(
            `UPDATE streamer_application_work SET state = 'approved', decided_at = $2, decided_by = $3, invite_id = $4::uuid, rev = rev + 1,
               mail_state = 'due', mail_reason = NULL, mail_attempts = 0, mail_since = $2, mail_next_at = $2 WHERE id = $1`,
            [id, at, by, invite.id],
          );
          return { ok: true, state: 'approved', repeated: false };
        }
        case 'reject':
          if (have.state === 'approved') return refuse('approved');
          if (have.state === 'rejected') return same();
          await q.query(`UPDATE streamer_application_work SET state = 'rejected', decided_at = $2, decided_by = $3, rev = rev + 1 WHERE id = $1`, [id, at, by]);
          return { ok: true, state: 'rejected', repeated: false };
        case 'reopen':
          // An issued code stays valid, so it is never hidden behind another state.
          if (have.state === 'approved') return refuse('approved');
          if (have.state === 'new') return same();
          await q.query(`UPDATE streamer_application_work SET state = 'new', decided_at = NULL, decided_by = NULL, rev = rev + 1 WHERE id = $1`, [id]);
          return { ok: true, state: 'new', repeated: false };
        case 'resend':
          if (have.state !== 'approved') return refuse(have.state === 'rejected' ? 'rejected' : 'changed');
          if (have.mailState === 'sent') return refuse('mail-sent');
          if (have.mailState !== 'failed') return same();
          await q.query(`UPDATE streamer_application_work SET mail_state = 'due', mail_reason = NULL, mail_attempts = 0, mail_since = $2, mail_next_at = $2, rev = rev + 1 WHERE id = $1`, [id, at]);
          return { ok: true, state: 'approved', repeated: false };
      }
    });
    if (result.ok && !result.repeated) deps.log.info({ event: 'metric', metric: 'streamers.applications', result: action, by });
    await storeSoon(id);
    return result;
  }

  /** Everything about the application is erased on the person's request; an activated pass stays with its account. */
  async function erase(id: string): Promise<boolean> {
    if (!APPLICATION_ID.test(id)) return false;
    return (await deps.db()).tx(async (q) => {
      await q.query(LOCK, [id]);
      const app = await application(id);
      if (!app) return false;
      for (const email of new Set([app, ...(app.also ?? [])].map((x) => x.email))) await remove(key('mail', createHash('sha256').update(email).digest('hex')));
      await remove(key('decision', id));
      await remove(key('app', id));
      await forgetApplicant(q, id, true, wall());
      return true;
    });
  }

  // ---- the letter ----

  async function settle(id: string, res: InfoMailResult): Promise<void> {
    const db = await deps.db();
    const at = wall();
    if (res.ok) {
      await db.query(`UPDATE streamer_application_work SET mail_state = 'sent', mail_reason = NULL, mail_at = $2, rev = rev + 1 WHERE id = $1 AND mail_state = 'sending'`, [id, at]);
      deps.log.info({ event: 'metric', metric: 'streamers.applicationMail', result: 'sent' });
      return;
    }
    const m = (await db.query('SELECT mail_attempts, mail_since FROM streamer_application_work WHERE id = $1', [id])).rows[0];
    if (!m) return;
    const attempts = Number(m.mail_attempts);
    const wait = res.reason === 'refused' ? MAIL_RETRY_MS[attempts - 1] : res.reason === 'no-room' && at - Number(m.mail_since) < MAIL_GIVE_UP_MS ? NO_ROOM_RETRY_MS : undefined;
    const done = await db.query(
      `UPDATE streamer_application_work SET mail_state = $2, mail_reason = $3, mail_next_at = $4, rev = rev + 1,
         mail_attempts = CASE WHEN $3 = 'no-room' THEN mail_attempts - 1 ELSE mail_attempts END WHERE id = $1 AND mail_state = 'sending'`,
      [id, wait === undefined ? 'failed' : 'due', res.reason, wait === undefined ? null : at + wait],
    );
    deps.log.warn({ event: 'metric', metric: 'streamers.applicationMail', result: res.reason });
    // The edited message is silent, so a letter that will not go by itself is told aloud.
    if (wait === undefined && done.rowCount > 0) deps.alarm.raise({ level: 'page', source: 'streamers', code: 'streamers/application-mail-failed', details: { reason: res.reason } });
  }

  async function sendOne(id: string): Promise<void> {
    const db = await deps.db();
    const at = wall();
    const claim = await db.query<{ invite: string | null }>(
      `UPDATE streamer_application_work SET mail_state = 'sending', mail_attempts = mail_attempts + 1, mail_next_at = $2
        WHERE id = $1 AND state = 'approved' AND erased_at IS NULL AND mail_state = 'due' AND mail_next_at <= $2 RETURNING invite_id::text AS invite`,
      [id, at],
    );
    if (claim.rows[0] === undefined) return;
    let message;
    try {
      const [app, code] = [await application(id), await codeOf(db, claim.rows[0].invite)];
      // Deleted between the decision and the letter: nobody to write to.
      if (!app || code === null) {
        await db.query(`UPDATE streamer_application_work SET mail_state = NULL, mail_next_at = NULL, rev = rev + 1 WHERE id = $1`, [id]);
        return;
      }
      message = streamerApprovedMail({ app, link: streamerInviteLink(deps.siteUrl(), app.locale, code), siteUrl: deps.siteUrl() });
    } catch (err) {
      // Nothing was sent yet: the letter simply waits for the next pass.
      await db.query(`UPDATE streamer_application_work SET mail_state = 'due', mail_attempts = mail_attempts - 1, mail_next_at = $2 WHERE id = $1 AND mail_state = 'sending'`, [id, at + MIN]);
      throw err;
    }
    const mail = deps.mail();
    await settle(id, mail?.sendInfo ? await mail.sendInfo(message).catch((): InfoMailResult => ({ ok: false, reason: 'unknown' })) : { ok: false, reason: 'no-channel' });
    await storeSoon(id);
  }

  /** Letters that are due, one by one; `only` - this application at once. */
  async function sendMail(only?: string): Promise<void> {
    if (only !== undefined) return sendOne(only);
    const db = await deps.db();
    const at = wall();
    const stuck = await db.query<{ id: string }>(`SELECT id FROM streamer_application_work WHERE mail_state = 'sending' AND mail_next_at < $1`, [at - MAIL_STUCK_MS]);
    for (const { id } of stuck.rows) await settle(id, { ok: false, reason: 'unknown' });
    const due = await db.query<{ id: string }>(`SELECT id FROM streamer_application_work WHERE mail_state = 'due' AND mail_next_at <= $1 ORDER BY mail_next_at LIMIT ${MAIL_BATCH}`, [at]);
    for (const { id } of due.rows) await sendOne(id);
  }

  return {
    application,
    row,
    decide,
    erase,
    sendMail,

    /** Every row (the worker reads them all: at most the edge's `APPLY_TOTAL_MAX`). */
    async rows(): Promise<WorkRow[]> {
      return (await (await deps.db()).query(`SELECT ${COLS} FROM streamer_application_work ORDER BY created_at, id`)).rows.map(rowOf);
    },

    /** Decision copies that are behind their rows. */
    async storePending(): Promise<void> {
      const r = await (await deps.db()).query<{ id: string }>('SELECT id FROM streamer_application_work WHERE stored_rev < rev AND erased_at IS NULL LIMIT 50');
      for (const { id } of r.rows) await store(id);
    },

    /**
     * Compares the bucket with the rows: a new application gets its row, a decision made by the dashboard itself is taken over,
     * a row without an application (60 days are over) is marked for cleaning. Returns when each application last changed.
     */
    async scan(): Promise<Map<string, number>> {
      const { objects, prefix } = bucket();
      if (!objects.list) throw new Error('applications: the store cannot list');
      const idOf = (k: string, kind: 'app' | 'decision') => k.slice(prefix.length + APPLY_KEYS[kind].length).replace(/\.json$/, '');
      // Rows first: an application stored after this read is simply seen by the next scan.
      const have = new Map((await this.rows()).map((r) => [r.id, r]));
      const apps = new Map((await objects.list(`${prefix}${APPLY_KEYS.app}`)).map((o) => [idOf(o.key, 'app'), o.lastModified]).filter((e): e is [string, number] => APPLICATION_ID.test(String(e[0]))));
      const decided = new Set((await objects.list(`${prefix}${APPLY_KEYS.decision}`)).map((o) => idOf(o.key, 'decision')));
      const db = await deps.db();
      for (const id of apps.keys()) {
        const r = have.get(id);
        if (!r || (r.state === 'new' && r.erasedAt === null && r.storedRev >= r.rev && decided.has(id))) await db.tx((q) => lock(q, id));
      }
      for (const r of have.values()) if (!apps.has(r.id) && r.erasedAt === null) await db.query('UPDATE streamer_application_work SET erased_at = $2, rev = rev + 1 WHERE id = $1 AND erased_at IS NULL', [r.id, wall()]);
      return apps;
    },

    // ---- the Telegram message ----

    /** Taken before the send, so a restart never sends a second message. */
    async claimNotice(id: string): Promise<boolean> {
      return (await (await deps.db()).query(`UPDATE streamer_application_work SET notify_at = $2 WHERE id = $1 AND notify_at IS NULL AND state = 'new' AND erased_at IS NULL`, [id, wall()])).rowCount > 0;
    },
    /** The message certainly did not go: the next pass tries again. */
    async releaseNotice(id: string): Promise<void> {
      await (await deps.db()).query('UPDATE streamer_application_work SET notify_at = NULL WHERE id = $1 AND message_id IS NULL', [id]);
    },
    /** Messages sent without a clear answer, told once. */
    async lostNotices(before: number): Promise<number> {
      return (await (await deps.db()).query(`UPDATE streamer_application_work SET notify_lost = true WHERE notify_at < $1 AND message_id IS NULL AND NOT notify_lost AND state = 'new' AND erased_at IS NULL`, [before])).rowCount;
    },
    async saveMessage(id: string, messageId: number, shown: string, rev: number): Promise<void> {
      await (await deps.db()).query('UPDATE streamer_application_work SET message_id = $2, shown = $3, shown_rev = $4 WHERE id = $1', [id, messageId, shown, rev]);
    },
    async dropRow(id: string): Promise<void> {
      await (await deps.db()).query('DELETE FROM streamer_application_work WHERE id = $1 AND erased_at IS NOT NULL', [id]);
    },
  };
}
