/**
 * Quiet mode (owner decision 2026-12-29): the score is stored and `brief` rides the send answer, the channel event and
 * the history by the mark of the moment; a slow or failed score never holds the comment back.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { chatOf } from '../../src/endpoints/deps';
import { buildChatHarness, chatGuest, cleanSubjects, eventsOf, send, type ChatHarness, type Person } from './chat-support';

let c: ChatHarness;
const made: string[] = [];
const started = new Date();
let score: (text: string) => Promise<number | null> = async () => null;
const asked: string[] = [];

const depthOf = async (id: string) => (await c.pool.query('SELECT depth FROM chat_messages WHERE id = $1', [id])).rows[0]?.depth as number | null;
const eventMessage = (id: string) => (eventsOf(c, id).find((e) => e.envelope.type === 'messages')?.envelope.data as { messages: { brief?: boolean }[] } | undefined)?.messages[0];
async function historyBrief(p: Person, id: string): Promise<unknown> {
  const res = await c.h.call('/api/chat/rooms/country:UA/history', { method: 'GET', jar: p.jar, ip: p.ip });
  const body = (await res.json()) as { value: { messages: { id: string; brief?: boolean }[] } };
  const m = body.value.messages.find((x) => x.id === id);
  expect(m).toBeDefined();
  return m!.brief;
}

beforeAll(async () => {
  c = await buildChatHarness();
  c.h.deps.moderation = { ...c.h.deps.moderation!, depth: { depth: (t) => (asked.push(t), score(t)) } };
}, 60_000);
beforeEach(async () => {
  c.setVerdict('allow');
  c.setVerdictWait(null);
  c.setChatModeration({ quietPassPercent: 30, holdNewAuthorsRooms: [] });
  score = async () => null;
  await c.advance(5_000);
});
afterAll(async () => {
  await cleanSubjects(c, made, started);
  await c.pool.end();
  await c.close();
});

describe('quiet mode score', { timeout: 60_000 }, () => {
  it('a known score: answer, event and history carry `brief`; a changed mark applies at once', async () => {
    const p = await chatGuest(c, 'q1', made);
    score = async () => 0.2;
    const a = await send(c, p, { room: 'country:UA', text: 'Happy New Year from Brazil' });
    expect(a.value).toMatchObject({ moderation: 'ok', brief: true });
    expect(await depthOf(a.value!.id)).toBe(20);
    expect(eventMessage(a.value!.id)?.brief).toBe(true);
    expect(await historyBrief(p, a.value!.id)).toBe(true);
    c.setChatModeration({ quietPassPercent: 20 });
    expect(await historyBrief(p, a.value!.id)).toBe(false);
    await c.advance(5_000);
    const b = await send(c, p, { room: 'country:UA', text: 'Happy New Year from Chile' });
    expect(b.value?.brief).toBe(false);
    expect(eventMessage(b.value!.id)?.brief).toBe(false);
  });

  it('no score or a failed one: the comment goes out without `brief`', async () => {
    const p = await chatGuest(c, 'q2', made);
    for (const s of [async () => null, async () => Promise.reject(new Error('ai'))]) {
      score = s;
      await c.advance(5_000);
      const r = await send(c, p, { room: 'country:UA', text: 'no score here' });
      expect(r.value?.moderation).toBe('ok');
      expect('brief' in r.value!).toBe(false);
      expect(await depthOf(r.value!.id)).toBeNull();
    }
  });

  it('a slow score is waited for only briefly; it is stored later and the history has it', async () => {
    const p = await chatGuest(c, 'q3', made);
    let finish: (n: number) => void = () => {};
    score = () => new Promise((r) => (finish = r));
    const r = await send(c, p, { room: 'country:UA', text: 'slow score' });
    expect(r.value?.moderation).toBe('ok');
    expect('brief' in r.value!).toBe(false);
    expect(eventMessage(r.value!.id)).toBeDefined();
    finish(0.1);
    await expect.poll(() => depthOf(r.value!.id)).toBe(10);
    expect(await historyBrief(p, r.value!.id)).toBe(true);
  });

  it('a held message carries `brief` when it is released', async () => {
    const p = await chatGuest(c, 'q4', made);
    c.setChatModeration({ holdNewAuthorsRooms: ['country:UA'] });
    let open: () => void = () => {};
    c.setVerdictWait(() => new Promise((r) => (open = r)));
    score = async () => 0.1;
    const r = await send(c, p, { room: 'country:UA', text: 'held one' });
    expect(r.value?.moderation).toBe('held');
    await expect.poll(() => depthOf(r.value!.id)).toBe(10);
    open();
    await chatOf(c.h.deps).hold.settled();
    expect(eventMessage(r.value!.id)?.brief).toBe(true);
  });

  it('a comment refused before the AI asks for no score', async () => {
    const p = await chatGuest(c, 'q5', made);
    asked.length = 0;
    const r = await send(c, p, { room: 'country:UA', text: 'look https://example.com' });
    expect(r.ok).toBe(false);
    expect(asked).toEqual([]);
  });
});
