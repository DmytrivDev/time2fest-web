/**
 * SPEC-15 W18 — `POST /api/chat/send` in process (AC-1, AC-2, AC-3, AC-5, AC-10, AC-11, AC-12, AC-13, AC-23 reply half,
 * AC-26, AC-27, NFR-5: oversized body refused). Seams (chat-support): catalog UA/PL/DE/FR/IT/ES, switches, verdict fake, recorded channel and
 * internal events, frozen server clock (moved 3 s between sends of one subject: the 2 s interval is AC-8, W16).
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chatOf, rightsOf } from '../../src/endpoints/deps';
import { DEVICE_COOKIE } from '../../src/platform/device';
import { isAuthorId } from '../../src/presence/authorIds';
import { CookieJar, writeProbe } from '../support/authClient';
import { buildChatHarness, chatGuest, cleanSubjects, eventsOf, send, setNick, type ChatHarness, type Person } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
let c: ChatHarness;
let n = 0;
const ref = () => `${run}-p5-${(n += 1)}`;
const step = () => c.advance(3_000);
const history = async (room: string, viewer: string | null) => chatOf(c.h.deps).messages.visibleHistory(await chatOf(c.h.deps).db(), room, 200, viewer);
const replyEvents = () => c.internal.filter((e) => e.topic === 'chat.reply');

beforeAll(async () => {
  c = await buildChatHarness();
}, 60_000);

afterAll(async () => {
  c.setSwitches({ chat: true, chatRooms: {} });
  await cleanSubjects(c, made, started);
  await c.pool.query('DELETE FROM chat_messages WHERE id LIKE $1', [`${run}%`]);
  await c.pool.query('DELETE FROM passes WHERE grant_ref LIKE $1', [`${run}-%`]);
  await c.pool.end();
  await c.close();
});

describe('send (AC-1, AC-2, AC-12)', () => {
  it('AC-1: normalised text, opaque author id, nick and flag from the profile, server-clock createdAt', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'norm', made);
    await step();
    const r = await send(c, p, { room: 'country:UA', text: '  Привіт \n світ ' });
    expect(r.status).toBe(200);
    expect(r.value?.text).toBe('Привіт світ');
    expect(r.value?.createdAt).toBe(c.now());
    expect(r.value?.moderation).toBe('ok');
    const author = r.value?.author as { id: string; nick: string; flagCode: string; badges: string[]; isMine: boolean };
    expect(isAuthorId(author.id)).toBe(true);
    expect(author.id).not.toBe(p.subject);
    expect(author).toMatchObject({ nick: p.nick, flagCode: 'PL', badges: [], isMine: true });
    expect(JSON.stringify(r)).not.toContain(p.subject);
    expect('toast' in (r.value ?? {})).toBe(false);
    // The channel view carries no viewer fields.
    const [ev] = eventsOf(c, r.value!.id);
    expect(ev?.classKey).toBe('chat:country');
    expect(ev?.key).toBe('UA');
    expect(JSON.stringify(ev?.envelope)).not.toContain('isMine');
  });

  it('AC-1: without a cookie a guest is created on the first write', { timeout: 30_000 }, async () => {
    const jar = new CookieJar();
    const first = await send(c, { jar }, { room: 'world', text: 'hello' });
    // A brand-new guest has no nick yet: the guest exists (session cookie), the send asks for a nick.
    expect(first.error).toMatchObject({ code: 'validation', reason: 'nick-required' });
    const subject = ((await (await writeProbe(c.h, { jar })).json()) as { value: { subject: string } }).value.subject;
    made.push(subject);
    expect(subject).toBeTruthy();
    await setNick(c, subject, `fresh${run}`);
    await step();
    const ok = await send(c, { jar }, { room: 'world', text: 'hello' });
    expect(ok.status).toBe(200);
  });

  it('AC-2: unknown or malformed rooms -> invalid-input; country:UA ok', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'room', made);
    for (const room of ['country:ZZ', 'region:US-CA', 'World']) {
      const r = await send(c, p, { room, text: 'hi' });
      expect(r.status).toBe(400);
      expect(r.error).toMatchObject({ code: 'validation', reason: 'invalid-input' });
    }
    await step();
    expect((await send(c, p, { room: 'country:UA', text: 'hi' })).status).toBe(200);
  });

  it('AC-12: lang by the local heuristic; the verdict fake is the only call', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'lang', made);
    const cases: [string, string][] = [
      ['З Новим роком, друзі', 'uk'],
      ['Happy new year everyone', 'en'],
      ['🎉🎉', 'und'],
    ];
    for (const [text, lang] of cases) {
      await step();
      const before = c.verdicts.length;
      const r = await send(c, p, { room: 'world', text });
      expect(r.value?.lang).toBe(lang);
      expect(c.verdicts.slice(before)).toEqual([{ kind: 'message', text }]);
    }
  });
});

describe('reasons (AC-3, AC-5, AC-10)', () => {
  it('AC-3/AC-5: a banned subject without nick sending a link gets banned; no row', { timeout: 30_000 }, async () => {
    const jar = new CookieJar();
    const subject = ((await (await writeProbe(c.h, { jar })).json()) as { value: { subject: string } }).value.subject;
    made.push(subject);
    await rightsOf(c.h.deps).bans.ban({ kind: 'guest', subject, by: 'test' });
    const r = await send(c, { jar }, { room: 'world', text: 'see https://example.com' });
    expect(r.status).toBe(403);
    expect(r.error).toMatchObject({ code: 'forbidden', reason: 'banned' });
    expect((await c.pool.query('SELECT 1 FROM chat_messages WHERE subject_id = $1', [subject])).rowCount).toBe(0);
  });

  it('AC-5: a ban placed while composing is applied at send', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'banlate', made);
    await step();
    expect((await send(c, p, { room: 'world', text: 'one' })).status).toBe(200);
    await rightsOf(c.h.deps).bans.ban({ kind: 'guest', subject: p.subject, by: 'test' });
    await step();
    expect((await send(c, p, { room: 'world', text: 'two' })).error).toMatchObject({ code: 'forbidden', reason: 'banned' });
  });

  it('AC-3: each reason alone gives its code', { timeout: 60_000 }, async () => {
    const p = await chatGuest(c, 'each', made);
    await step();
    expect((await send(c, p, { room: 'world', text: '   ' })).error).toMatchObject({ code: 'validation', reason: 'empty' });
    expect((await send(c, p, { room: 'world', text: 'x'.repeat(201) })).error).toMatchObject({ code: 'validation', reason: 'too-long' });
    expect((await send(c, p, { room: 'world', text: 'go to https://example.com' })).error).toMatchObject({ code: 'validation', reason: 'link-forbidden' });

    // room-forbidden: 5 rooms used, the 6th refused.
    for (const iso of ['UA', 'PL', 'DE', 'FR', 'IT']) {
      await step();
      expect((await send(c, p, { room: `country:${iso}`, text: 'hi' })).status).toBe(200);
    }
    await step();
    const sixth = await send(c, p, { room: 'country:ES', text: 'hi' });
    expect(sixth.status).toBe(403);
    expect(sixth.error).toMatchObject({ code: 'forbidden', reason: 'room-forbidden' });

    // slow-mode with retryAfterMs to the end of the interval.
    const settings = chatOf(c.h.deps).settings;
    const db = await chatOf(c.h.deps).db();
    await settings.setSlow(db, 'country:DE', 15, c.now());
    try {
      // Past the subject's earlier DE send of the loop above.
      await c.advance(16_000);
      expect((await send(c, p, { room: 'country:DE', text: 'a' })).status).toBe(200);
      await c.advance(5_000);
      const slow = await send(c, p, { room: 'country:DE', text: 'b' });
      expect(slow.status).toBe(429);
      expect(slow.error).toMatchObject({ code: 'rate_limited', reason: 'slow-mode', retryAfterMs: 10_000 });
    } finally {
      await c.pool.query(`DELETE FROM chat_room_settings WHERE room = 'country:DE'`);
    }

    // nick-required
    const noNick = new CookieJar();
    made.push(((await (await writeProbe(c.h, { jar: noNick })).json()) as { value: { subject: string } }).value.subject);
    expect((await send(c, { jar: noNick }, { room: 'world', text: 'hi' })).error).toMatchObject({ code: 'validation', reason: 'nick-required' });
  });

  it('AC-10: chat off -> chat-closed everywhere; chatRooms closes only its room', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'sw', made);
    c.setSwitches({ chat: false });
    try {
      const r = await send(c, p, { room: 'world', text: 'hi' });
      expect(r.status).toBe(503);
      expect(r.error).toMatchObject({ code: 'unavailable', reason: 'chat-closed' });
      expect((await send(c, p, { room: 'country:PL', text: 'hi' })).error?.reason).toBe('chat-closed');
      c.setSwitches({ chat: true, chatRooms: { 'country:UA': false } });
      expect((await send(c, p, { room: 'country:UA', text: 'hi' })).error?.reason).toBe('chat-closed');
      await step();
      expect((await send(c, p, { room: 'country:PL', text: 'hi' })).status).toBe(200);
    } finally {
      c.setSwitches({ chat: true, chatRooms: {} });
    }
  });
});

describe('pass badge and moderation (AC-11, AC-13)', () => {
  it('AC-11: pass at the moment of sending, never recomputed (history and channel)', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'pass', made);
    const device = p.jar.get(DEVICE_COOKIE) ?? '';
    await step();
    const first = await send(c, p, { room: 'world', text: 'before pass' });
    const grantRef = ref();
    await rightsOf(c.h.deps).passes.grantPass({ holder: { device, paymentEmail: 'pay@example.test' }, source: 'purchase', grantRef });
    await step();
    const second = await send(c, p, { room: 'world', text: 'with pass' });
    expect((first.value?.author as { badges: string[] }).badges).toEqual([]);
    expect((second.value?.author as { badges: string[] }).badges).toEqual(['pass']);
    expect(JSON.stringify(eventsOf(c, second.value!.id)[0]?.envelope)).toContain('"badges":["pass"]');
    expect(JSON.stringify(eventsOf(c, first.value!.id)[0]?.envelope)).toContain('"badges":[]');
    await rightsOf(c.h.deps).passes.revokePass(grantRef);
    const rows = await history('world', null);
    expect(rows.find((r) => r.id === first.value!.id)?.badges).toEqual([]);
    expect(rows.find((r) => r.id === second.value!.id)?.badges).toEqual(['pass']);
  });

  // SPEC-16 AC-5 changed `review`: a trusted author's review is stored `held` (owner queue), no longer `hidden`.
  it('AC-13: block -> hidden, review -> held (SPEC-16 AC-5) for the author, no channel event, absent for another viewer', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'mod', made);
    const other = await chatGuest(c, 'viewer', made);
    try {
      for (const outcome of ['block', 'review'] as const) {
        c.setVerdict(outcome);
        await step();
        const r = await send(c, p, { room: 'country:FR', text: `rude ${outcome}` });
        expect(r.status).toBe(200);
        expect(r.value?.moderation).toBe(outcome === 'block' ? 'hidden' : 'held');
        await chatOf(c.h.deps).flushNow();
        expect(eventsOf(c, r.value!.id)).toHaveLength(0);
        expect((await history('country:FR', other.subject)).some((m) => m.id === r.value!.id)).toBe(false);
        expect((await history('country:FR', p.subject)).some((m) => m.id === r.value!.id)).toBe(true);
      }
    } finally {
      c.setVerdict('allow');
    }
  });
});

describe('replies (AC-23, AC-26, AC-27)', () => {
  it('AC-26/AC-27: excerpt <= 60 of a 150-char message; one reply event; repeat 0; own 0', { timeout: 30_000 }, async () => {
    const a = await chatGuest(c, 'orig', made);
    const b = await chatGuest(c, 'reply', made);
    await step();
    const long = `${'Слово '.repeat(25)}`.trim().slice(0, 150);
    const orig = await send(c, a, { room: 'country:IT', text: long });
    expect(orig.status).toBe(200);
    const before = replyEvents().length;
    const body = { clientId: `rep-${run}`, room: 'country:IT', text: 'agree', replyToId: orig.value!.id };
    const r = await send(c, b, body);
    expect(r.status).toBe(200);
    const replyTo = r.value?.replyTo as { id: string; nick: string; excerpt: string };
    expect(replyTo.id).toBe(orig.value!.id);
    expect(replyTo.nick).toBe(a.nick);
    expect(replyTo.excerpt.length).toBeLessThanOrEqual(60);
    expect(replyTo.excerpt.endsWith('…')).toBe(true);
    expect(replyEvents().slice(before)).toEqual([
      { topic: 'chat.reply', payload: { toSubject: a.subject, fromSubject: b.subject, messageId: r.value!.id, replyToId: orig.value!.id, room: 'country:IT' } },
    ]);
    // An idempotent repeat publishes nothing new.
    expect(await send(c, b, body)).toEqual(r);
    expect(replyEvents().length).toBe(before + 1);
    // A reply to oneself: no event.
    await step();
    const own = await send(c, a, { room: 'country:IT', text: 'me again', replyToId: orig.value!.id });
    expect(own.status).toBe(200);
    expect(replyEvents().length).toBe(before + 1);
  });

  it('AC-23: unknown, hidden, deleted, system and other-room targets -> not_found', { timeout: 60_000 }, async () => {
    const a = await chatGuest(c, 'tgt', made);
    const b = await chatGuest(c, 'tgr', made);
    const chat = chatOf(c.h.deps);
    const db = await chat.db();
    await step();
    const otherRoom = await send(c, a, { room: 'country:PL', text: 'elsewhere' });
    c.setVerdict('block');
    await step();
    const hidden = await send(c, a, { room: 'world', text: 'hidden one' });
    c.setVerdict('allow');
    await step();
    const deleted = await send(c, a, { room: 'world', text: 'to delete' });
    expect(await chat.messages.markDeleted(db, deleted.value!.id, a.subject, c.now())).toBe(true);
    const sysId = `${run}-sys`;
    await chat.messages.insert(db, {
      id: sysId,
      room: 'world',
      kind: 'system',
      createdAt: c.now(),
      subjectId: null,
      authorId: null,
      nick: null,
      flagCode: null,
      badges: [],
      lang: null,
      text: null,
      replyTo: null,
      replyToSubject: null,
      system: null,
      moderation: 'ok',
    });
    const targets = [`${run}-missing`, hidden.value!.id, deleted.value!.id, sysId, otherRoom.value!.id];
    for (const replyToId of targets) {
      await step();
      const r = await send(c, b, { room: 'world', text: 'reply', replyToId });
      expect(r.status).toBe(404);
      expect(r.error?.code).toBe('not_found');
    }
    // A refused reply does not take the interval.
    expect((await send(c, b, { room: 'world', text: 'plain' })).status).toBe(200);
  });
});

describe('body limit (NFR-5)', () => {
  // The platform's body limit (`20-validate`) answers an oversized body 400 / invalid-input for every route, before the
  // handler; the plan's "413" is not what the pipeline sends (deviation recorded in the run ledger).
  it('a 4.1 KB body is refused before the handler; a 3.5 KB body reaches the text rules', { timeout: 30_000 }, async () => {
    const p: Person = await chatGuest(c, 'big', made);
    const big = await send(c, p, { room: 'world', text: 'x'.repeat(4_200) });
    expect(big.status).toBe(400);
    expect(big.error).toMatchObject({ code: 'validation', reason: 'invalid-input' });
    const within = await send(c, p, { room: 'world', text: 'x'.repeat(3_500) });
    expect(within.error).toMatchObject({ code: 'validation', reason: 'too-long' });
  });
});
