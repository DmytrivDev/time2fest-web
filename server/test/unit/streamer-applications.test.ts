/** Applications of `/apply/` in the subject data: by the account's email, only the person's own entries (2026-12-26). */
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import type { StoredApplication } from '@time2fest/contracts';
import type { ObjectStore } from '../../src/catalog/ports';
import type { RightsDb } from '../../src/rights/ports';
import { subjectDataRegistry } from '../../src/registries/subjectData';
import { applicationsBucketOf, createStreamerApplicationsSubjectData } from '../../src/streamers/applications';

const ID = 'a'.repeat(32);
const P = 'production/streamer-apply/';
const sha = (x: string) => createHash('sha256').update(x).digest('hex');
const entry = (email: string, channelUrl = 'https://twitch.tv/nova') => ({ at: 5, channelUrl, platform: 'twitch' as const, name: 'N', channelName: 'Nova', email });
const mine = 'nova@example.com';
const other = 'other@example.com';

function setup(app: StoredApplication | null, user: { email: string; is_anonymous?: boolean } | null = { email: 'Nova@example.com' }) {
  const rows = new Map<string, string>();
  if (app) {
    rows.set(`${P}app/${app.id}.json`, JSON.stringify(app));
    for (const e of [app, ...(app.also ?? [])]) rows.set(`${P}mail/${sha(e.email)}`, app.id);
    rows.set(`${P}decision/${app.id}.json`, '{}');
  }
  let reads = 0;
  const objects = {
    get: async (k: string) => ((reads += 1), rows.has(k) ? Readable.from([Buffer.from(rows.get(k)!)]) : null),
    put: async (k: string, v: string) => void rows.set(k, v),
    delete: async (k: string) => void rows.delete(k),
  } as ObjectStore;
  // No row of the owner's decision here (`streamer-applications.int.test.ts` has them).
  const query = async (sql: string) => (sql.includes('FROM users') && user ? { rows: [user], rowCount: 1 } : { rows: [], rowCount: 0 });
  const db = { query, tx: async (run: (q: unknown) => unknown) => run({ query }) } as unknown as RightsDb;
  return { rows, reads: () => reads, h: createStreamerApplicationsSubjectData(async () => db, () => ({ objects, prefix: 'production/' })) };
}
const app = (more: object = {}): StoredApplication => ({ id: ID, locale: 'en', ...entry(mine), ...more });

describe('streamer-applications subject data', () => {
  it('is in the registry', () => {
    expect(subjectDataRegistry.some((r) => r.capability === 'streamer-applications')).toBe(true);
  });

  it('export: own entries only', async () => {
    const s = setup(app({ also: [entry(other), entry(mine, 'https://kick.com/n')] }));
    expect(await s.h.export('u')).toEqual([{ ...entry(mine), decision: {} }, entry(mine, 'https://kick.com/n')]);
  });

  it('the ad source is exported and survives the erasure of another applicant', async () => {
    const utm = { source: 'meta', content: 'streamer-reel' };
    expect(await setup(app({ utm })).h.export('u')).toMatchObject([{ ...entry(mine), utm }]);
    const s = setup({ id: ID, locale: 'en', ...entry(other), utm, also: [entry(mine)] });
    await s.h.erase('u');
    expect(JSON.parse(s.rows.get(`${P}app/${ID}.json`)!)).toEqual({ id: ID, locale: 'en', ...entry(other), utm });
  });

  it('erase: nothing is left, a second call is fine', async () => {
    const s = setup(app());
    expect(await s.h.erase('u')).toEqual({ applications: 1 });
    expect(s.rows.size).toBe(0);
    expect(await s.h.erase('u')).toEqual({ applications: 0 });
  });

  it("erase keeps another person's application for the same channel, whoever was first", async () => {
    const a = setup(app({ also: [entry(other)] }));
    await a.h.erase('u');
    expect(JSON.parse(a.rows.get(`${P}app/${ID}.json`)!)).toEqual({ id: ID, locale: 'en', ...entry(other) });
    expect([...a.rows.keys()].filter((k) => k.includes('/mail/'))).toEqual([`${P}mail/${sha(other)}`]);
    const b = setup({ id: ID, locale: 'en', ...entry(other), also: [entry(mine)] });
    await b.h.erase('u');
    expect(JSON.stringify([...b.rows])).not.toContain(mine);
    expect(JSON.parse(b.rows.get(`${P}app/${ID}.json`)!)).toMatchObject({ email: other });
  });

  it('a guest, an unknown account and an environment without a bucket: nothing, R2 is not read', async () => {
    for (const user of [null, { email: mine, is_anonymous: true }]) {
      const s = setup(app(), user);
      expect(await s.h.export('u')).toEqual([]);
      expect(await s.h.erase('u')).toEqual({ applications: 0 });
      expect(s.reads()).toBe(0);
    }
    expect(applicationsBucketOf({ env: { vars: {} } } as never)).toBeNull();
  });
});
