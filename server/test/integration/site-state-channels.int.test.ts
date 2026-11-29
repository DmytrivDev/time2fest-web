/**
 * Channel names in the site state (SPEC-16 AC-1, [А1], [А15]) on the worktree's test database, through the real
 * dispatcher of `test`-class deps built by `createDeps`:
 * - prefix `spec_16_` → `GET /api/site/state` carries `site:spec_16_state`, `live:spec_16_streams`,
 *   `live:spec_16_viewers`, personal prefix `user:spec_16_#` (the names the publisher uses);
 * - the fan-out's `site:state` snapshot event and its R2 `site/latest.json` copy carry the same `channels`;
 * - no prefix (as in rehearsal and production, where the prefix is always `''`) → the bare names.
 */
import type { RealtimeEnvelope, SiteChannels, SiteState } from '@time2fest/contracts';
import { SiteStateSchema } from '@time2fest/contracts/schemas';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDispatcher, payloadOf, siteFanOutDepsOf } from '../../src/container';
import type { Deps } from '../../src/endpoints/types';
import { fanOut } from '../../src/site/fanout';
import { createTinyCatalog, removeTinyCatalog, type TinyCatalog } from './catalog-helpers';
import { BASE, testDeps } from './helpers';

const run = `sc${Date.now()}`;
const PREFIXED: SiteChannels = {
  siteState: 'site:spec_16_state',
  liveStreams: 'live:spec_16_streams',
  liveViewers: 'live:spec_16_viewers',
  personalPrefix: 'user:spec_16_#',
};
const BARE: SiteChannels = { siteState: 'site:state', liveStreams: 'live:streams', liveViewers: 'live:viewers', personalPrefix: 'user:#' };

async function stateOf(deps: Deps): Promise<SiteState> {
  const dispatch = await buildDispatcher(deps);
  const res = await dispatch(new Request(`${BASE}/api/site/state`));
  expect(res.status, await res.clone().text()).toBe(200);
  return SiteStateSchema.parse(await res.json()) as SiteState;
}

let prefixed: Deps;
let payload: Payload;
let tiny: TinyCatalog;

beforeAll(async () => {
  prefixed = testDeps({}, { T2F_CENTRIFUGO_PREFIX: 'spec_16_' });
  payload = await payloadOf(prefixed)();
  tiny = await createTinyCatalog(payload, run);
}, 120_000);

afterAll(async () => {
  if (payload && tiny) await removeTinyCatalog(payload, run);
});

describe('site state channels (SPEC-16 AC-1)', { timeout: 120_000 }, () => {
  it('class test, prefix spec_16_ → prefixed names in GET /api/site/state', async () => {
    expect((await stateOf(prefixed)).channels).toEqual(PREFIXED);
  });

  it('the snapshot event and the R2 latest copy carry the same channels', async () => {
    const published: RealtimeEnvelope[] = [];
    const puts: Array<[string, string]> = [];
    const base = siteFanOutDepsOf(prefixed);
    const outcome = await fanOut({
      snapshot: base.snapshot,
      claim: { claim: async () => true },
      publisher: {
        publish: async (_classKey, _key, envelope) => {
          published.push(envelope);
          return { status: 'ok' } as never;
        },
      },
      copy: { objects: { put: async (key: string, body: string) => void puts.push([key, body]) } as never, prefix: `${run}/` },
      alarm: base.alarm,
      log: base.log,
      sleep: async () => undefined,
    });
    expect(outcome.version).toBeGreaterThanOrEqual(1);
    expect((published[0]?.data as SiteState | undefined)?.channels).toEqual(PREFIXED);
    expect(puts).toHaveLength(1);
    const [key, body] = puts[0] ?? ['', '{}'];
    expect(key).toBe(`${run}/site/latest.json`);
    expect((JSON.parse(body) as SiteState).channels).toEqual(PREFIXED);
  });

  it('no prefix (rehearsal / production rule) → bare names', async () => {
    const bare = testDeps({}, { T2F_CENTRIFUGO_PREFIX: undefined });
    expect((await stateOf(bare)).channels).toEqual(BARE);
  });
});
