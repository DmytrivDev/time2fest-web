/**
 * SPEC-15 W32 (AC-39, [А17]) — the subject-data row `chat` through `runSubjectDataInScope`:
 * - export lists the subject's messages and reactions (and the author id they carry);
 * - erase (and anonymise, same rule) in one transaction: history shows the subject's message with `author.deleted`
 *   and no real id / nick / flag / badges, the subject's reactions are gone and the counts drop, quotes of its
 *   message lose the nick, the touched message gets an `update` with the lower count; nobody else is touched;
 * - the registry row is present, sorted, with its declarative retention «30 днів після свята».
 * SPEC-16 W40 (AC-52, AC-53, EC-16): export also lists the subject's reports (no other reporter) and its held messages;
 * erase unlinks the reports (`erased:<uuid>`, queue count unchanged), decides undecided held messages as hidden and drops
 * their queue items (S16-07), removes the new-author cache key (S16-06), anonymises held messages like the others and deletes
 * the cached translations of the subject's messages; the declarative `chat-reports` row states the retention.
 * Seams (chat-support): catalog, switches, verdict fake, recorded channel, frozen server clock.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSubjectDataInScope } from '../../src/auth/subjectData';
import { CHAT_RETENTION, type ChatSubjectErase, type ChatSubjectExport } from '../../src/chat/subjectData';
import { chatOf } from '../../src/endpoints/deps';
import { subjectDataRegistry } from '../../src/registries/subjectData';
import { intervalKey, roomsKey } from '../../src/chat/limits';
import { idemKey } from '../../src/platform/idempotency';
import { buildChatHarness, chatGuest, cleanSubjects, send, type ChatHarness, type Person } from './chat-support';

const started = new Date();
const made: string[] = [];
const ids: string[] = [];
let c: ChatHarness;
const ROOM = 'country:UA';
const chatRow = subjectDataRegistry.filter((r) => r.capability === 'chat');

const react = async (p: Person, messageId: string, reaction: string) => {
  const res = await c.h.call('/api/chat/react', { body: { room: ROOM, messageId, reaction, on: true }, jar: p.jar, ip: p.ip });
  expect(res.status).toBe(200);
};

async function message(p: Person, text: string, replyToId?: string): Promise<string> {
  await c.advance(3_000);
  const r = await send(c, p, { room: ROOM, text, ...(replyToId ? { replyToId } : {}) });
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  await chatOf(c.h.deps).publisher.settled();
  ids.push(r.value!.id);
  return r.value!.id;
}

async function history(p: Person): Promise<Record<string, unknown>[]> {
  const res = await c.h.call(`/api/chat/rooms/${encodeURIComponent(ROOM)}/history?limit=200`, { jar: p.jar, ip: p.ip });
  expect(res.status).toBe(200);
  return ((await res.json()) as { value: { messages: Record<string, unknown>[] } }).value.messages;
}

const countOf = (m: Record<string, unknown> | undefined, reaction: string) => (m?.reactions as Record<string, { count: number }> | undefined)?.[reaction]?.count ?? 0;

beforeAll(async () => {
  c = await buildChatHarness();
}, 60_000);

afterAll(async () => {
  await cleanSubjects(c, made, started);
  await c.pool.query('DELETE FROM chat_reactions WHERE message_id = ANY($1::text[])', [ids]);
  await c.pool.query('DELETE FROM chat_messages WHERE id = ANY($1::text[])', [ids]);
  await c.pool.end();
  await c.close();
});

describe('subject-data row chat (AC-39)', () => {
  it('is registered, sorted, with its retention', () => {
    const names = subjectDataRegistry.map((r) => r.capability);
    expect(names).toContain('chat');
    expect(names).toEqual([...names].sort());
    expect(chatRow[0]).toMatchObject({ capability: 'chat', retention: CHAT_RETENTION });
    expect(CHAT_RETENTION).toBe('30 днів після свята');
  });

  it('export lists messages and reactions; erase turns the author into «видалений» and drops its reactions', async () => {
    const gone = await chatGuest(c, 'gone', made);
    const other = await chatGuest(c, 'other', made);
    const fan = await chatGuest(c, 'fan', made);

    const mine = await message(gone, 'hello from the subject');
    const theirs = await message(other, 'hello from someone else');
    const reply = await message(other, 'answer', mine);
    await react(gone, theirs, 'heart');
    await react(fan, theirs, 'heart');
    await react(fan, mine, 'clap');

    // Export: both lists.
    const exp = await runSubjectDataInScope(c.h.deps, 'export', gone.subject, subjectDataRegistry);
    expect(exp.ok, JSON.stringify(exp)).toBe(true);
    const data = (exp as { results: Record<string, unknown> }).results.chat as ChatSubjectExport;
    expect(data.messages.map((m) => m.id)).toEqual([mine]);
    expect(data.messages[0]).toMatchObject({ room: ROOM, text: 'hello from the subject', deleted: false });
    expect(data.reactions).toEqual([expect.objectContaining({ messageId: theirs, reaction: 'heart' })]);
    expect(data.authorIds).toHaveLength(1);

    const before = await history(fan);
    expect(countOf(before.find((m) => m.id === theirs), 'heart')).toBe(2);
    expect((before.find((m) => m.id === reply)?.replyTo as { nick: string }).nick).toBe(gone.nick);

    // Erase (the chat row; the other rows have their own suites).
    const chat = chatOf(c.h.deps);
    chat.updates.clear();
    const published = c.published.length;
    // S15-06: the subject's limit keys and chat-send idempotency results are in the fast store before the erase.
    const redis = c.h.deps.redis;
    expect(await redis.get(intervalKey(gone.subject))).not.toBeNull();
    expect(await redis.get(roomsKey(gone.subject))).not.toBeNull();
    const idemPrefix = idemKey(gone.subject, 'chat-send', '');
    const erased = await runSubjectDataInScope(c.h.deps, 'erase', gone.subject, chatRow);
    expect(erased.ok, JSON.stringify(erased)).toBe(true);
    expect((erased as { results: Record<string, unknown> }).results.chat as ChatSubjectErase).toEqual({ messages: 1, reactions: 1, reports: 0, translations: 0 });
    expect(await redis.get(intervalKey(gone.subject))).toBeNull();
    expect(await redis.get(roomsKey(gone.subject))).toBeNull();
    expect(await redis.deleteByPrefix(idemPrefix)).toBe(0);

    const after = await history(fan);
    const m = after.find((x) => x.id === mine)!;
    expect(m.text).toBe('hello from the subject');
    expect(m.author).toMatchObject({ deleted: true, badges: [], isMine: false });
    const author = m.author as Record<string, unknown>;
    expect([author.id, author.nick, author.flagCode]).not.toContain(gone.nick);
    expect(author.id).not.toBe(data.authorIds[0]);
    expect(countOf(m, 'clap')).toBe(1); // reactions OF others on its message stay
    expect(countOf(after.find((x) => x.id === theirs), 'heart')).toBe(1);
    expect((after.find((x) => x.id === reply)?.replyTo as { nick: string }).nick).toBe('');
    const otherMsg = after.find((x) => x.id === theirs)!.author as Record<string, unknown>;
    expect(otherMsg).toMatchObject({ nick: other.nick });
    expect(otherMsg.deleted).toBeUndefined();

    // Nothing of the subject is left in the tables.
    const left = await c.pool.query(
      `SELECT (SELECT count(*)::int FROM chat_messages WHERE subject_id = $1 OR reply_to_subject = $1) AS m,
              (SELECT count(*)::int FROM chat_reactions WHERE subject_id = $1) AS r,
              (SELECT count(*)::int FROM chat_messages WHERE id = $2 AND author_id IS NULL AND nick IS NULL AND flag_code IS NULL AND author_deleted) AS anon`,
      [gone.subject, mine],
    );
    expect(left.rows[0]).toEqual({ m: 0, r: 0, anon: 1 });

    // The touched message is marked dirty: the next tick publishes the lower count.
    expect(chat.updates.pending()).toBe(1);
    await chat.flushNow();
    const updates = c.published
      .slice(published)
      .map((e) => e.envelope.data as { type?: string; id?: string; patch?: { reactions?: Record<string, { count: number }> } })
      .filter((d) => d.type === 'update' && d.id === theirs);
    expect(updates.at(-1)?.patch?.reactions).toEqual({ heart: { count: 1 } });

    // Export after erase: nothing held; a second erase is a no-op.
    const again = await runSubjectDataInScope(c.h.deps, 'export', gone.subject, chatRow);
    expect((again as { results: Record<string, unknown> }).results.chat).toEqual({ messages: [], reactions: [], reports: [], authorIds: [] });
    const twice = await runSubjectDataInScope(c.h.deps, 'anonymise', gone.subject, chatRow);
    expect((twice as { results: Record<string, unknown> }).results.chat).toEqual({ messages: 0, reactions: 0, reports: 0, translations: 0 });
  }, 60_000);
});

describe('subject-data row chat: reports, held, translation cache (SPEC-16 AC-52, AC-53)', () => {
  const report = async (p: Person, messageId: string) => {
    const res = await c.h.call('/api/chat/reports', { body: { room: ROOM, messageId }, jar: p.jar, ip: p.ip });
    expect(res.status, await res.clone().text()).toBe(200);
  };

  it('declares the retention of reports in the registry', () => {
    expect(subjectDataRegistry.find((r) => r.capability === 'chat-reports')).toMatchObject({ declarative: true, retention: CHAT_RETENTION });
  });

  it('export lists own reports and held messages; erase ≤ 1 min unlinks reports, keeps queue counts, drops the cache', async () => {
    const subj = await chatGuest(c, 'reporter', made);
    const other = await chatGuest(c, 'target', made);
    const fan = await chatGuest(c, 'second', made);

    const target = await message(other, 'a message people report');
    const shown = await message(subj, 'subject message with a translation');
    const held = await message(subj, 'subject message waiting for review');
    // The second own message is held (as the hold pipeline leaves it; the pipeline has its own suite).
    await c.pool.query(`UPDATE chat_messages SET moderation = 'held', held_at = $2, decided_at = NULL WHERE id = $1`, [held, c.h.deps.clock.now()]);
    await report(subj, target);
    await report(fan, target);
    await c.pool.query(
      `INSERT INTO chat_translations (message_id, to_lang, text, created_at) VALUES ($1, 'en', 'translated', $3), ($1, 'fr', 'traduit', $3), ($2, 'en', 'other stays', $3)`,
      [shown, target, c.h.deps.clock.now()],
    );
    // S16-07: the held message waits in the owner queue; S16-06: the new-author cache key names the subject.
    await c.pool.query(`INSERT INTO chat_queue (message_id, room, kind, state, reporters, first_at, last_at) VALUES ($1, $2, 'held', 'open', 0, $3, $3)`, [held, ROOM, c.h.deps.clock.now()]);
    await c.h.deps.memory.set(`chat:trusted:${subj.subject}`, '3', 60_000);
    const queueBefore = await c.pool.query(`SELECT reporters, state FROM chat_queue WHERE message_id = $1`, [target]);
    expect(queueBefore.rows[0]).toMatchObject({ reporters: 2 });

    // Export (AC-52): own reports only (room, messageId, createdAt), held message with its state.
    const exp = await runSubjectDataInScope(c.h.deps, 'export', subj.subject, chatRow);
    expect(exp.ok, JSON.stringify(exp)).toBe(true);
    const data = (exp as { results: Record<string, unknown> }).results.chat as ChatSubjectExport;
    expect(data.reports).toEqual([{ room: ROOM, messageId: target, createdAt: expect.any(Number) }]);
    expect(JSON.stringify(data)).not.toContain(fan.subject);
    expect(data.messages.map((m) => [m.id, m.moderation])).toEqual([
      [shown, 'ok'],
      [held, 'held'],
    ]);

    // Erase (AC-53, EC-16) within the minute.
    const t0 = performance.now();
    const erased = await runSubjectDataInScope(c.h.deps, 'erase', subj.subject, chatRow);
    expect(performance.now() - t0).toBeLessThan(60_000);
    expect(erased.ok, JSON.stringify(erased)).toBe(true);
    expect((erased as { results: Record<string, unknown> }).results.chat).toEqual({ messages: 2, reactions: 0, reports: 1, translations: 2 });

    const rows = await c.pool.query(
      `SELECT (SELECT count(*)::int FROM chat_reports WHERE reporter = $1) AS mine,
              (SELECT count(*)::int FROM chat_reports WHERE message_id = $2) AS total,
              (SELECT count(*)::int FROM chat_reports WHERE message_id = $2 AND reporter LIKE 'erased:%') AS erased,
              (SELECT count(*)::int FROM chat_reports WHERE message_id = $2 AND reporter = $3) AS fan,
              (SELECT reporters FROM chat_queue WHERE message_id = $2) AS queued,
              (SELECT count(*)::int FROM chat_translations WHERE message_id = ANY($4::text[])) AS cache,
              (SELECT count(*)::int FROM chat_translations WHERE message_id = $2) AS cacheOther,
              (SELECT count(*)::int FROM chat_messages WHERE id = $5 AND moderation = 'hidden' AND decided_at IS NOT NULL AND author_deleted AND subject_id IS NULL AND author_id IS NULL AND nick IS NULL) AS heldAnon,
              (SELECT count(*)::int FROM chat_queue WHERE message_id = $5) AS heldQueued`,
      [subj.subject, target, fan.subject, [shown, held], held],
    );
    // S16-07: the held message was decided as hidden (never releasable after the erase) and left the queue.
    expect(rows.rows[0]).toEqual({ mine: 0, total: 2, erased: 1, fan: 1, queued: 2, cache: 0, cacheother: 1, heldanon: 1, heldqueued: 0 });
    expect(await c.h.deps.memory.get(`chat:trusted:${subj.subject}`)).toBeNull();
    // The hold gate refuses it: no verdict, fallback or owner action can publish it.
    expect(await chatOf(c.h.deps).holds.claimDecision(await chatOf(c.h.deps).db(), held, 'ok', c.h.deps.clock.now())).toBeNull();
    // No row anywhere in the moderation tables still names the subject.
    const anyLink = await c.pool.query(
      `SELECT (SELECT count(*)::int FROM chat_reports WHERE reporter = $1) + (SELECT count(*)::int FROM chat_messages WHERE subject_id = $1 OR reply_to_subject = $1) AS n`,
      [subj.subject],
    );
    expect(anyLink.rows[0]).toEqual({ n: 0 });

    const again = await runSubjectDataInScope(c.h.deps, 'export', subj.subject, chatRow);
    expect((again as { results: Record<string, unknown> }).results.chat).toEqual({ messages: [], reactions: [], reports: [], authorIds: [] });

    await c.pool.query('DELETE FROM chat_translations WHERE message_id = ANY($1::text[])', [[shown, held, target]]);
    await c.pool.query('DELETE FROM chat_reports WHERE message_id = $1', [target]);
    await c.pool.query('DELETE FROM chat_queue WHERE message_id = ANY($1::text[])', [[shown, held, target]]);
  }, 60_000);
});
