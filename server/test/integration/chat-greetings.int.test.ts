/**
 * SPEC-15 W55 — the greetings counter (AC-30, AC-31, [А9]) in process over Postgres, frozen server clock.
 * The server never hides a greeting: every one is a regular message on the channel and in the history; after the
 * `chat-flush` step (`flushNow`) one `greetings-counter` row per room-minute appears when 4+ identical short
 * greetings came inside 10 min after the room's midnight (count = identical from the 4th on). Outside the span,
 * with the flag off, or for pass holders' messages nothing is counted.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chatOf, presenceOf, rightsOf } from '../../src/endpoints/deps';
import { DEVICE_COOKIE } from '../../src/platform/device';
import { buildChatHarness, chatGuest, cleanSubjects, send, type ChatHarness, type Person } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const UA_MIDNIGHT = Date.parse('2026-12-31T22:00:00Z');
const EVENT = `ev-ua-${run}`;
const GREETING = 'З Новим Роком!';
const grants: string[] = [];

/** Adds the UA midnight event to the catalog and the live air of the harness (before the first presence read). */
function addMidnight(c: ChatHarness): void {
  const deps = c.h.deps;
  const base = deps.catalogStore!.read.bind(deps.catalogStore);
  deps.catalogStore = {
    ...deps.catalogStore!,
    read: async () => ({ ...(await base()), events: [{ eventId: EVENT, zoneId: 'z-ua', countryIso: 'UA', slot: 'midnight', sortIndex: 1 }] }),
  };
  deps.live = { ...deps.live!, events: { events: async () => [{ eventId: EVENT, zoneId: 'z-ua', moment: UA_MIDNIGHT, nonMidnight: false, hidden: false }] } };
  presenceOf(deps).clear();
}

const toTime = (c: ChatHarness, at: number) => c.advance(at - c.now());

const regular = (c: ChatHarness, text: string) =>
  c.published.filter((e) => {
    const j = JSON.stringify(e.envelope);
    return j.includes('"kind":"regular"') && j.includes(JSON.stringify(text).slice(1, -1));
  });
const counters = (c: ChatHarness) => c.published.filter((e) => JSON.stringify(e.envelope).includes('"greetings-counter"'));
const history = async (c: ChatHarness, room: string) => {
  const chat = chatOf(c.h.deps);
  return chat.messages.visibleHistory(await chat.db(), room, 200, null);
};

/** One send of `text` from each of `who`, one second apart, starting at `at`; returns the message ids. */
async function burst(c: ChatHarness, who: Person[], text: string, at: number): Promise<string[]> {
  await toTime(c, at);
  const ids: string[] = [];
  for (const p of who) {
    const r = await send(c, p, { room: 'country:UA', text });
    expect(r.status).toBe(200);
    ids.push(r.value!.id);
    await c.advance(1_000);
  }
  return ids;
}

describe('greetings counter', { timeout: 180_000 }, () => {
  let c: ChatHarness;
  const made: string[] = [];
  let people: Person[] = [];

  beforeAll(async () => {
    c = await buildChatHarness();
    addMidnight(c);
    people = await Promise.all(Array.from({ length: 10 }, (_, i) => chatGuest(c, `g${i}`, made)));
  }, 120_000);

  afterAll(async () => {
    for (const g of grants) await rightsOf(c.h.deps).passes.revokePass(g).catch(() => undefined);
    await cleanSubjects(c, made, started);
    await c.pool.query('DELETE FROM passes WHERE grant_ref LIKE $1', [`${run}-%`]);
    await c.pool.query(`DELETE FROM chat_messages WHERE room = 'country:UA' AND (created_at BETWEEN $1 AND $2)`, [UA_MIDNIGHT - 1, UA_MIDNIGHT + 3_600_000]);
    await c.pool.end();
    await c.close();
  });

  it('AC-30: 10 identical after the UA midnight -> 10 regular events for everyone, history intact, one counter count 7', async () => {
    const ids = await burst(c, people, GREETING, UA_MIDNIGHT + 5_000);
    await chatOf(c.h.deps).flushNow();
    expect(regular(c, GREETING)).toHaveLength(10);
    const hist = (await history(c, 'country:UA')).filter((r) => r.kind === 'regular' && ids.includes(r.id));
    expect(hist).toHaveLength(10);
    expect(hist.every((r) => r.moderation === 'ok')).toBe(true);
    const rows = counters(c);
    expect(rows).toHaveLength(1);
    const json = JSON.stringify(rows[0]!.envelope);
    expect(json).toContain('"count":7');
    expect(json).toContain(`"eventId":"${EVENT}"`);
    expect(rows[0]!.key).toBe('UA');
    const stored = (await history(c, 'country:UA')).filter((r) => r.kind === 'system' && r.system?.kind === 'greetings-counter');
    expect(stored).toHaveLength(1);
    expect(stored[0]!.id).toBe(`gc:country:UA:${Math.floor((UA_MIDNIGHT + 5_000) / 60_000)}`);
    // A second flush (or another node) adds nothing for the same minute.
    await chatOf(c.h.deps).flushNow();
    expect(counters(c)).toHaveLength(1);
  });

  it('AC-31: pass holders are never counted (4 plain + 3 pass of the same text -> count 1)', async () => {
    const before = counters(c).length;
    // Fresh guests: a pass is read at the first send (a holder who already sent keeps the cached answer).
    const holders = await Promise.all(Array.from({ length: 3 }, (_, i) => chatGuest(c, `h${i}`, made)));
    for (const [i, p] of holders.entries()) {
      const grantRef = `${run}-gr-${i}`;
      grants.push(grantRef);
      await rightsOf(c.h.deps).passes.grantPass({ holder: { device: p.jar.get(DEVICE_COOKIE) ?? '', paymentEmail: `pay${i}-${run}@example.test` }, source: 'purchase', grantRef });
    }
    const text = 'Слава Україні';
    await burst(c, [...people.slice(0, 4), ...holders], text, UA_MIDNIGHT + 3 * 60_000 + 5_000);
    await chatOf(c.h.deps).flushNow();
    expect(regular(c, text)).toHaveLength(7);
    const rows = counters(c).slice(before);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0]!.envelope)).toContain('"count":1');
    // Three pass holders plus three plain ones of one text: nobody reaches the threshold of counted messages.
    const text2 = 'Ура ура';
    await burst(c, holders, text2, UA_MIDNIGHT + 4 * 60_000 + 5_000);
    await burst(c, people.slice(0, 3), text2, UA_MIDNIGHT + 4 * 60_000 + 20_000);
    await chatOf(c.h.deps).flushNow();
    expect(regular(c, text2)).toHaveLength(6);
    expect(counters(c).slice(before)).toHaveLength(1);
  });

  it('AC-30: outside the 10-minute span nothing is counted, every message stays regular', async () => {
    const before = counters(c).length;
    const text = 'Привіт усім';
    await burst(c, people, text, UA_MIDNIGHT + 11 * 60_000 + 5_000);
    await chatOf(c.h.deps).flushNow();
    expect(regular(c, text)).toHaveLength(10);
    expect(counters(c)).toHaveLength(before);
  });

  it('the ticker closes a finished minute by itself', async () => {
    const before = counters(c).length;
    const text = 'Вітаю всіх';
    await burst(c, people.slice(0, 5), text, UA_MIDNIGHT + 6 * 60_000 + 5_000);
    expect(counters(c)).toHaveLength(before);
    await c.advance(60_000);
    await chatOf(c.h.deps).tick(c.now());
    await chatOf(c.h.deps).publisher.settled();
    expect(counters(c)).toHaveLength(before + 1);
    expect(JSON.stringify(counters(c).at(-1)!.envelope)).toContain('"count":2');
  });

  it('flag off: greetings are published, no counter rows', async () => {
    const off = await buildChatHarness();
    (off.h.deps.env.vars as Record<string, unknown>).T2F_CHAT_CONFIG = JSON.stringify({ greetingsCounter: { enabled: false } });
    addMidnight(off);
    const madeOff: string[] = [];
    try {
      const ppl = await Promise.all(Array.from({ length: 6 }, (_, i) => chatGuest(off, `o${i}`, madeOff)));
      expect(chatOf(off.h.deps).config.greetingsCounter.enabled).toBe(false);
      await burst(off, ppl, GREETING, UA_MIDNIGHT + 5_000);
      await chatOf(off.h.deps).flushNow();
      expect(regular(off, GREETING)).toHaveLength(6);
      expect(counters(off)).toHaveLength(0);
    } finally {
      await cleanSubjects(off, madeOff, started);
      await off.pool.query(`DELETE FROM chat_messages WHERE room = 'country:UA' AND (created_at BETWEEN $1 AND $2)`, [UA_MIDNIGHT - 1, UA_MIDNIGHT + 3_600_000]);
      await off.pool.end();
      await off.close();
    }
  });
});
