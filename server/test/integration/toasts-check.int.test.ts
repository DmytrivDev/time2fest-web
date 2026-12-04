/**
 * Toasts are off this season (owner 2026-11-26): `POST /api/toasts/check` (SPEC-09 W28) is no longer served. Through the
 * dispatcher (edge gate active) it answers exactly like a path with no route: `404 {ok:false, error:{code:'not_found'}}`,
 * and no AI call is made.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFakeAi } from '../../../fakes/ai/server.mjs';
import { buildDispatcher } from '../../src/container';
import { ownRedis, post, testDeps } from './helpers';

const KEY = 'fake-key-for-tests'; // check-secrets: allow test fake
// Built at runtime: no secret-looking literal in the test.
const EDGE_SECRET = randomBytes(20).toString('hex');
const redis = ownRedis();
let url = '';
let close: () => Promise<void>;
let dispatch: (req: Request) => Promise<Response>;
const headers = { 'x-t2f-edge': EDGE_SECRET, 'x-t2f-client': '198.51.100.7;UA' };

beforeAll(async () => {
  ({ url, close } = await startFakeAi({ port: 0 }));
  const deps = testDeps({ redis }, { T2F_EDGE_SECRET: EDGE_SECRET, T2F_AI_ANTHROPIC_URL: url, ANTHROPIC_API_KEY: KEY });
  dispatch = await buildDispatcher(deps);
});
afterAll(async () => {
  await redis.close();
  await close();
});

describe('POST /api/toasts/check is closed', () => {
  it('answers 404 not_found like a path with no route, with no AI request', async () => {
    await fetch(`${url}/_control/reset`, { method: 'POST' });
    const res = await dispatch(post('/api/toasts/check', { text: 'Happy New Year' }, headers));
    const none = await dispatch(post('/api/no-such-route', { text: 'Happy New Year' }, headers));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(none.status).toBe(404);
    expect(((await (await fetch(`${url}/_control/requests`)).json()) as unknown[]).length).toBe(0);
  });
});
