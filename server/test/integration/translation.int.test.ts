/**
 * SPEC-09 W28: the translation service as the composition root builds it, against the fake AI (in this
 * process on port 0) and this worktree's Postgres (the spend bucket of the ceiling case). AC-22 … AC-25.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startFakeAi } from '../../../fakes/ai/server.mjs';
import { moderationOf } from '../../src/endpoints/deps';
import type { ModerationDeps } from '../../src/endpoints/types';
import { testDeps } from './helpers';

const KEY = 'fake-key-for-tests'; // check-secrets: allow test fake
let url = '';
let close: () => Promise<void>;
let m: ModerationDeps;

const control = (provider: 'anthropic', knobs: unknown) =>
  fetch(`${url}/_control/${provider}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(knobs) });
const requests = async () => (await (await fetch(`${url}/_control/requests`)).json()) as { provider: string; at: number }[];

beforeAll(async () => {
  ({ url, close } = await startFakeAi({ port: 0 }));
  m = moderationOf(
    testDeps({}, { T2F_AI_ANTHROPIC_URL: url, ANTHROPIC_API_KEY: KEY }),
  );
});
afterAll(async () => {
  await close();
});
beforeEach(async () => {
  await fetch(`${url}/_control/reset`, { method: 'POST' });
  m.spend.reset();
  m.layer.reset();
});

describe('SPEC-09 translation service', () => {
  it('AC-22: the primary (Anthropic) translates', async () => {
    await control('anthropic', { translation: 'Happy New Year!' });
    expect(await m.translate.translate({ text: 'З Новим роком!', to: 'en', from: 'uk' })).toEqual({ ok: true, text: 'Happy New Year!', source: 'primary' });
    expect((await requests()).map((r) => r.provider)).toEqual(['anthropic']);
  });

  it('AC-23: primary 10 s slow → unavailable within 3.5 s (no second provider since 2026-11-26)', async () => {
    await control('anthropic', { delayMs: 10_000 });
    const start = Date.now();
    expect(await m.translate.translate({ text: 'Happy New Year', to: 'fr' })).toEqual({ ok: false, reason: 'unavailable' });
    expect(Date.now() - start).toBeLessThanOrEqual(3_500);
    expect((await requests()).every((r) => r.provider === 'anthropic')).toBe(true);
  });

  it('AC-24: a new link or an empty output is a provider error → unavailable', async () => {
    await control('anthropic', { translation: 'Visit evil.com now' });
    expect(await m.translate.translate({ text: 'Hello everyone', to: 'uk' })).toEqual({ ok: false, reason: 'unavailable' });
    await control('anthropic', { corrupt: 'empty' });
    expect(await m.translate.translate({ text: 'Hello everyone', to: 'uk' })).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('S1: the provider refuses the content 10 times → unavailable each time, it stays available', async () => {
    await control('anthropic', { refuse: true });
    for (let i = 0; i < 10; i++) {
      expect(await m.translate.translate({ text: `crafted ${i}`, to: 'uk' })).toEqual({ ok: false, reason: 'unavailable' });
    }
    expect(m.layer.state('translation').state).toBe('available');
    expect(m.layer.usable('translation').map((p) => p.id)).toEqual(['anthropic']);
  });

  it('AC-25: the provider answers 503 → unavailable, no made-up translation', async () => {
    await control('anthropic', { down: 503 });
    expect(await m.translate.translate({ text: 'Hello', to: 'uk' })).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('AC-25: spend ceiling reached → unavailable with no request to the fake', async () => {
    await m.spend.setSpendForDoor('month', 1_000_000);
    try {
      expect(m.layer.state('translation')).toEqual({ task: 'translation', state: 'fallback', reason: 'ceiling' });
      expect(await m.translate.translate({ text: 'Hello', to: 'uk' })).toEqual({ ok: false, reason: 'unavailable' });
      expect(await requests()).toHaveLength(0);
    } finally {
      await m.spend.setSpendForDoor('month', 0);
    }
  });

  it('invalid input (language code, length) → invalid-input with no request', async () => {
    expect(await m.translate.translate({ text: 'Hello', to: 'english' })).toEqual({ ok: false, reason: 'invalid-input' });
    expect(await m.translate.translate({ text: 'Hello', to: 'uk', from: 'UK' })).toEqual({ ok: false, reason: 'invalid-input' });
    expect(await m.translate.translate({ text: 'x'.repeat(201), to: 'uk' })).toEqual({ ok: false, reason: 'invalid-input' });
    expect(await requests()).toHaveLength(0);
  });
});
