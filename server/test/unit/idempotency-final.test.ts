/**
 * A15-03 (SPEC-15 review): `isFinalOutcome` and `runOnce(isFinal)` in isolation, and the per-row opt-in
 * (`retryTransient`) — only `chat-send` forgets transient failures; any other row keeps every result.
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../../src/adapters/redis';
import { realClock } from '../../src/clock';
import type { ApiFailure, ApiSuccess } from '../../src/endpoints/types';
import { fastIdempotencyStore, runOnce, type IdempotencyRow, type IdempotencyStores } from '../../src/platform/idempotency';
import type { IdempotencyStore } from '../../src/ports';
import { idempotencyRegistry } from '../../src/registries/idempotency';
import { isFinalOutcome } from '../../src/registries/middleware';

type Out = ApiSuccess | ApiFailure;
const ok: Out = { ok: true, value: 1 };
const failOf = (code: ApiFailure['error']['code'], reason?: string): Out =>
  ({ ok: false, error: reason === undefined ? { code } : { code, reason } }) as Out;

describe('isFinalOutcome (A15-03)', () => {
  it('keeps successes and 4xx answers', () => {
    expect(isFinalOutcome(ok)).toBe(true);
    expect(isFinalOutcome(failOf('validation', 'invalid-input'))).toBe(true);
    expect(isFinalOutcome(failOf('forbidden'))).toBe(true);
    expect(isFinalOutcome(failOf('not_found'))).toBe(true);
  });
  it('keeps the owner switch `unavailable`/`chat-closed` (AC-10)', () => {
    expect(isFinalOutcome(failOf('unavailable', 'chat-closed'))).toBe(true);
  });
  it('forgets transient failures', () => {
    for (const code of ['rate_limited', 'unavailable', 'network', 'unknown'] as const) expect(isFinalOutcome(failOf(code))).toBe(false);
  });
});

function stores(): { stores: IdempotencyStores; store: IdempotencyStore } {
  const store = fastIdempotencyStore(createMemoryStore(realClock));
  return { store, stores: { chat: store, order: store } };
}

describe('runOnce with and without isFinal (A15-03)', () => {
  const row: IdempotencyRow = { method: 'x', retention: 'chat' };

  it('without isFinal a transient failure is kept: the repeat gets it without running', async () => {
    const { stores: s } = stores();
    let runs = 0;
    const run = async () => {
      runs += 1;
      return failOf('unavailable');
    };
    await runOnce<Out>(row, 'k1', run, s);
    const again = await runOnce<Out>(row, 'k1', run, s);
    expect(runs).toBe(1);
    expect(again).toEqual(failOf('unavailable'));
  });

  it('with isFinal a transient failure is forgotten: the repeat runs fresh', async () => {
    const { stores: s } = stores();
    let runs = 0;
    const answers: Out[] = [failOf('unavailable'), ok];
    const run = async () => answers[runs++]!;
    expect(await runOnce<Out>(row, 'k2', run, s, isFinalOutcome)).toEqual(failOf('unavailable'));
    expect(await runOnce<Out>(row, 'k2', run, s, isFinalOutcome)).toEqual(ok);
    expect(await runOnce<Out>(row, 'k2', run, s, isFinalOutcome)).toEqual(ok);
    expect(runs).toBe(2);
  });

  it('with isFinal a final result is kept', async () => {
    const { stores: s } = stores();
    let runs = 0;
    const run = async () => {
      runs += 1;
      return failOf('validation', 'invalid-input');
    };
    await runOnce<Out>(row, 'k3', run, s, isFinalOutcome);
    await runOnce<Out>(row, 'k3', run, s, isFinalOutcome);
    expect(runs).toBe(1);
  });
});

describe('retryTransient is opt-in per row (A15-03)', () => {
  it('chat-send opts in; every other row keeps the default', () => {
    for (const r of idempotencyRegistry) expect(r.retryTransient === true).toBe(r.method === 'chat-send');
  });
});
