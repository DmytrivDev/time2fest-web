/** SPEC-15 AC-55, [А7]: parseChatConfig defaults, overrides and refusals; the env block exists. */
import { CHAT_DEFAULTS } from '@time2fest/contracts';
import { describe, expect, it } from 'vitest';
import { parseChatConfig } from '../../src/domain/chat/config';
import { envRegistry } from '../../src/registries/env';

describe('parseChatConfig', () => {
  it('defaults equal [А7] and CHAT_DEFAULTS; the greetings counter is on', () => {
    for (const json of [undefined, '', '  ', '{}']) {
      const r = parseChatConfig(json);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.config).toMatchObject({
        sendIntervalMs: 2000,
        roomsPer10Min: 5,
        roomWindowMs: 600_000,
        reactionsPerMin: 30,
        slowModeSeconds: 0,
        historyLimit: 200,
        greetingsCounter: { enabled: true, maxLen: 30, threshold: 4, windowMs: 60_000, spanMs: 600_000 },
      });
      expect(r.config.sendIntervalMs).toBe(CHAT_DEFAULTS.sendIntervalMs);
      expect(r.config.roomsPer10Min).toBe(CHAT_DEFAULTS.roomsPer10Min);
      expect(r.config.reactionsPerMin).toBe(CHAT_DEFAULTS.reactionsPerMin);
      expect(r.config.historyLimit).toBe(CHAT_DEFAULTS.historyLimit);
    }
  });

  it('a partial override is merged deep over the defaults', () => {
    const r = parseChatConfig('{"sendIntervalMs":1000,"greetingsCounter":{"enabled":false}}');
    expect(r.ok && r.config.sendIntervalMs).toBe(1000);
    expect(r.ok && r.config.roomsPer10Min).toBe(5);
    expect(r.ok && r.config.greetingsCounter).toEqual({ enabled: false, maxLen: 30, threshold: 4, windowMs: 60_000, spanMs: 600_000 });
  });

  it('roomsPer10Min: 0 fails naming the field', () => {
    expect(parseChatConfig('{"roomsPer10Min":0}')).toEqual({ ok: false, failing: ['T2F_CHAT_CONFIG.roomsPer10Min'] });
  });

  it('refuses negatives, nested zeros, unknown keys and broken JSON', () => {
    expect(parseChatConfig('{"sendIntervalMs":-5}')).toEqual({ ok: false, failing: ['T2F_CHAT_CONFIG.sendIntervalMs'] });
    expect(parseChatConfig('{"greetingsCounter":{"threshold":0}}')).toEqual({
      ok: false,
      failing: ['T2F_CHAT_CONFIG.greetingsCounter.threshold'],
    });
    expect(parseChatConfig('{"slowModeSeconds":-1}')).toEqual({ ok: false, failing: ['T2F_CHAT_CONFIG.slowModeSeconds'] });
    expect(parseChatConfig('{"nope":1}')).toEqual({ ok: false, failing: ['T2F_CHAT_CONFIG.nope'] });
    expect(parseChatConfig('{not json')).toEqual({ ok: false, failing: ['T2F_CHAT_CONFIG'] });
  });

  it('slow mode 0 is allowed (it is the default)', () => {
    expect(parseChatConfig('{"slowModeSeconds":0}').ok).toBe(true);
  });

  it('the env registry declares T2F_CHAT_CONFIG as optional', () => {
    const block = envRegistry.find((b) => b.key === 'chat');
    expect(block?.vars.map((v) => v.name)).toEqual(['T2F_CHAT_CONFIG']);
  });
});
