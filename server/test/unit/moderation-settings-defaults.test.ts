/** SPEC-16 AC-58 (OQ-1): AI ceiling defaults $100 / night, $200 / month; spend alarms at 50 / 80 / 100 % of the new sums. */
import { describe, expect, it } from 'vitest';
import { createPayloadModerationSettings } from '../../src/adapters/payloadModerationSettings';
import { DEFAULT_SETTINGS } from '../../src/domain/moderation/settings';
import { aiPricesFrom, levelsAt, usdToMicros } from '../../src/domain/moderation/spend';
import { moderationSettings } from '../../src/globals/moderationSettings';
import { createSpendCounter, type SpendStore } from '../../src/moderation/spend';
import type { AlarmInput } from '../../src/ports';

const PRICES = aiPricesFrom({ anthropic: { input: '0.10', output: '0.50', cacheRead: '0.01', cacheWrite: '0.125' } });
const NIGHT = Date.UTC(2027, 0, 1, 0, 30);

const field = (name: string) => {
  const f = (moderationSettings.fields as { name?: string; defaultValue?: unknown }[]).find((x) => x.name === name);
  return f?.defaultValue;
};

describe('ceiling defaults (AC-58)', () => {
  it('domain defaults and global defaultValue are 100 / 200 and the unattended pair 0.35 / 0.65', () => {
    expect([DEFAULT_SETTINGS.nightCeilingUsd, DEFAULT_SETTINGS.monthCeilingUsd]).toEqual([100, 200]);
    expect([field('nightCeilingUsd'), field('monthCeilingUsd')]).toEqual([100, 200]);
    expect([DEFAULT_SETTINGS.unattendedReviewThreshold, DEFAULT_SETTINGS.unattendedBlockThreshold]).toEqual([0.35, 0.65]);
    expect([field('unattendedReviewThreshold'), field('unattendedBlockThreshold')]).toEqual([0.35, 0.65]);
  });

  it('the adapter returns 100 / 200 for an empty document and keeps stored values', async () => {
    const doc: { value: Record<string, unknown> } = { value: {} };
    const payload = { findGlobal: async () => doc.value } as never;
    const store = createPayloadModerationSettings({ payload: async () => payload, journal: { append: async () => {} } as never, clock: { now: () => 0 } });
    const empty = await store.read();
    expect([empty.nightCeilingUsd, empty.monthCeilingUsd]).toEqual([100, 200]);
    doc.value = { nightCeilingUsd: 70, monthCeilingUsd: 150 };
    const set = await store.read();
    expect([set.nightCeilingUsd, set.monthCeilingUsd]).toEqual([70, 150]);
  });
});

describe('spend alarms against the new sums (AC-58)', () => {
  it('levelsAt crosses 50 / 80 / 100 % at $50 / $80 / $100 (night) and $100 / $160 / $200 (month)', () => {
    const lv = (usd: number, ceil: number) => levelsAt(usdToMicros(usd), usdToMicros(ceil));
    expect(lv(49.99, 100)).toEqual([]);
    expect(lv(50, 100)).toEqual([50]);
    expect(lv(80, 100)).toEqual([50, 80]);
    expect(lv(100, 100)).toEqual([50, 80, 100]);
    expect(lv(99.99, 200)).toEqual([]);
    expect(lv(100, 200)).toEqual([50]);
    expect(lv(160, 200)).toEqual([50, 80]);
    expect(lv(200, 200)).toEqual([50, 80, 100]);
  });

  function setup() {
    const sums = new Map<string, number>();
    const claimed = new Set<string>();
    const store: SpendStore = {
      add: async (p, m) => {
        sums.set(p, (sums.get(p) ?? 0) + m);
        return sums.get(p) ?? 0;
      },
      read: async (ps) => new Map(ps.map((p) => [p, sums.get(p) ?? 0])),
      claimAlarm: async (p, l) => {
        const k = `${p}:${l}`;
        if (claimed.has(k)) return false;
        claimed.add(k);
        return true;
      },
      set: async (p, m) => void sums.set(p, m),
    };
    const alarms: AlarmInput[] = [];
    const ceiling: boolean[] = [];
    const counter = createSpendCounter({
      store,
      settings: { read: async () => DEFAULT_SETTINGS },
      layer: { setCeiling: (r) => void ceiling.push(r) },
      prices: PRICES,
      clock: { now: () => NIGHT },
      alarm: { raise: (a) => void alarms.push(a) },
      log: { info: () => {}, warn: () => {}, error: () => {} },
    });
    const codes = () => alarms.map((a) => `${a.code}:${a.level}`);
    return { counter, alarms, ceiling, codes };
  }

  it('night: spend_50 (log) at $50, spend_80 (page) at $80, spend_100 (page) at $100, then the fallback filter', async () => {
    const { counter, ceiling, codes } = setup();
    await counter.tick();
    for (const [usd, expected] of [
      [49, []],
      [50, ['spend_50:log']],
      [80, ['spend_50:log', 'spend_80:page']],
      [99, ['spend_50:log', 'spend_80:page']],
    ] as [number, string[]][]) {
      await counter.setSpendForDoor('night', usd);
      await counter.tick();
      expect(codes()).toEqual(expected);
    }
    expect(counter.reached()).toBe(false);
    await counter.setSpendForDoor('night', 100);
    await counter.tick();
    expect(codes()).toEqual(['spend_50:log', 'spend_80:page', 'spend_100:page']);
    expect(counter.reached()).toBe(true);
    expect(ceiling.at(-1)).toBe(true);
    expect(counter.totals().night?.ceilingUsd).toBe(100);
  });

  it('month: alarms at $100 / $160 / $200 while the night bucket stays quiet', async () => {
    const { counter, alarms, codes } = setup();
    await counter.tick();
    await counter.setSpendForDoor('month', 99);
    await counter.tick();
    expect(codes()).toEqual([]);
    await counter.setSpendForDoor('month', 100);
    await counter.tick();
    expect(codes()).toEqual(['spend_50:log']);
    await counter.setSpendForDoor('month', 160);
    await counter.tick();
    await counter.setSpendForDoor('month', 200);
    await counter.tick();
    expect(codes()).toEqual(['spend_50:log', 'spend_80:page', 'spend_100:page']);
    expect(alarms.every((a) => String((a.details as { period?: string }).period).startsWith('month:'))).toBe(true);
    expect(counter.totals().month.ceilingUsd).toBe(200);
    expect(counter.reached()).toBe(true);
  });
});
