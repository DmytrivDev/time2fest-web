import { describe, expect, it } from 'vitest';
import {
  fallbackDue,
  HOLD_FALLBACK_MS,
  holdDecision,
  holdsNewAuthors,
  isNewAuthor,
  trustedModeration,
  type HoldEvent,
  type HoldRow,
} from '../../src/domain/chat/hold';
import { DEFAULT_SETTINGS } from '../../src/domain/moderation/settings';
import { createVerdictService, type VerdictDeps } from '../../src/moderation/verdict';

/** SPEC-16 W13 — pure hold rules (AC-5, AC-6, AC-10, AC-13, EC-2, EC-3). */
const held: HoldRow = { moderation: 'held', decidedAt: null, deleted: false, queued: false };
const queued: HoldRow = { ...held, queued: true };

const ALL: HoldEvent[] = [
  { kind: 'verdict', outcome: 'allow' },
  { kind: 'verdict', outcome: 'block' },
  { kind: 'verdict', outcome: 'review' },
  { kind: 'fallback', outcome: 'allow' },
  { kind: 'fallback', outcome: 'block' },
  { kind: 'review-timeout' },
  { kind: 'owner', action: 'restore' },
  { kind: 'owner', action: 'hide' },
  { kind: 'author-remove' },
];

describe('holdDecision', () => {
  it('async verdict of a held row: allow → ok, block → hidden, review → queue (AC-7…AC-9)', () => {
    expect(holdDecision(held, { kind: 'verdict', outcome: 'allow' })).toEqual({ kind: 'decide', outcome: 'ok' });
    expect(holdDecision(held, { kind: 'verdict', outcome: 'block' })).toEqual({ kind: 'decide', outcome: 'hidden' });
    expect(holdDecision(held, { kind: 'verdict', outcome: 'review' })).toEqual({ kind: 'queue' });
  });

  it('fallback after 5 s: allow → ok, block → hidden (AC-10)', () => {
    expect(holdDecision(held, { kind: 'fallback', outcome: 'allow' })).toEqual({ kind: 'decide', outcome: 'ok' });
    expect(holdDecision(held, { kind: 'fallback', outcome: 'block' })).toEqual({ kind: 'decide', outcome: 'hidden' });
  });

  it('a queued (review) row waits for the owner: verdict and fallback ignored, review timeout hides', () => {
    expect(holdDecision(queued, { kind: 'verdict', outcome: 'allow' })).toEqual({ kind: 'ignore' });
    expect(holdDecision(queued, { kind: 'fallback', outcome: 'allow' })).toEqual({ kind: 'ignore' });
    expect(holdDecision(queued, { kind: 'review-timeout' })).toEqual({ kind: 'decide', outcome: 'hidden' });
    expect(holdDecision(held, { kind: 'review-timeout' })).toEqual({ kind: 'ignore' });
  });

  it('owner restore / hide decide; author remove removes (AC-13)', () => {
    expect(holdDecision(queued, { kind: 'owner', action: 'restore' })).toEqual({ kind: 'decide', outcome: 'ok' });
    expect(holdDecision(queued, { kind: 'owner', action: 'hide' })).toEqual({ kind: 'decide', outcome: 'hidden' });
    expect(holdDecision(held, { kind: 'author-remove' })).toEqual({ kind: 'remove' });
  });

  it('EC-3: every event after a decision is ignored (late verdict after the fallback)', () => {
    for (const row of [
      { ...held, moderation: 'ok' as const, decidedAt: 1 },
      { ...held, moderation: 'hidden' as const, decidedAt: 1 },
      { ...held, decidedAt: 1 },
    ]) {
      for (const e of ALL) expect(holdDecision(row, e)).toEqual({ kind: 'ignore' });
    }
  });

  it('EC-2: every event after the author removed it is ignored', () => {
    for (const e of ALL) expect(holdDecision({ ...held, deleted: true }, e)).toEqual({ kind: 'ignore' });
  });

  it('a row that was never held is not a hold decision', () => {
    for (const e of ALL) expect(holdDecision({ ...held, moderation: 'ok' }, e)).toEqual({ kind: 'ignore' });
  });
});

describe('new author and rooms ([А2])', () => {
  it('fewer than newAuthorMessages ok rows → new', () => {
    expect(isNewAuthor(0, 3)).toBe(true);
    expect(isNewAuthor(2, 3)).toBe(true);
    expect(isNewAuthor(3, 3)).toBe(false);
  });

  it('holds only in the listed rooms, in every room while unattended (AC-6, AC-43)', () => {
    expect(holdsNewAuthors('world', false, ['world'])).toBe(true);
    expect(holdsNewAuthors('country:UA', false, ['world'])).toBe(false);
    expect(holdsNewAuthors('country:UA', true, ['world'])).toBe(true);
    expect(holdsNewAuthors('world', false, [])).toBe(false);
  });

  it('trusted path: allow → ok, block → hidden, review → held (AC-5)', () => {
    expect(trustedModeration('allow')).toBe('ok');
    expect(trustedModeration('block')).toBe('hidden');
    expect(trustedModeration('review')).toBe('held');
  });

  it('fallback is due 5 s after held_at, never without held_at', () => {
    expect(fallbackDue(1_000, 1_000 + HOLD_FALLBACK_MS - 1)).toBe(false);
    expect(fallbackDue(1_000, 1_000 + HOLD_FALLBACK_MS)).toBe(true);
    expect(fallbackDue(null, 1e12)).toBe(false);
  });
});

describe('verdict thresholds override ([П-4], W14)', () => {
  const service = (score: number) =>
    createVerdictService({
      layer: {
        usable: () => [{ id: 'anthropic', moderate: async () => ({ ok: true, value: { raw: `{"score":${score}}` }, ms: 1 }) }],
        state: () => ({ state: 'ok' }),
        call: async (_task: unknown, _p: unknown, run: () => Promise<unknown>) => run(),
      } as unknown as VerdictDeps['layer'],
      spend: { record: () => {}, settings: () => DEFAULT_SETTINGS, toastsReached: () => false },
      rules: () => null,
      fallback: () => 'allow',
      clock: { now: () => 0 },
      primary: 'anthropic',
      maxTokens: 32,
    });

  it('score 0.4: day pair → allow; unattended pair 0.35/0.65 → review', async () => {
    expect((await service(0.4).verdict({ kind: 'message', text: 'hi' })).outcome).toBe('allow');
    expect((await service(0.4).verdict({ kind: 'message', text: 'hi', thresholds: { review: 0.35, block: 0.65 } })).outcome).toBe('review');
    expect((await service(0.7).verdict({ kind: 'message', text: 'hi', thresholds: { review: 0.35, block: 0.65 } })).outcome).toBe('block');
  });
});
