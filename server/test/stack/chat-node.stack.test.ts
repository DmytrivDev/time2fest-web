/**
 * SPEC-16 P4b — one chat node per process on a real server (bf814488 class of defect). A Next build loads
 * `endpoints/deps` once per bundle: the route chunk (reactions, doors) and the instrumentation chunk (the 250 ms chat
 * ticker). If each copy built its own chat services, the ticker would never see the dirty marks set by the routes and
 * no `update` would ever go out. Here the route side marks one message dirty after 500 reactions in one window and
 * only the ticker (never the `chat-flush` door) may publish: exactly ONE `update` with count 500 must reach Centrifugo.
 *
 * Run against `pnpm --dir server start:prod` (or `pnpm stack`) started with `T2F_CHAT_TICKER=1` (the ticker does not run
 * in `test` otherwise), and run this suite with the same variable: `T2F_CHAT_TICKER=1 pnpm --dir server test:stack`.
 */
import { describe, expect, it } from 'vitest';
import { channelName } from '../../src/domain/realtime/channels';
import { channelRegistry } from '../../src/registries/channels';
import { envLocal, SERVER } from './env';

const ROOM = 'country:ZZ';
const env = (name: string): string | undefined => process.env[name] || envLocal[name] || undefined;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function door(path: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${SERVER}/api/_test/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = (await res.json()) as { ok: boolean; value?: Record<string, unknown> };
  expect(res.status, JSON.stringify(json)).toBe(200);
  return json.value ?? {};
}

type Event = { type?: string; id?: string; data?: { type?: string; id?: string; patch?: { reactions?: Record<string, { count: number }> } } };

/** The `update` events for `id` in the room channel's Centrifugo history (batches unpacked). */
async function updatesOf(id: string): Promise<NonNullable<Event['data']>[]> {
  const row = channelRegistry.find((r) => r.key === 'chat:country');
  const channel = row ? channelName(row, 'ZZ', env('T2F_CENTRIFUGO_PREFIX') ?? '') : undefined;
  if (channel === undefined) throw new Error('no chat:country channel');
  const res = await fetch(`${env('T2F_CENTRIFUGO_URL')}/api/history`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': env('T2F_CENTRIFUGO_API_KEY') ?? '' },
    body: JSON.stringify({ channel, limit: 100 }),
  });
  const json = (await res.json()) as { result?: { publications?: { data: { type?: string; events?: Event[] } & Event }[] } };
  const events = (json.result?.publications ?? []).flatMap((p) => (p.data.type === 'batch' ? (p.data.events ?? []) : [p.data]));
  return events.flatMap((e) => (e.data?.type === 'update' && e.data.id === id ? [e.data] : []));
}

const proof = process.env.T2F_CHAT_TICKER === '1' ? it : it.skip;

describe('P4b: the chat ticker and the routes share one chat node (production build)', () => {
  proof('500 reactions on one message in one window → exactly one update, published by the ticker', { timeout: 60_000 }, async () => {
    // A published message of a synthetic author (the flush door only drains its batch: nothing is dirty yet).
    const seeded = await door('chat/traffic', { room: ROOM, messages: 1 });
    const id = (seeded.messageIds as string[])[0] as string;
    await door('chat/flush', {});
    expect(await updatesOf(id)).toHaveLength(0);

    // 500 reactions of distinct subjects at once; the route chunk marks the message dirty once.
    const traffic = await door('chat/traffic', { room: ROOM, reactions: 500, messageId: id });
    expect(traffic.reactions).toBe(500);

    // Only the ticker can publish now. Wait for its update, then several more ticks for a second one.
    const deadline = Date.now() + 5_000;
    while ((await updatesOf(id)).length === 0 && Date.now() < deadline) await sleep(200);
    await sleep(2_000);
    const updates = await updatesOf(id);
    console.log(`[p4b] message ${id}: ${updates.length} update event(s), fireworks=${updates.map((u) => u.patch?.reactions?.fireworks?.count).join(',')}`);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.patch?.reactions?.fireworks?.count).toBe(500);
  });
});
