/**
 * SPEC-15 W14 — chat publication, batching and cross-node `update` ordering (AC-15, AC-16, AC-21, AC-24).
 * The chat publisher and the update ticker run over this slot's Postgres (rights pool) and, where named, the shared
 * Centrifugo (test channel prefix). Two "nodes" = two independent publish ports (own batchers), chat publishers and
 * update tickers over the same database and the same fast store. Order is asserted from the publish / subscriber
 * log, never from wall time (except AC-15's ≤1 s). Skips the Centrifugo cases when it is unreachable.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import type { Centrifuge, PublicationContext } from 'centrifuge';
import { CHAT_REACTION_IDS, type ChatEventWire, type ChatReactionId, type RealtimeBatch } from '@time2fest/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCentrifugoApi } from '../../src/adapters/centrifugoApi';
import { createMemoryStore } from '../../src/adapters/redis';
import { rightsDbOfPool } from '../../src/auth/pool';
import { createChatFaults } from '../../src/chat/faults';
import type { NewChatMessage } from '../../src/chat/ports';
import { createChatPublisher, PUBLISH_ALARM_EVERY_MS, type ChatPublisher } from '../../src/chat/publisher';
import { createSqlMessageStore, createSqlReactionStore, messageWireOf } from '../../src/chat/store';
import { createChatUpdates, UPDATE_TICK_MS, type ChatUpdates } from '../../src/chat/updates';
import type { AlarmInput, FastStore, Logger } from '../../src/ports';
import type { CentrifugoApi, CentrifugoPublishInput, Scheduler } from '../../src/realtime/ports';
import { createChannelPublisher, type BatchingChannelPublisher } from '../../src/realtime/publisher';
import { channelClassesFor } from '../../src/registries/channels';
import type { RightsDb } from '../../src/rights/ports';
import { centrifugeClient, connectAndWait, describeRealtime, name, realtimeEnv } from './realtime-support';

const tag = `cp${randomBytes(3).toString('hex')}`;
const rows = channelClassesFor('test');
const messages = createSqlMessageStore();
const reactions = createSqlReactionStore();
const quiet: Logger = { info: () => {}, warn: () => {}, error: () => {} };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
const msgId = () => `${tag}-${(seq++).toString(36)}-${randomBytes(3).toString('hex')}`;

let pool: pg.Pool;
let db: RightsDb;
const publishers: BatchingChannelPublisher[] = [];
const clients: Centrifuge[] = [];

beforeAll(() => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 10 });
  db = rightsDbOfPool(pool);
});
afterAll(async () => {
  for (const p of publishers) p.stop();
  for (const c of clients) c.disconnect();
  await pool.query(`DELETE FROM chat_reactions WHERE message_id LIKE $1`, [`${tag}%`]);
  await pool.query(`DELETE FROM chat_messages WHERE id LIKE $1`, [`${tag}%`]);
  await pool.end();
});

function newRow(room: string, id = msgId(), now = Date.now()): NewChatMessage {
  return {
    id,
    room,
    kind: 'regular',
    createdAt: now,
    subjectId: `${tag}-author`,
    authorId: `a_${tag}`,
    nick: 'Tester',
    flagCode: 'UA',
    badges: [],
    lang: 'uk',
    text: 'Hello',
    replyTo: null,
    replyToSubject: null,
    system: null,
    moderation: 'ok',
  };
}

interface Node {
  port: BatchingChannelPublisher;
  chat: ChatPublisher;
  updates: ChatUpdates;
  alarms: AlarmInput[];
}

/** One node over `api`: its own batcher, chat publisher and update ticker; shared database and fast store. */
function nodeOver(api: CentrifugoApi, opts: { scheduler: Scheduler; clock: { now(): number }; fast: FastStore; chatClock?: { now(): number }; faults?: ReturnType<typeof createChatFaults> }): Node {
  const port = createChannelPublisher({ api, rows, prefix: realtimeEnv.prefix, log: quiet, scheduler: opts.scheduler, clock: opts.clock, makeId: () => randomUUID() });
  publishers.push(port);
  const alarms: AlarmInput[] = [];
  const chat = createChatPublisher({
    channel: () => port,
    db: async () => db,
    messages,
    alarm: { raise: (a) => alarms.push(a) },
    clock: opts.chatClock ?? { now: () => Date.now() },
    log: quiet,
    faults: opts.faults ?? createChatFaults(),
  });
  const updates = createChatUpdates({ db: async () => db, messages, reactions, publisher: chat, fast: () => opts.fast, clock: { now: () => Date.now() }, nodeId: randomUUID() });
  return { port, chat, updates, alarms };
}

const realTimers: Scheduler = {
  setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** Chat events of every batch, in arrival order. */
const eventsOf = (batches: RealtimeBatch[]): ChatEventWire[] => batches.flatMap((b) => b.events.map((e) => e.data as ChatEventWire));

describe('cross-node update ordering, in-process (AC-16)', () => {
  it('1 000 runs: an update of a message never precedes its messages event, also when another node took the reaction', { timeout: 180_000 }, async () => {
    // Fast clock: batch windows of 300 ms pass in 6 ms of real time.
    const SPEED = 50;
    const fastTimers: Scheduler = { setTimeout: (fn, ms) => setTimeout(fn, ms / SPEED).unref(), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
    const fastClock = { now: () => performance.now() * SPEED };
    // One shared "Centrifugo": a per-channel log in arrival order, with a jittery network delay per publish.
    const log = new Map<string, RealtimeBatch[]>();
    const api: CentrifugoApi = {
      async publish(input: CentrifugoPublishInput) {
        await sleep(Math.random() * 3);
        const list = log.get(input.channel) ?? [];
        list.push(input.data as RealtimeBatch);
        log.set(input.channel, list);
        return { status: 'ok' };
      },
      disconnectUser: async () => 'ok',
    };
    const fast = createMemoryStore({ now: () => Date.now() });
    const a = nodeOver(api, { scheduler: fastTimers, clock: fastClock, fast });
    const b = nodeOver(api, { scheduler: fastTimers, clock: fastClock, fast });

    const RUNS = 1000;
    const ids: string[] = [];
    let deferred = 0;
    let virtualNow = Date.now();
    // B's ticker runs all along with an advancing virtual time (one tick window per call).
    let ticking = true;
    const ticker = (async () => {
      while (ticking) {
        virtualNow += UPDATE_TICK_MS;
        deferred += (await b.updates.tick(virtualNow)).deferred;
        await sleep(1);
      }
    })();

    const GROUP = 50;
    for (let g = 0; g < RUNS; g += GROUP) {
      await Promise.all(
        Array.from({ length: GROUP }, async (_, i) => {
          const room = (g + i) % 2 === 0 ? 'world' : 'country:UA';
          const { row } = await messages.insert(db, newRow(room));
          ids.push(row.id);
          // Every 10th run: node B takes a reaction before node A even queued the message (B's ticker must wait).
          if (i % 10 === 0) {
            await reactions.add(db, { messageId: row.id, subjectId: `${tag}-e${i}`, reaction: 'heart', createdAt: Date.now() });
            b.updates.markDirty(room, row.id, virtualNow);
            await sleep(15);
          }
          // Node A publishes the message; node B accepts a reaction to it at the same moment.
          const published = a.chat.publishMessages(room, [row]);
          const reacted = (async () => {
            await reactions.add(db, { messageId: row.id, subjectId: `${tag}-r${i}`, reaction: 'fire', createdAt: Date.now() });
            b.updates.markDirty(room, row.id, virtualNow);
          })();
          await Promise.all([published, reacted]);
        }),
      );
    }
    // Drain: every message batch settles, every published_at is written, every dirty id goes out.
    for (let i = 0; i < 400 && (b.updates.pending() > 0 || i < 5); i++) {
      await a.port.idle();
      await a.chat.settled();
      await sleep(5);
    }
    ticking = false;
    await ticker;
    // A scheduled flush is not "running" yet: let its (fast) window pass first.
    await sleep(50);
    await b.port.idle();

    let checked = 0;
    for (const batches of log.values()) {
      const firstMessage = new Map<string, number>();
      const firstUpdate = new Map<string, number>();
      eventsOf(batches).forEach((e, n) => {
        if (e.type === 'messages') for (const m of e.messages) if (!firstMessage.has(m.id)) firstMessage.set(m.id, n);
        if (e.type === 'update' && !firstUpdate.has(e.id)) firstUpdate.set(e.id, n);
      });
      for (const [id, u] of firstUpdate) {
        const m = firstMessage.get(id);
        expect(m, `messages event of ${id}`).toBeDefined();
        expect(m!).toBeLessThan(u);
        checked++;
      }
    }
    expect(ids).toHaveLength(RUNS);
    // Every reaction reached the channel as an update (none lost by the gate).
    expect(checked).toBe(RUNS);
    // The gate was exercised: some updates had to wait for their message.
    expect(deferred).toBeGreaterThan(0);
    console.log(`[AC-16] runs ${RUNS}, updates checked ${checked}, deferred by the gate ${deferred}`);
  });
});

describe('publish failure (AC-21)', () => {
  it('a dropped batch keeps the message, is not retried, opens the gate and alarms once a minute per node', { timeout: 30_000 }, async () => {
    const calls: CentrifugoPublishInput[] = [];
    const api: CentrifugoApi = {
      async publish(input) {
        calls.push(input);
        return { status: 'unavailable' };
      },
      disconnectUser: async () => 'ok',
    };
    let chatNow = 1_000_000;
    const node = nodeOver(api, { scheduler: realTimers, clock: { now: () => performance.now() }, fast: createMemoryStore({ now: () => Date.now() }), chatClock: { now: () => chatNow } });
    const sent: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { row } = await messages.insert(db, newRow('world'));
      sent.push(row.id);
      expect(await node.chat.publishMessages('world', [row])).toBe('queued');
      await sleep(320);
      await node.port.idle();
      await node.chat.settled();
      chatNow += 10_000;
    }
    // One publish attempt per batch (each message in its own batch), never a second one.
    const published = calls.flatMap((c) => (c.data as RealtimeBatch).events.map((e) => e.id));
    expect(published).toEqual(sent.map((id) => `msg:${id}`));
    // The messages stay accepted and readable from history; their gate is open.
    const states = await messages.publishStates(db, sent);
    for (const id of sent) expect(states.get(id)?.publishedAt).not.toBeNull();
    const hist = await messages.visibleHistory(db, 'world', 200, null);
    for (const id of sent) expect(hist.some((r) => r.id === id)).toBe(true);
    // Three failures within 30 s → one alarm row; after a minute → the next one.
    expect(node.alarms).toEqual([{ level: 'log', source: 'chat', code: 'chat/publish-failed', details: { room: 'world', class: 'chat:world' } }]);
    chatNow += PUBLISH_ALARM_EVERY_MS;
    const { row } = await messages.insert(db, newRow('world'));
    await node.chat.publishMessages('world', [row]);
    await sleep(320);
    await node.port.idle();
    await node.chat.settled();
    expect(node.alarms).toHaveLength(2);
  });

  it('the publish fault switch fails without calling Centrifugo and keeps the message', async () => {
    const calls: CentrifugoPublishInput[] = [];
    const api: CentrifugoApi = { publish: async (i) => (calls.push(i), { status: 'ok' }), disconnectUser: async () => 'ok' };
    const faults = createChatFaults();
    faults.apply({ publish: true });
    const node = nodeOver(api, { scheduler: realTimers, clock: { now: () => performance.now() }, fast: createMemoryStore({ now: () => Date.now() }), faults });
    const { row } = await messages.insert(db, newRow('world'));
    expect(await node.chat.publishMessages('world', [row])).toBe('failed');
    await node.chat.settled();
    expect(calls).toEqual([]);
    expect(node.alarms.map((a) => a.code)).toEqual(['chat/publish-failed']);
    expect((await messages.get(db, row.id))?.publishedAt).not.toBeNull();
  });
});

/** An anonymous subscriber of a chat channel collecting each publication with its arrival time. */
async function subscriber(channel: string): Promise<{ at: number; batch: RealtimeBatch }[]> {
  const client = centrifugeClient(null);
  clients.push(client);
  expect(await connectAndWait(client)).toBe('connected');
  const got: { at: number; batch: RealtimeBatch }[] = [];
  const sub = client.newSubscription(channel);
  sub.on('publication', (ctx: PublicationContext) => got.push({ at: performance.now(), batch: ctx.data as RealtimeBatch }));
  const subscribed = new Promise<void>((resolve) => sub.once('subscribed', () => resolve()));
  sub.subscribe();
  await subscribed;
  return got;
}

async function waitFor(pred: () => boolean, ms: number): Promise<boolean> {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (pred()) return true;
    await sleep(20);
  }
  return pred();
}

describeRealtime('chat publication against Centrifugo', () => {
  const realApi = () => createCentrifugoApi({ url: realtimeEnv.url ?? '', apiKey: realtimeEnv.apiKey ?? '', log: quiet });
  const realClock = { now: () => performance.now() };

  it('AC-15: an accepted message reaches a second subscribed client within 1 s', { timeout: 30_000 }, async () => {
    const got = await subscriber(name('chat:country', 'UA'));
    const node = nodeOver(realApi(), { scheduler: realTimers, clock: realClock, fast: createMemoryStore({ now: () => Date.now() }) });
    const delays: number[] = [];
    for (let i = 0; i < 5; i++) {
      const { row } = await messages.insert(db, newRow('country:UA'));
      const t0 = performance.now();
      expect(await node.chat.publishMessages('country:UA', [row])).toBe('queued');
      const seen = () => got.find((g) => eventsOf([g.batch]).some((e) => e.type === 'messages' && e.messages.some((m) => m.id === row.id)));
      expect(await waitFor(() => seen() !== undefined, 2_000)).toBe(true);
      delays.push(seen()!.at - t0);
      // The wire message is the broadcast view: no per-viewer fields.
      const wire = eventsOf([seen()!.batch]).flatMap((e) => (e.type === 'messages' ? e.messages : [])).find((m) => m.id === row.id)!;
      expect(wire).toEqual(messageWireOf((await messages.get(db, row.id))!));
      expect(wire.author?.isMine).toBeUndefined();
      await sleep(400);
    }
    console.log(`[AC-15] delivery ms ${JSON.stringify(delays.map(Math.round))}`);
    for (const d of delays) expect(d).toBeLessThanOrEqual(1_000);
  });

  it('AC-16: two nodes on the real channel — the subscriber never sees an update before its message (20 runs)', { timeout: 60_000 }, async () => {
    const got = await subscriber(name('chat:world'));
    const fast = createMemoryStore({ now: () => Date.now() });
    const a = nodeOver(realApi(), { scheduler: realTimers, clock: realClock, fast });
    const b = nodeOver(realApi(), { scheduler: realTimers, clock: realClock, fast });
    const ids: string[] = [];
    await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        await sleep(i * 37);
        const { row } = await messages.insert(db, newRow('world'));
        ids.push(row.id);
        await Promise.all([
          a.chat.publishMessages('world', [row]),
          (async () => {
            await reactions.add(db, { messageId: row.id, subjectId: `${tag}-x${i}`, reaction: 'heart', createdAt: Date.now() });
            b.updates.markDirty('world', row.id, Date.now());
            await b.updates.tick(Date.now());
          })(),
        ]);
      }),
    );
    // B's ticker at 250 ms until every update is out.
    for (let i = 0; i < 40 && b.updates.pending() > 0; i++) {
      await sleep(UPDATE_TICK_MS);
      await a.chat.settled();
      await b.updates.tick(Date.now());
    }
    await b.port.idle();
    const updated = (id: string) => eventsOf(got.map((g) => g.batch)).some((e) => e.type === 'update' && e.id === id);
    expect(await waitFor(() => ids.every(updated), 3_000)).toBe(true);
    const all = eventsOf(got.map((g) => g.batch));
    for (const id of ids) {
      const m = all.findIndex((e) => e.type === 'messages' && e.messages.some((x) => x.id === id));
      const u = all.findIndex((e) => e.type === 'update' && e.id === id);
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThan(u);
    }
  });

  it('AC-24: 500 reactions in ~300 ms → at most one update per batch, final counts equal history', { timeout: 60_000 }, async () => {
    const got = await subscriber(name('chat:country', 'UA'));
    const fast = createMemoryStore({ now: () => Date.now() });
    const node = nodeOver(realApi(), { scheduler: realTimers, clock: realClock, fast });
    const { row } = await messages.insert(db, newRow('country:UA'));
    await node.chat.publishMessages('country:UA', [row]);
    await sleep(350);
    await node.port.idle();
    await node.chat.settled();

    // The 250 ms ticker runs while the reactions arrive.
    let ticking = true;
    const ticker = (async () => {
      while (ticking) {
        await node.updates.tick(Date.now());
        await sleep(UPDATE_TICK_MS);
      }
    })();
    const kinds: ChatReactionId[] = CHAT_REACTION_IDS.slice(0, 5) as unknown as ChatReactionId[];
    const t0 = performance.now();
    await Promise.all(
      Array.from({ length: 500 }, async (_, i) => {
        await reactions.add(db, { messageId: row.id, subjectId: `${tag}-s${i}`, reaction: kinds[i % kinds.length]!, createdAt: Date.now() });
        node.updates.markDirty('country:UA', row.id, Date.now());
      }),
    );
    const spent = performance.now() - t0;
    await sleep(UPDATE_TICK_MS * 3);
    ticking = false;
    await ticker;
    await node.updates.tick(Date.now());
    await sleep(400);
    await node.port.idle();

    const expected = messageWireOf((await messages.get(db, row.id))!, (await reactions.counts(db, [row.id])).get(row.id)).reactions;
    const perBatch = got.map((g) => g.batch.events.filter((e) => (e.data as ChatEventWire).type === 'update' && (e.data as { id: string }).id === row.id).length);
    const updates = eventsOf(got.map((g) => g.batch)).filter((e): e is Extract<ChatEventWire, { type: 'update' }> => e.type === 'update' && e.id === row.id);
    console.log(`[AC-24] 500 reactions in ${Math.round(spent)} ms → ${updates.length} updates over ${perBatch.filter((n) => n > 0).length} batches`);
    expect(updates.length).toBeGreaterThan(0);
    expect(Math.max(...perBatch)).toBe(1);
    expect(updates.at(-1)!.patch.reactions).toEqual(expected);
    expect(Object.values(expected ?? {}).reduce((s, c) => s + c.count, 0)).toBe(500);
  });
});
