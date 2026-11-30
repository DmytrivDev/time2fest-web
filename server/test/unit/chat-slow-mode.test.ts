/**
 * SPEC-16 W19 (AC-20, AC-22, AC-23, EC-11, EC-12) — the pure slow-mode rule, plus the chat mode's version order (W21)
 * and the slow-mode service's one-publish-per-change over an in-memory fast store (W20).
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../../src/adapters/redis';
import { realClock } from '../../src/clock';
import { createChatMode, modeStateOf } from '../../src/chat/mode';
import { createChatSlowMode, spikeCountKey } from '../../src/chat/slowMode';
import { effectiveSlow, nextLastAbove, spikeOn, spikeRate, SPIKE_OFF_MS } from '../../src/domain/chat/slowMode';
import type { RightsDb } from '../../src/rights/ports';

const CFG = { spikeSlowSeconds: 5, fallbackSlowSeconds: 10, unattendedWorldSlowSeconds: 15 };
const base = { room: 'world', manual: 0, spikeOn: false, fallback: false, unattended: false };

describe('effectiveSlow ([А7])', () => {
  it('manual 20 + fallback 10 → 20', () => expect(effectiveSlow({ ...base, manual: 20, fallback: true }, CFG)).toBe(20));
  it('manual 0 + spike 5 → 5', () => expect(effectiveSlow({ ...base, spikeOn: true }, CFG)).toBe(5));
  it('EC-12: manual 0 + night 15 in world → 15', () => expect(effectiveSlow({ ...base, unattended: true }, CFG)).toBe(15));
  it('night applies to world only', () => expect(effectiveSlow({ ...base, room: 'country:UA', unattended: true }, CFG)).toBe(0));
  it('EC-11: fallback and spike together → the larger', () => expect(effectiveSlow({ ...base, room: 'country:UA', spikeOn: true, fallback: true }, CFG)).toBe(10));
  it('nothing on → 0', () => expect(effectiveSlow(base, CFG)).toBe(0));
});

describe('spike (AC-22)', () => {
  const T = 1_000_000_000_000;
  it('rate = the last 60 completed seconds', () => {
    const s = Math.floor(T / 1000);
    const b = new Map([
      [s, 100], // current second: not counted
      [s - 1, 10],
      [s - 60, 20],
      [s - 61, 1000], // outside
    ]);
    expect(spikeRate(b, T)).toBe(30);
  });
  it('on at the threshold, off after 5 min below', () => {
    let last = nextLastAbove(null, 599, 600, T);
    expect(spikeOn(last, T)).toBe(false);
    last = nextLastAbove(last, 600, 600, T);
    expect(spikeOn(last, T)).toBe(true);
    last = nextLastAbove(last, 10, 600, T + 60_000);
    expect(spikeOn(last, T + SPIKE_OFF_MS - 1)).toBe(true);
    expect(spikeOn(last, T + SPIKE_OFF_MS)).toBe(false);
  });
});

describe('chat mode ([П-6])', () => {
  it('applies newer versions only, reads the source on refresh', async () => {
    const m = createChatMode(async () => ({ on: true, version: 3 }));
    expect(m.unattended()).toBe(false);
    await m.refresh();
    expect(m.unattended()).toBe(true);
    expect(m.apply({ on: false, version: 2 })).toBe(false);
    expect(m.unattended()).toBe(true);
    expect(m.apply({ on: false, version: 4 })).toBe(true);
    expect(m.unattended()).toBe(false);
  });
  it('a failed read keeps the known state', async () => {
    const m = createChatMode(async () => {
      throw new Error('db down');
    });
    m.apply({ on: true, version: 1 });
    await m.refresh();
    expect(m.unattended()).toBe(true);
  });
  it('parses the event payload', () => {
    expect(modeStateOf({ on: true, cause: 'manual', at: 'x', version: 7 })).toEqual({ on: true, version: 7 });
    expect(modeStateOf({ on: 'yes', version: 1 })).toBeNull();
  });
});

describe('slow-mode service (W20)', () => {
  function build(fast = createMemoryStore(realClock)) {
    let now = 1_000_000_000_000;
    let fallback = false;
    const published: { room: string; seconds: number }[] = [];
    const svc = createChatSlowMode({
      db: async () => ({}) as RightsDb,
      fast: () => fast,
      memory: createMemoryStore(realClock),
      settings: { get: async () => null, all: async () => new Map() },
      defaultSeconds: 0,
      moderation: async () => ({ spikePerMinute: 600, ...CFG }),
      ai: { fallback: () => fallback },
      mode: { unattended: () => false },
      publisher: {
        async publishSlowMode(room, seconds) {
          published.push({ room, seconds });
          return 'queued' as const;
        },
      },
      clock: { now: () => now },
      log: { warn: () => undefined },
    });
    return { svc, fast, published, setNow: (t: number) => (now = t), setFallback: (on: boolean) => (fallback = on), now: () => now };
  }

  it('one event per change, two nodes on one store publish it once', async () => {
    const fast = createMemoryStore(realClock);
    const a = build(fast);
    const b = build(fast);
    await a.svc.recordSend('country:UA', a.now());
    await b.svc.recordSend('country:UA', b.now());
    a.setFallback(true);
    b.setFallback(true);
    const t = a.now() + 1000;
    a.setNow(t);
    b.setNow(t);
    await a.svc.tick(t);
    await b.svc.tick(t);
    expect([...a.published, ...b.published].filter((p) => p.room === 'country:UA')).toEqual([{ room: 'country:UA', seconds: 10 }]);
    expect([...a.published, ...b.published].filter((p) => p.room === 'world')).toEqual([{ room: 'world', seconds: 10 }]);
    const before = a.published.length + b.published.length;
    await a.svc.tick(t + 1000);
    await b.svc.tick(t + 1000);
    expect(a.published.length + b.published.length).toBe(before);
    a.setFallback(false);
    expect(await a.svc.effective({} as RightsDb, 'country:UA')).toBe(0);
  });

  it('spike: 600 sends in a minute → 5 s; off 5 min later', async () => {
    const x = build();
    const start = x.now();
    const fast = x.fast;
    // 10 sends a second for 60 s.
    for (let s = 0; s < 60; s += 1) for (let i = 0; i < 10; i += 1) await fast.incrWindow(spikeCountKey('world', Math.floor(start / 1000) + s), 120_000);
    const t = start + 60_000;
    x.setNow(t);
    await x.svc.tick(t);
    expect(x.published).toEqual([{ room: 'world', seconds: 5 }]);
    x.setNow(t + SPIKE_OFF_MS + 1000);
    await x.svc.tick(t + SPIKE_OFF_MS + 1000);
    expect(x.published).toEqual([
      { room: 'world', seconds: 5 },
      { room: 'world', seconds: 0 },
    ]);
  });
});
