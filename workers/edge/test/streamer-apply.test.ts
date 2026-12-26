// Заявка на Streamer Pass (2026-12-26): умовні записи R2 у справжньому workerd, решта - на простому сховищі в пам'яті.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestHarness, type TestHarness } from 'wrangler';
import type { StoredApplication } from '../../../packages/contracts/src/streamerApply';
import type { EdgeEnv } from '../src/env';
import { addressOf, APPLY_PATH, APPLY_PER_DAY, APPLY_TOTAL_MAX, isPurgeMinute, purgeApplications, sha256, streamerApply } from '../src/streamerApply';
import { writeTempConfig, type TempConfig } from './support/tempConfig';

const SECRET = 's'.repeat(32); // check-secrets: allow test value
const PREFIX = 'edge_test/';
const ORIGIN = 'https://site.example';
const NOW = Date.parse('2026-12-28T10:00:00Z');
const DAY = 86_400_000;
const form = (more: object = {}) => ({ channel: 'youtube.com/@nova', name: 'Nova', channelName: 'Nova Live', email: 'nova@example.com', locale: 'uk', ...more });

type Row = { text: string; etag: string; uploaded: Date; customMetadata?: Record<string, string> };
function memory() {
  const rows = new Map<string, Row>();
  let n = 0;
  let clock = NOW;
  const bucket = {
    get: async (k: string) => (rows.has(k) ? { etag: rows.get(k)!.etag, text: async () => rows.get(k)!.text } : null),
    put: async (k: string, text: string, o: { onlyIf?: Headers | { etagMatches: string }; customMetadata?: Record<string, string> } = {}) => {
      const cur = rows.get(k);
      if (o.onlyIf instanceof Headers ? cur : o.onlyIf && cur?.etag !== o.onlyIf.etagMatches) return null;
      rows.set(k, { text, etag: String((n += 1)), uploaded: new Date(clock), customMetadata: o.customMetadata });
      return {};
    },
    delete: async (k: string | string[]) => void [k].flat().forEach((x) => rows.delete(x)),
    list: async ({ prefix, limit = 1_000 }: { prefix: string; limit?: number }) => ({
      objects: [...rows].filter(([k]) => k.startsWith(prefix)).slice(0, limit).map(([key, r]) => ({ key, uploaded: r.uploaded, customMetadata: r.customMetadata })),
      truncated: false,
    }),
  };
  const env = { OPS_BUCKET: bucket, OPS_R2_PREFIX: PREFIX, T2F_EDGE_SECRET: SECRET } as unknown as EdgeEnv;
  const send = (body: unknown, o: { ip?: string; origin?: string | null; type?: string; now?: number; env?: EdgeEnv; method?: string } = {}) => {
    const headers = new Headers({ 'content-type': o.type ?? 'application/json', 'cf-connecting-ip': o.ip ?? '203.0.113.1' });
    if (o.origin !== null) headers.set('origin', o.origin ?? ORIGIN);
    const method = o.method ?? 'POST';
    const req = new Request(`${ORIGIN}${APPLY_PATH}`, { method, headers, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
    return streamerApply(req, o.env ?? env, new URL(req.url), o.now ?? NOW);
  };
  const keys = (part: string) => [...rows.keys()].filter((k) => k.startsWith(`${PREFIX}streamer-apply/${part}`));
  const apps = () => keys('app/').map((k) => JSON.parse(rows.get(k)!.text) as StoredApplication);
  return { rows, bucket, env, send, keys, apps, at: (t: number) => void (clock = t) };
}

describe('заявка: відмови', () => {
  it('лише POST із JSON зі своєї сторінки, не більший за межу', async () => {
    const m = memory();
    expect((await m.send(null, { method: 'GET' })).status).toBe(405);
    expect((await m.send(form(), { origin: 'https://evil.example' })).status).toBe(403);
    expect((await m.send(form(), { origin: null })).status).toBe(403);
    expect((await m.send(form(), { type: 'text/plain' })).status).toBe(415);
    for (const bad of ['{', '[]', 'null', JSON.stringify(form({ name: 'x'.repeat(5_000) }))]) expect((await m.send(bad)).status).toBe(400);
    expect(m.rows.size).toBe(0);
  });

  it.each([
    [{ channel: 'javascript:alert(1)' }, 'channel'],
    [{ channel: 'twitch.tv/' }, 'channel'],
    [{ name: ' ' }, 'name'],
    [{ channelName: 5 }, 'channelName'],
    [{ email: 'nova@' }, 'email'],
  ])('хибне поле %o: причина - назва поля, запису немає', async (more, reason) => {
    const m = memory();
    const res = await m.send(form(more));
    expect([res.status, await res.json()]).toEqual([400, { ok: false, error: { code: 'validation', reason } }]);
    expect(m.rows.size).toBe(0);
  });

  it('приховане поле: відповідь як завжди, запису немає', async () => {
    const m = memory();
    const res = await m.send(form({ t2f_topic: 'x' }));
    expect([res.status, await res.json()]).toEqual([200, { ok: true, value: { status: 'received' } }]);
    expect(m.rows.size).toBe(0);
  });

  it('без кошика чи секрету - 503, а не тихе «прийнято»', async () => {
    const m = memory();
    expect((await m.send(form(), { env: { T2F_EDGE_SECRET: SECRET } as unknown as EdgeEnv })).status).toBe(503);
    expect((await m.send(form(), { env: { ...m.env, T2F_EDGE_SECRET: undefined } as unknown as EdgeEnv })).status).toBe(503);
    m.bucket.put = async () => Promise.reject(new Error('r2'));
    expect((await m.send(form())).status).toBe(503);
  });

  it('спроба з адреси понад добовий ліміт - 429; інша адреса й наступна доба проходять', async () => {
    const m = memory();
    for (let i = 0; i < APPLY_PER_DAY; i += 1) expect((await m.send(form({ channel: `kick.com/n${i}`, email: `n${i}@example.com` }))).status).toBe(200);
    expect((await m.send(form())).status).toBe(429);
    expect((await m.send(form(), { ip: '203.0.113.2' })).status).toBe(200);
    expect((await m.send(form({ channel: 'kick.com/z', email: 'z@example.com' }), { now: NOW + DAY })).status).toBe(200);
    expect(JSON.stringify([...m.rows])).not.toContain('203.0.113');
  });

  it('повне сховище нових заявок не бере', async () => {
    const m = memory();
    for (let i = 0; i < APPLY_TOTAL_MAX; i += 1) await m.bucket.put(`${PREFIX}streamer-apply/app/x${i}.json`, '{}');
    expect((await m.send(form())).status).toBe(429);
  });
});

describe('заявка: запис і повтори', () => {
  it('зберігає чисті дані й час', async () => {
    const m = memory();
    expect((await m.send(form({ channel: 'https://www.youtube.com/@nova?si=abc&utm_source=x', email: ' Nova@Example.com ' }))).status).toBe(200);
    expect(m.apps()).toEqual([
      { id: expect.stringMatching(/^[0-9a-f]{32}$/), at: NOW, locale: 'uk', channelUrl: 'https://www.youtube.com/@nova', platform: 'youtube', name: 'Nova', channelName: 'Nova Live', email: 'nova@example.com' },
    ]);
  });

  it('мітки реклами: лише чотири чисті значення, хибні не заважають заявці, у повторі - свої', async () => {
    const m = memory();
    const utm = { source: 'meta', medium: 'paid', campaign: 'streamers_nye27', content: 'streamer-reel' };
    expect((await m.send(form({ utm: { ...utm, term: 'x' } }))).status).toBe(200);
    expect((await m.send(form({ email: 'other@example.com', utm: { source: '<b>', content: 'reel-2' } }))).status).toBe(200);
    expect((await m.send(form({ channel: 'kick.com/a', email: 'a@example.com', utm: 'meta' }))).status).toBe(200);
    const nova = m.apps().find((a) => a.email === 'nova@example.com')!;
    expect(nova.utm).toEqual(utm);
    expect(nova.also![0]!.utm).toEqual({ content: 'reel-2' });
    expect(m.apps().find((a) => a.email === 'a@example.com')).not.toHaveProperty('utm');
  });

  it('той самий канал чи та сама пошта: відповідь однакова, заявка одна, інше видно в also', async () => {
    const m = memory();
    const first = await (await m.send(form())).text();
    const same = await m.send(form({ channel: 'https://m.youtube.com/@Nova/videos' }));
    const byChannel = await m.send(form({ email: 'other@example.com', name: 'Other' }));
    const byMail = await m.send(form({ channel: 'twitch.tv/nova' }));
    for (const r of [same, byChannel, byMail]) expect([r.status, await r.text()]).toEqual([200, first]);
    const [app, ...rest] = m.apps();
    expect(rest).toEqual([]);
    expect(app).toMatchObject({ email: 'nova@example.com', channelUrl: 'https://youtube.com/@nova' });
    expect(app!.also!.map((a) => [a.channelUrl, a.email])).toEqual(
      expect.arrayContaining([
        ['https://youtube.com/@nova', 'other@example.com'],
        ['https://twitch.tv/nova', 'nova@example.com'],
      ]),
    );
  });
});

describe('прибирання', () => {
  it('раз на годину; відбитки адрес - після півночі, заявка з рішенням - за 60 днів', async () => {
    expect([0, 1, 2, 61].map((min) => isPurgeMinute(Date.parse('2026-12-28T00:00:00Z') + min * 60_000))).toEqual([false, true, false, true]);
    const m = memory();
    await m.send(form());
    const id = m.apps()[0]!.id;
    await purgeApplications(m.env, NOW);
    expect(m.keys('ip/')).toHaveLength(1);
    await purgeApplications(m.env, NOW + DAY);
    expect(m.keys('ip/')).toHaveLength(0);
    expect(m.keys('app/')).toHaveLength(1);
    // Рішення записане пізніше, а заявку переписав сервер (без дати в метаданих): строк усе одно від дня заявки.
    m.at(NOW + 40 * DAY);
    await m.bucket.put(`${PREFIX}streamer-apply/decision/${id}.json`, '{}');
    await m.bucket.put(`${PREFIX}streamer-apply/app/${id}.json`, JSON.stringify(m.apps()[0]));
    await m.bucket.put(`${PREFIX}ops/other.json`, '{}');
    await purgeApplications(m.env, NOW + 59 * DAY);
    expect(m.keys('app/')).toHaveLength(1);
    await purgeApplications(m.env, NOW + 61 * DAY);
    expect([...m.rows.keys()]).toEqual([`${PREFIX}ops/other.json`]);
  });
});

it('адреса: IPv6 рахуємо за мережею /64', () => {
  expect(addressOf('203.0.113.9')).toBe('203.0.113.9');
  expect(addressOf('2001:db8:0:1::5')).toBe(addressOf('2001:0db8:0:1:aaaa:bbbb:cccc:dddd'));
  expect(addressOf('2001:db8:0:1::5')).not.toBe(addressOf('2001:db8:0:2::5'));
});

describe('workerd: справжній R2', () => {
  let h: TestHarness;
  let cfg: TempConfig;
  beforeAll(async () => {
    cfg = writeTempConfig('http://127.0.0.1:9', 'apply', { env: 'test', prefix: PREFIX });
    h = createTestHarness({ workers: [{ configPath: cfg.configPath, env: 'test', secrets: { T2F_EDGE_SECRET: SECRET } }] });
    await h.listen();
  });
  afterAll(async () => {
    await h?.close();
    cfg?.cleanup();
  });
  it('одночасні однакові заявки: одна заявка, ліміт не перестрибнути', async () => {
    type R2 = { list(o: { prefix: string }): Promise<{ objects: { key: string; customMetadata?: Record<string, string> }[] }>; get(k: string): Promise<{ text(): Promise<string> } | null> };
    const send = (body: object, ip: string) =>
      h.fetch(`${ORIGIN}${APPLY_PATH}?utm_source=ig&fbclid=1`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify(body) });
    const [a, b] = await Promise.all([send(form(), '198.51.100.1'), send(form({ email: 'b@example.com' }), '198.51.100.2')]);
    expect([a.status, b.status], await a.text()).toEqual([200, 200]);
    const bucket = (await h.getWorker<{ SITE_BUCKET: R2 }>().getEnv()).SITE_BUCKET;
    const { objects } = await bucket.list({ prefix: `${PREFIX}streamer-apply/app/` });
    expect(objects).toHaveLength(1);
    const app = JSON.parse(await (await bucket.get(objects[0]!.key))!.text()) as StoredApplication;
    expect([app.email, ...(app.also ?? []).map((x) => x.email)].sort()).toEqual(['b@example.com', 'nova@example.com']);
    expect(await (await bucket.get(`${PREFIX}streamer-apply/mail/${await sha256('b@example.com')}`))!.text()).toBe(app.id);
    const many = [];
    for (let i = 0; i < APPLY_PER_DAY + 2; i += 1) many.push((await send(form({ channel: `kick.com/m${i}`, email: `m${i}@example.com` }), '198.51.100.3')).status);
    expect(many).toEqual([...Array(APPLY_PER_DAY).fill(200), 429, 429]);
  });
});
