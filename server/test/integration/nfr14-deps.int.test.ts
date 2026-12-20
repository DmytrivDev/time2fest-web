/**
 * SPEC-22a AC-22, AC-23 (and the AI row of AC-20) — the NFR-14 rows that need no container stop (the Redis row and the
 * index of the proofs are in `test/exclusive/nfr14-matrix.exclusive.test.ts`):
 * - YouTube unreachable (the fake is closed, connections are refused): the chains keep the stored statuses, nothing
 *   is invented, the stale-statuses rule pages inside a window (AC-22);
 * - Creem down (the fake answers 500): after the autopause threshold a start over HTTP answers `unavailable`
 *   /`payments-off`, the rest of the site works (`/api/time`), after healthy checks payments resume (AC-23);
 * - AI down: proven by `chat-translate` (translate → `unavailable`) and `chat-doors` (moderation falls back to the filter).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFakeYoutube } from '../../../fakes/youtube/server.mjs';
import { createYoutubeFakeSource } from '../../src/adapters/youtubeFake';
import { eventsOf, payloadOf } from '../../src/container';
import type { LiveEvent } from '../../src/domain/live/moment';
import { autopauseOf, liveOf, paymentsRunnerOf, siteOf } from '../../src/endpoints/deps';
import type { Deps, LiveWiring } from '../../src/endpoints/types';
import { createLivePoller, type LivePoller } from '../../src/live/poller';
import { readChains } from '../../src/live/snapshot';
import type { AlarmInput } from '../../src/ports';
import { testEmail } from '../support/testEmail';
import { silent, testDeps } from './helpers';
import {
  clientId,
  fakeKnobs,
  paymentsHarness,
  resetCardTesting,
  resetFake,
  resetStartIpLimits,
  selectPass,
  signedInJar,
  startBody,
  subjectOf,
  until,
  type PaymentsHarness,
} from './payments-support';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const at = (isoText: string) => Date.parse(isoText);
const SEC = 1_000;
const MIN = 60_000;

describe('NFR-14 · YouTube unreachable (AC-22)', () => {
  const DUBAI: LiveEvent = { eventId: 'evt_dubai_2027', zoneId: 'Asia/Dubai', moment: at('2026-12-31T20:00:00Z'), nonMidnight: false, hidden: false };
  const IDS = ['5uZa3-RMFos', '6Xxb5uikewE'];
  let fake: { url: string; close(): Promise<void> } | undefined;
  let deps: Deps;
  let payload: Payload;
  let live: LiveWiring;
  let poller: LivePoller | undefined;
  const alarms: AlarmInput[] = [];
  let fakeClosed = false;

  async function clean(): Promise<void> {
    for (const collection of ['stream-sources', 'live-quota'] as const) {
      await payload.delete({ collection, where: { id: { exists: true } }, overrideAccess: true });
    }
    await live.store.claimPendingChecks();
  }

  beforeAll(async () => {
    fake = (await startFakeYoutube({ port: 0 })) as { url: string; close(): Promise<void> };
    deps = testDeps({ log: silent }, { T2F_YOUTUBE_BASE_URL: fake.url });
    payload = await payloadOf(deps)();
    live = liveOf(deps);
    await clean();
  });
  afterAll(async () => {
    await poller?.release();
    if (payload) await clean();
    if (!fakeClosed) await fake?.close();
  });

  it('YouTube unreachable → the chains keep the stored statuses; the stale rule pages inside the window', async () => {
    for (const [i, videoId] of IDS.entries()) {
      await payload.create({
        collection: 'stream-sources',
        data: { sourceId: `src_dubai_${i + 1}`, eventId: DUBAI.eventId, platform: 'youtube', videoId, order: i, status: 'live', embeddable: true, privacyStatus: 'public' } as never,
        overrideAccess: true,
      });
    }
    await fetch(fake!.url + '/_control/videos', { method: 'POST', body: JSON.stringify({ videos: IDS.map((id) => ({ id, state: 'live' })) }), headers: { 'content-type': 'application/json' } });
    poller = createLivePoller({
      store: live.store,
      quota: live.quota,
      lease: live.lease,
      statuses: createYoutubeFakeSource(fake!.url),
      events: { events: async () => [DUBAI] },
      publisher: eventsOf(deps).publisher,
      alarm: { raise: (a) => alarms.push(a) },
      cfg: live.cfg,
      caller: live.caller,
    });
    await poller.tick(at('2026-12-31T19:59:30Z')); // one healthy check: lastChecked is set
    await fake!.close(); // from now on every call to YouTube is refused
    fakeClosed = true;

    let pagedAt: number | null = null;
    for (let now = at('2026-12-31T20:00:00Z'); now < at('2026-12-31T20:04:00Z'); now += 30 * SEC) {
      await poller.tick(now);
      if (pagedAt === null && alarms.some((a) => a.code === 'live/statuses-stale' && a.level === 'page')) pagedAt = now;
    }
    expect(pagedAt, 'the stale rule did not page inside the window').not.toBeNull();

    const body = await readChains({ store: live.store, events: { events: async () => [DUBAI] }, cfg: live.cfg }, at('2026-12-31T20:01:00Z'));
    const chain = body.chains.find((c) => c.eventId === DUBAI.eventId);
    expect(chain?.sources.map((s) => [s.id, s.status])).toEqual([
      ['src_dubai_1', 'live'],
      ['src_dubai_2', 'live'],
    ]);
  });
});

describe('NFR-14 · Creem down (AC-23)', () => {
  let p: PaymentsHarness;
  let version = 0;
  const subjects: string[] = [];
  const site = () => siteOf(p.h.deps).store.read();

  beforeAll(async () => {
    p = await paymentsHarness();
    version = await selectPass(p.h);
    await autopauseOf(p.h.deps).reset();
  }, 300_000);
  afterAll(async () => {
    if (!p) return;
    await autopauseOf(p.h.deps).reset();
    if (subjects.length > 0) await p.pool.query('DELETE FROM orders WHERE subject = ANY($1)', [subjects]);
    await p.close();
  });

  it('Creem down → three failed starts pause payments; over HTTP a start answers unavailable/payments-off while /api/time works; healthy checks resume payments', async () => {
    const jar = await signedInJar(p, testEmail('n14-creem'));
    subjects.push(await subjectOf(p.h, jar));
    const start = async () => {
      await resetCardTesting(p.h);
      await resetStartIpLimits(p.h);
      await p.h.deps.redis.deleteByPrefix('rl:checkout-start-tight:');
      const res = await p.h.call('/api/checkout', { body: startBody(version, { clientId: clientId() }), jar });
      return { status: res.status, json: (await res.json()) as { ok: boolean; error?: { code: string; reason?: string } } };
    };

    await fakeKnobs(p.fake, { down: true });
    for (let i = 0; i < 3; i += 1) expect((await start()).json.error?.code).toBe('unavailable');
    expect(await until(async () => ((await site()).paymentsPause === 'auto' ? true : undefined), 3_000)).toBe(true);

    const off = await start();
    expect(off.status).toBe(503);
    expect(off.json.error).toMatchObject({ code: 'unavailable', reason: 'payments-off' });
    const time = await p.h.call('/api/time');
    expect(time.status).toBe(200);

    await fakeKnobs(p.fake, { down: false });
    const t0 = Date.now();
    const tick = (offset: number) => paymentsRunnerOf(p.h.deps).tick(t0 + offset, ['health']);
    await tick(1 * MIN);
    await tick(6.5 * MIN);
    await tick(7 * MIN);
    const after = await site();
    expect(after.switches.payments).toBe(true);
    expect(after.paymentsPause).toBeNull();
    await resetFake(p.fake);
  });
});

describe('NFR-14 · AI down', () => {
  it('AI down → translate unavailable (chat-translate), moderation on the fallback filter (chat-doors): the proofs are still there', () => {
    const has = (file: string, needle: string) => expect(fs.readFileSync(path.resolve(HERE, file), 'utf8'), `${file}: ${needle}`).toContain(needle);
    has('chat-translate.int.test.ts', 'provider down → unavailable, nothing cached');
    has('chat-doors.int.test.ts', 'down per task: the task is in fallback when the door answers');
  });
});
