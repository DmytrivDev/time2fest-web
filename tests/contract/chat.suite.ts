import { describe, expect, it } from 'vitest';
import type { ChatEvent, ChatService } from '@/lib/api/contracts/chat';
import type { ApiError } from '@/lib/api/result';
import { MAX_TEXT } from '@/lib/chat/send';
import type { ChatMessage, Ms, ReactionId, RoomId } from '@/lib/data/types';

/** What a chat suite run needs from the world around the adapter (sim: stores and a fake clock; http: the server's test doors). */
export interface ChatSuiteCtx {
  /** Seven distinct country rooms of the data set (`country:<ISO>`); the suite uses them in order. */
  rooms(): readonly RoomId[];
  /** The current site clock. */
  now(): Ms;
  /** Moves the site clock forward by `ms` (sim: the fake clock the adapter reads; http: door `clock`, frozen). */
  advance(ms: Ms): Promise<void>;
  /** `svc`'s subject gets a nick (unique) and a flag; resolves to the nick. */
  giveNick(svc: ChatService): Promise<string>;
  /** Puts messages of other authors into `room`, oldest first, each one `stepMs` after the previous; resolves to their ids. */
  seed(room: RoomId, texts: readonly string[]): Promise<readonly string[]>;
  /** Slow mode of `room` in seconds (0 — off). */
  setSlow(room: RoomId, seconds: number): Promise<void>;
  /** Chat on (true) or off (false) for everybody. */
  setChatOpen(open: boolean): Promise<void>;
  /** `svc`'s subject is banned; sim has no bans (`canBan: false`). */
  ban(svc: ChatService): Promise<void>;
  /** The adapter can ban a subject. */
  canBan: boolean;
  /**
   * The server-only rules: 2 s interval, `chat-closed` reason, `not_found` for unknown targets, `forbidden` for
   * somebody else's message, idempotency of `clientId`, text normalisation beyond trimming.
   */
  serverRules: boolean;
  /** Events reach `subscribeRoom` listeners (http needs a realtime transport the contract run does not have). */
  pushes: boolean;
  /**
   * SPEC-16 held flow (AC-50). Absent: the held cases skip (http: until the doors `chat-seed` / moderation `verdict` are wired
   * into the http test; sim: `holdNextSends` + `applyHeldVerdict`).
   */
  held?: {
    /** The next send of `svc` into `room` is held. */
    holdNext(svc: ChatService, room: RoomId): Promise<void>;
    /** A moderation verdict over a held message: release (to ok, new `createdAt`) or hide. */
    verdict(room: RoomId, id: string, verdict: 'release' | 'hide'): Promise<void>;
  };
  /** Reports work (http: needs the P7 route `/api/chat/reports`). Absent or false: the report cases skip. */
  canReport?: boolean;
  /**
   * Translation (http: needs the P8 route). Absent: the translate cases skip. `exhaustCeiling(true)` simulates the used-up AI
   * ceiling (owner 29.11: no per-pass limit, only the ceiling gives `translate-limit`); absent: that case skips.
   */
  translate?: {
    /** `svc`'s subject gets a pass. */
    givePass(svc: ChatService): Promise<void>;
    exhaustCeiling?(on: boolean): Promise<void>;
  };
}

async function unwrap<T>(p: Promise<{ ok: true; value: T } | { ok: false; error: ApiError }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`${r.error.code}/${r.error.reason ?? ''}`);
  return r.value;
}

async function errorOf(p: Promise<{ ok: boolean; error?: ApiError }>): Promise<ApiError> {
  const r = await p;
  if (r.ok || !r.error) throw new Error('expected a failure, got ok');
  return r.error;
}

let seq = 0;
const cid = (tag: string): string => `suite-${tag}-${Date.now().toString(36)}-${seq++}`;

/** One behaviour suite for the `chat` domain (SPEC-15 AC-49), run on sim and http. */
export function describeDomain(name: string, makeService: () => ChatService, ctx: ChatSuiteCtx): void {
  describe(name, () => {
    /** A subject with a nick, and a send helper that waits out the 2 s interval of the server first. */
    async function writer(): Promise<{ svc: ChatService; nick: string; send: (room: RoomId, text: string, extra?: { replyToId?: string; clientId?: string }) => Promise<ChatMessage> }> {
      const svc = makeService();
      const nick = await ctx.giveNick(svc);
      return {
        svc,
        nick,
        async send(room, text, extra = {}) {
          await ctx.advance(2_100);
          return unwrap(svc.send({ clientId: extra.clientId ?? cid('s'), room, text, ...(extra.replyToId ? { replyToId: extra.replyToId } : {}) }));
        },
      };
    }

    const reaction: ReactionId = 'fireworks';

    it('history of a room nobody wrote to is an empty list', async () => {
      const room = ctx.rooms()[6]!;
      expect(await unwrap(makeService().history(room))).toEqual([]);
    });

    it('history returns the room oldest first with author fields', async () => {
      const room = ctx.rooms()[0]!;
      const ids = await ctx.seed(room, ['first one', 'second one', 'third one']);
      const list = await unwrap(makeService().history(room));
      const mine = list.filter((m) => ids.includes(m.id));
      expect(mine.map((m) => m.text)).toEqual(['first one', 'second one', 'third one']);
      expect(mine[0]).toMatchObject({ room, kind: 'regular', moderation: 'ok' });
      expect(mine[0]!.author).toMatchObject({ nick: expect.any(String), flagCode: expect.any(String) });
      expect(mine.map((m) => m.createdAt)).toEqual([...mine.map((m) => m.createdAt)].sort((a, b) => a - b));
    });

    it('history with a limit returns the newest messages of that size', async () => {
      const room = ctx.rooms()[1]!;
      await ctx.seed(room, ['a1', 'a2', 'a3', 'a4']);
      const list = await unwrap(makeService().history(room, { limit: 2 }));
      expect(list.map((m) => m.text)).toEqual(['a3', 'a4']);
    });

    it('subscribeRoom gives an unsubscribe, and the connection is ok once the room is read', async () => {
      const svc = makeService();
      const room = ctx.rooms()[2]!;
      const off = svc.subscribeRoom(room, () => {});
      expect(typeof off).toBe('function');
      await unwrap(svc.history(room));
      expect(svc.connection(room)).toBe('ok');
      off();
    });

    it('a message sent after subscribing reaches the subscriber; after unsubscribing nothing arrives', async (t) => {
      if (!ctx.pushes) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[2]!;
      const events: ChatEvent[] = [];
      const off = w.svc.subscribeRoom(room, (e) => events.push(e));
      const sent = await w.send(room, 'live one');
      const carries = (e: ChatEvent): boolean => (e.type === 'messages' || e.type === 'snapshot') && e.messages.some((m) => m.id === sent.id);
      expect(events.some(carries)).toBe(true);
      off();
      const before = events.length;
      await w.send(room, 'after off');
      expect(events.length).toBe(before);
    });

    it('send: text is trimmed, the author is mine, and the message is in the history', async () => {
      const w = await writer();
      const room = ctx.rooms()[2]!;
      const sent = await w.send(room, '  Hello room  ');
      // Server rules: a new author may be answered `held` (the unattended mode holds new authors in every room, AC-43).
      expect(sent).toMatchObject({ room, kind: 'regular', text: 'Hello room' });
      expect(ctx.serverRules ? ['ok', 'held'] : ['ok']).toContain(sent.moderation);
      expect(sent.author).toMatchObject({ nick: w.nick, isMine: true });
      const hist = await unwrap(w.svc.history(room));
      expect(hist.find((m) => m.id === sent.id)?.text).toBe('Hello room');
    });

    it('send: the server collapses inner whitespace and line breaks (NFC, one space)', async (t) => {
      if (!ctx.serverRules) return t.skip();
      const w = await writer();
      const sent = await w.send(ctx.rooms()[2]!, 'one   two\nthree');
      expect(sent.text).toBe('one two three');
    });

    it('send: every validation reason (empty, too-long, link-forbidden) answers validation and leaves no message', async () => {
      const w = await writer();
      const room = ctx.rooms()[3]!;
      await ctx.advance(2_100);
      expect(await errorOf(w.svc.send({ clientId: cid('e'), room, text: '   ' }))).toMatchObject({ code: 'validation', reason: 'empty' });
      expect(await errorOf(w.svc.send({ clientId: cid('l'), room, text: 'x'.repeat(MAX_TEXT + 1) }))).toMatchObject({ code: 'validation', reason: 'too-long' });
      expect(await errorOf(w.svc.send({ clientId: cid('k'), room, text: 'see example.com now' }))).toMatchObject({ code: 'validation', reason: 'link-forbidden' });
      const hist = await unwrap(w.svc.history(room));
      expect(hist.filter((m) => m.author?.isMine)).toEqual([]);
    });

    it('send: a subject without a nick gets nick-required; the text rules are checked before it', async () => {
      const svc = makeService();
      const room = ctx.rooms()[3]!;
      await ctx.advance(2_100);
      expect(await errorOf(svc.send({ clientId: cid('n'), room, text: 'hello' }))).toMatchObject({ code: 'validation', reason: 'nick-required' });
      expect(await errorOf(svc.send({ clientId: cid('n2'), room, text: '' }))).toMatchObject({ code: 'validation', reason: 'empty' });
      expect(await errorOf(svc.send({ clientId: cid('n3'), room, text: 'go to example.com' }))).toMatchObject({ code: 'validation', reason: 'link-forbidden' });
    });

    it('send: slow mode answers rate_limited with retryAfterMs to the end of the interval, and ends with it', async () => {
      const w = await writer();
      const room = ctx.rooms()[4]!;
      await ctx.setSlow(room, 15);
      try {
        await w.send(room, 'before slow');
        await ctx.advance(5_000);
        const err = await errorOf(w.svc.send({ clientId: cid('slow'), room, text: 'too soon' }));
        expect(err).toMatchObject({ code: 'rate_limited', reason: 'slow-mode' });
        expect(err.retryAfterMs).toBeGreaterThan(8_000);
        expect(err.retryAfterMs).toBeLessThanOrEqual(10_100);
        // The text rules come before slow mode.
        expect(await errorOf(w.svc.send({ clientId: cid('slow2'), room, text: 'x.com' }))).toMatchObject({ code: 'validation', reason: 'link-forbidden' });
        await ctx.advance(11_000);
        const again = await unwrap(w.svc.send({ clientId: cid('slow3'), room, text: 'after slow' }));
        expect(again.text).toBe('after slow');
      } finally {
        await ctx.setSlow(room, 0);
      }
    });

    it('slow mode: a reader who opens the room while it is on sees it after reading the history; off again → 0', async () => {
      const room = ctx.rooms()[3]!;
      await ctx.setSlow(room, 15);
      try {
        const svc = makeService();
        await unwrap(svc.history(room));
        expect(svc.slowModeSeconds(room, ctx.now())).toBe(15);
        await ctx.setSlow(room, 0);
        await unwrap(svc.history(room));
        expect(svc.slowModeSeconds(room, ctx.now())).toBe(0);
      } finally {
        await ctx.setSlow(room, 0);
      }
    });

    it('send: a second message within 2 s of the first answers rate_limited (server interval)', async (t) => {
      if (!ctx.serverRules) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[4]!;
      await w.send(room, 'first');
      await ctx.advance(500);
      const err = await errorOf(w.svc.send({ clientId: cid('fast'), room, text: 'second' }));
      expect(err.code).toBe('rate_limited');
      expect(err.retryAfterMs).toBeGreaterThan(0);
      expect(err.retryAfterMs).toBeLessThanOrEqual(2_000);
    });

    it('send: chat off answers unavailable (chat-closed on the server); on again it works', async () => {
      const w = await writer();
      const room = ctx.rooms()[4]!;
      await ctx.setChatOpen(false);
      try {
        await ctx.advance(2_100);
        const err = await errorOf(w.svc.send({ clientId: cid('closed'), room, text: 'hello' }));
        expect(err.code).toBe('unavailable');
        if (ctx.serverRules) expect(err.reason).toBe('chat-closed');
      } finally {
        await ctx.setChatOpen(true);
      }
      expect((await w.send(room, 'open again')).text).toBe('open again');
    });

    it('send: a banned subject gets forbidden/banned, before any text rule', async (t) => {
      if (!ctx.canBan) return t.skip();
      const w = await writer();
      await ctx.ban(w.svc);
      await ctx.advance(2_100);
      expect(await errorOf(w.svc.send({ clientId: cid('ban'), room: ctx.rooms()[4]!, text: 'hello' }))).toMatchObject({ code: 'forbidden', reason: 'banned' });
      expect(await errorOf(w.svc.send({ clientId: cid('ban2'), room: ctx.rooms()[4]!, text: '' }))).toMatchObject({ code: 'forbidden', reason: 'banned' });
    });

    it('send: the sixth different room in 10 minutes is room-forbidden; the rooms already used still work', async () => {
      const w = await writer();
      const rooms = ctx.rooms();
      for (const room of rooms.slice(0, 5)) await w.send(room, 'hi');
      await ctx.advance(2_100);
      expect(await errorOf(w.svc.send({ clientId: cid('r6'), room: rooms[5]!, text: 'hi' }))).toMatchObject({ code: 'forbidden', reason: 'room-forbidden' });
      expect((await w.send(rooms[0]!, 'again')).text).toBe('again');
      // 10 minutes later the window has moved on.
      await ctx.advance(600_000 + 1_000);
      expect((await w.send(rooms[5]!, 'late')).text).toBe('late');
    });

    it('send: a reply carries the quote of the target', async () => {
      const w = await writer();
      const room = ctx.rooms()[2]!;
      const [targetId] = await ctx.seed(room, ['quote me please']);
      const sent = await w.send(room, 'answer', { replyToId: targetId! });
      expect(sent.replyTo).toMatchObject({ id: targetId, excerpt: 'quote me please' });
      expect(typeof sent.replyTo?.nick).toBe('string');
    });

    it('send: a reply to an unknown message is not_found (server)', async (t) => {
      if (!ctx.serverRules) return t.skip();
      const w = await writer();
      await ctx.advance(2_100);
      expect(await errorOf(w.svc.send({ clientId: cid('rx'), room: ctx.rooms()[2]!, text: 'answer', replyToId: 'no-such-message-id' }))).toMatchObject({ code: 'not_found' });
    });

    it('send: the same clientId twice gives the same message once', async (t) => {
      if (!ctx.serverRules) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[2]!;
      const clientId = cid('idem');
      const a = await w.send(room, 'only once', { clientId });
      await ctx.advance(2_100);
      const b = await unwrap(w.svc.send({ clientId, room, text: 'only once' }));
      expect(b.id).toBe(a.id);
      const hist = await unwrap(w.svc.history(room));
      expect(hist.filter((m) => m.id === a.id)).toHaveLength(1);
    });

    it('react: on shows in the history as mine with count 1; off takes it away', async () => {
      const w = await writer();
      const room = ctx.rooms()[5]!;
      const [id] = await ctx.seed(room, ['react to me']);
      await unwrap(w.svc.react(room, id!, reaction, true));
      let m = (await unwrap(w.svc.history(room))).find((x) => x.id === id);
      expect(m?.reactions?.[reaction]).toMatchObject({ count: 1, mine: true });
      await unwrap(w.svc.react(room, id!, reaction, false));
      m = (await unwrap(w.svc.history(room))).find((x) => x.id === id);
      expect(m?.reactions?.[reaction]?.count ?? 0).toBe(0);
    });

    it('react: a repeat of the same reaction does not count twice', async () => {
      const w = await writer();
      const room = ctx.rooms()[5]!;
      const [id] = await ctx.seed(room, ['react twice']);
      await unwrap(w.svc.react(room, id!, reaction, true));
      await unwrap(w.svc.react(room, id!, reaction, true));
      const m = (await unwrap(w.svc.history(room))).find((x) => x.id === id);
      expect(m?.reactions?.[reaction]?.count).toBe(1);
    });

    it('react: an unknown message is not_found (server)', async (t) => {
      if (!ctx.serverRules) return t.skip();
      const w = await writer();
      expect(await errorOf(w.svc.react(ctx.rooms()[5]!, 'no-such-message-id', reaction, true))).toMatchObject({ code: 'not_found' });
    });

    it('react: the 31st reaction within a minute answers rate_limited with retryAfterMs', async () => {
      const w = await writer();
      const room = ctx.rooms()[6]!;
      const ids = await ctx.seed(room, Array.from({ length: 31 }, (_, i) => `bulk ${i}`));
      for (const id of ids.slice(0, 30)) await unwrap(w.svc.react(room, id, reaction, true));
      const err = await errorOf(w.svc.react(room, ids[30]!, reaction, true));
      expect(err.code).toBe('rate_limited');
      expect(err.retryAfterMs).toBeGreaterThan(0);
      // A minute on, the limit is free again.
      await ctx.advance(61_000);
      await unwrap(w.svc.react(room, ids[30]!, reaction, true));
    });

    it('remove: own message → deleted in the history (no text); a repeat is ok', async () => {
      const w = await writer();
      const room = ctx.rooms()[2]!;
      const sent = await w.send(room, 'to be removed');
      await unwrap(w.svc.remove(room, sent.id));
      const m = (await unwrap(w.svc.history(room))).find((x) => x.id === sent.id);
      expect(m?.deleted).toBe(true);
      expect(m?.text).toBeUndefined();
      await unwrap(w.svc.remove(room, sent.id));
    });

    it('remove: somebody else’s message is forbidden, an unknown id is not_found (server)', async (t) => {
      if (!ctx.serverRules) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[2]!;
      const [id] = await ctx.seed(room, ['not yours']);
      expect(await errorOf(w.svc.remove(room, id!))).toMatchObject({ code: 'forbidden' });
      expect(await errorOf(w.svc.remove(room, 'no-such-message-id'))).toMatchObject({ code: 'not_found' });
      const m = (await unwrap(w.svc.history(room))).find((x) => x.id === id);
      expect(m?.text).toBe('not yours');
    });

    it('held: a held send answers held and the author sees it; release moves it (once) to ok with a later createdAt', async (t) => {
      if (!ctx.held) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[2]!;
      await ctx.held.holdNext(w.svc, room);
      const sent = await w.send(room, 'held then released');
      expect(sent.moderation).toBe('held');
      let mine = (await unwrap(w.svc.history(room))).filter((m) => m.id === sent.id);
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ moderation: 'held', text: 'held then released' });
      await ctx.advance(3_000);
      await ctx.held.verdict(room, sent.id, 'release');
      mine = (await unwrap(w.svc.history(room))).filter((m) => m.id === sent.id);
      expect(mine).toHaveLength(1);
      expect(mine[0]!.moderation).toBe('ok');
      expect(mine[0]!.createdAt).toBeGreaterThanOrEqual(sent.createdAt);
    });

    it('held: a hide verdict takes the message out of the author history', async (t) => {
      if (!ctx.held) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[2]!;
      await ctx.held.holdNext(w.svc, room);
      const sent = await w.send(room, 'held then hidden');
      expect(sent.moderation).toBe('held');
      await ctx.held.verdict(room, sent.id, 'hide');
      const row = (await unwrap(w.svc.history(room))).find((m) => m.id === sent.id);
      // Sim: the row is gone. Server: a hidden row of the author stays in the history (SPEC-15 own-hidden rule); the site
      // drops it from the feed on the `hidden` patch (AC-18). Either way it is never `ok`/`held` again.
      if (row) expect(row.moderation).toBe('hidden');
    });

    it('held: the author can delete a held message', async (t) => {
      if (!ctx.held) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[2]!;
      await ctx.held.holdNext(w.svc, room);
      const sent = await w.send(room, 'held then deleted');
      await unwrap(w.svc.remove(room, sent.id));
      const m = (await unwrap(w.svc.history(room))).find((x) => x.id === sent.id);
      expect(m === undefined || m.deleted === true).toBe(true);
    });

    it('report: ok, a repeat on the same message is ok, an unknown message is not_found (server)', async (t) => {
      if (!ctx.canReport) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[0]!;
      const [id] = await ctx.seed(room, ['report me']);
      await unwrap(w.svc.report(room, id!));
      await unwrap(w.svc.report(room, id!));
      if (ctx.serverRules) expect(await errorOf(w.svc.report(room, 'no-such-message-id'))).toMatchObject({ code: 'not_found' });
    });

    it('report: the 11th different message within 10 minutes answers rate_limited; later it is free again', async (t) => {
      if (!ctx.canReport) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[1]!;
      const ids = await ctx.seed(room, Array.from({ length: 11 }, (_, i) => `report bulk ${i}`));
      for (const id of ids.slice(0, 10)) await unwrap(w.svc.report(room, id));
      const err = await errorOf(w.svc.report(room, ids[10]!));
      expect(err.code).toBe('rate_limited');
      expect(err.retryAfterMs).toBeGreaterThan(0);
      // A repeat of an already reported message does not count against the limit.
      await unwrap(w.svc.report(room, ids[0]!));
      await ctx.advance(600_000 + 1_000);
      await unwrap(w.svc.report(room, ids[10]!));
    });

    it('translate: without a pass the answer is forbidden', async (t) => {
      if (!ctx.translate) return t.skip();
      const w = await writer();
      const room = ctx.rooms()[0]!;
      const [id] = await ctx.seed(room, ['Hello everyone']);
      expect(await errorOf(w.svc.translate(id!, 'uk'))).toMatchObject({ code: 'forbidden' });
    });

    it('translate: with a pass the text comes by messageId; a repeat is ok; an unknown id is not_found (server)', async (t) => {
      if (!ctx.translate) return t.skip();
      const w = await writer();
      await ctx.translate.givePass(w.svc);
      const room = ctx.rooms()[0]!;
      const [id] = await ctx.seed(room, ['Hello everyone']);
      const first = await unwrap(w.svc.translate(id!, 'uk'));
      expect(first.length).toBeGreaterThan(0);
      expect(await unwrap(w.svc.translate(id!, 'uk'))).toBe(first);
      if (ctx.serverRules) expect(await errorOf(w.svc.translate('no-such-message-id', 'uk'))).toMatchObject({ code: 'not_found' });
    });

    it('translate: only an exhausted AI ceiling gives rate_limited/translate-limit (no per-pass limit)', async (t) => {
      if (!ctx.translate?.exhaustCeiling) return t.skip();
      const w = await writer();
      await ctx.translate.givePass(w.svc);
      const room = ctx.rooms()[0]!;
      const ids = await ctx.seed(room, Array.from({ length: 12 }, (_, i) => `Good evening ${i}`));
      // Many translations with a pass and a free ceiling: none is limited per pass.
      for (const id of ids) await unwrap(w.svc.translate(id, 'uk'));
      await ctx.translate.exhaustCeiling(true);
      try {
        const [fresh] = await ctx.seed(room, ['Brand new text']);
        expect(await errorOf(w.svc.translate(fresh!, 'uk'))).toMatchObject({ code: 'rate_limited', reason: 'translate-limit' });
      } finally {
        await ctx.translate.exhaustCeiling(false);
      }
    });
  });
}
