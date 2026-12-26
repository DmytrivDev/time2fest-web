/**
 * Subject data of Streamer Pass applications (owner decision 2026-12-26). The edge Worker stores an application from
 * `/apply/` in the private R2 bucket of its own state (`workers/edge/src/streamerApply.ts`), not in the database; an
 * account finds its application by the account's email address (the marker `mail/<sha256 of the email>` holds the id).
 * - export: the person's own entries - channel, names, email, time; never another applicant of the same channel.
 * - erase / anonymise: the person's entries, the marker and, when nobody else applied for the channel, the whole
 *   application with the owner's decision. Another applicant's entry stays and becomes the application.
 * Runs before the `auth` row removes the user (`endpoints/meData.ts`). A guest has no email here, so R2 is not read.
 * An application without an account is removed by the edge after `APPLY_KEEP_DAYS` or by the owner on the dashboard.
 */
import { createHash } from 'node:crypto';
import { APPLY_KEYS, type StoredApplication } from '@time2fest/contracts';
import { createS3ObjectStore } from '../adapters/s3';
import { realClock } from '../clock';
import type { ObjectStore } from '../catalog/ports';
import type { Deps } from '../endpoints/types';
import type { SubjectDataHandler } from '../platform/subjectData';
import type { RightsDb, RightsQuery } from '../rights/ports';
import { streamersStore } from './store';

export const APPLICATIONS_CAPABILITY = 'streamer-applications';

export interface ApplicationsBucket {
  objects: ObjectStore;
  /** The prefix of the environment (`production/`). */
  prefix: string;
}

/** The bucket of the edge's own state: `T2F_R2_OPS_BUCKET` when set, else the catalog bucket (as `opsBucketOf` of the edge). */
export function applicationsBucketOf(deps: Deps): ApplicationsBucket | null {
  const r2 = deps.catalogCopy?.();
  if (!r2) return null;
  const v = deps.env.vars;
  const bucket = v.T2F_R2_OPS_BUCKET;
  if (!bucket) return { objects: r2.objects, prefix: r2.prefix };
  if (!v.T2F_R2_ENDPOINT || !v.T2F_R2_ACCESS_KEY_ID || !v.T2F_R2_SECRET_ACCESS_KEY) return null;
  const objects = createS3ObjectStore({
    endpoint: String(v.T2F_R2_ENDPOINT),
    bucket: String(bucket),
    accessKeyId: String(v.T2F_R2_ACCESS_KEY_ID),
    secretAccessKey: String(v.T2F_R2_SECRET_ACCESS_KEY),
  });
  return { objects, prefix: r2.prefix };
}

export async function readText(objects: ObjectStore, key: string): Promise<string | null> {
  const body = await objects.get?.(key);
  if (!body) return null;
  const parts: Buffer[] = [];
  for await (const p of body as AsyncIterable<Buffer | string>) parts.push(Buffer.from(p));
  return Buffer.concat(parts).toString('utf8');
}

interface Found {
  bucket: ApplicationsBucket;
  email: string;
  mailKey: string;
  app: StoredApplication | null;
}

async function find(db: RightsDb, bucketOf: () => ApplicationsBucket | null, subjectId: string): Promise<Found | null> {
  const user = (await db.query<{ email: string | null; is_anonymous: boolean | null }>('SELECT email, is_anonymous FROM users WHERE id::text = $1', [subjectId])).rows[0];
  if (!user?.email || user.is_anonymous === true) return null;
  const bucket = bucketOf();
  if (!bucket) return null;
  const email = user.email.trim().toLowerCase();
  const mailKey = `${bucket.prefix}${APPLY_KEYS.mail}${createHash('sha256').update(email).digest('hex')}`;
  const id = await readText(bucket.objects, mailKey);
  if (id === null || !/^[0-9a-f]{32}$/.test(id)) return null;
  const raw = await readText(bucket.objects, `${bucket.prefix}${APPLY_KEYS.app}${id}.json`);
  return { bucket, email, mailKey, app: raw === null ? null : (JSON.parse(raw) as StoredApplication) };
}

/**
 * Inside the caller's transaction, when a person's data are erased: `whole` - nothing of the application is left (the row waits
 * for its Telegram message to be cleaned), otherwise another applicant took the application over and is judged anew.
 */
export async function forgetApplicant(q: RightsQuery, id: string, whole: boolean, at: number): Promise<void> {
  const row = (await q.query<{ invite_id: string | null }>('SELECT invite_id::text AS invite_id FROM streamer_application_work WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!row) return;
  if (row.invite_id !== null) await streamersStore.dropUnusedApplicationInvite(q, row.invite_id);
  await q.query(
    `UPDATE streamer_application_work SET state = 'new', rev = rev + 1, decided_at = NULL, decided_by = NULL, invite_id = NULL,
       mail_state = NULL, mail_reason = NULL, mail_attempts = 0, mail_since = NULL, mail_next_at = NULL, mail_at = NULL, erased_at = $2,
       notify_at = CASE WHEN message_id IS NULL THEN NULL ELSE notify_at END WHERE id = $1`,
    [id, whole ? at : null],
  );
}

type Entry = Omit<StoredApplication, 'id' | 'locale' | 'also'>;
const entriesOf = (app: StoredApplication): Entry[] => {
  const { at, utm, channelUrl, platform, name, channelName, email } = app;
  return [{ at, ...(utm ? { utm } : {}), channelUrl, platform, name, channelName, email }, ...(app.also ?? [])];
};

/** `q` - inside a transaction: the row of the owner's decision is locked first, so a decision made now waits or is refused. */
async function eraseOf(q: RightsQuery, { bucket: { objects, prefix }, email, mailKey, app }: Found, at: number) {
  if (!objects.delete) throw new Error('applications: the store cannot delete');
  let applications = 0;
  if (app) {
    const entries = entriesOf(app);
    const [first, ...also] = entries.filter((e) => e.email !== email);
    applications = entries.length - (first ? also.length + 1 : 0);
    const key = `${prefix}${APPLY_KEYS.app}${app.id}.json`;
    // The decision was about the first applicant: with that person it goes, and whoever is next is judged anew.
    if (app.email === email) {
      await forgetApplicant(q, app.id, first === undefined, at);
      await objects.delete(`${prefix}${APPLY_KEYS.decision}${app.id}.json`);
    }
    if (first === undefined) {
      await objects.delete(key);
    } else if (applications > 0) {
      const next: StoredApplication = { id: app.id, locale: app.locale, ...first, ...(also.length > 0 ? { also } : {}) };
      await objects.put(key, JSON.stringify(next), 'application/json');
    }
  }
  // The marker goes last: after a failure the retry still finds the application.
  await objects.delete(mailKey);
  return { applications };
}

export function createStreamerApplicationsSubjectData(db: () => Promise<RightsDb>, bucketOf: () => ApplicationsBucket | null): SubjectDataHandler {
  const erase = async (subjectId: string) => {
    const rights = await db();
    const found = await find(rights, bucketOf, subjectId);
    return found ? rights.tx((q) => eraseOf(q, found, realClock.now())) : { applications: 0 };
  };
  return {
    capability: APPLICATIONS_CAPABILITY,
    async export(subjectId) {
      const found = await find(await db(), bucketOf, subjectId);
      if (!found?.app) return [];
      const own: (Entry & { decision?: unknown })[] = entriesOf(found.app).filter((e) => e.email === found.email);
      // The owner's decision is about the first applicant only.
      const raw = found.app.email === found.email ? await readText(found.bucket.objects, `${found.bucket.prefix}${APPLY_KEYS.decision}${found.app.id}.json`) : null;
      return raw === null || own[0] === undefined ? own : [{ ...own[0], decision: JSON.parse(raw) as unknown }, ...own.slice(1)];
    },
    erase,
    anonymise: erase,
  };
}
