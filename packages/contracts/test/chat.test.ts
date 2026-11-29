import { describe, expect, it } from 'vitest';
import { CHAT_DEFAULTS, CHAT_REACTION_IDS, CHAT_SEND_REASONS, CHAT_SYSTEM_KINDS_ALLOWED, CHAT_SYSTEM_KINDS_REFUSED } from '../src/chat';
import { isChatEvent, isChatHistory, isChatMessage } from '../src/chatGuard';
import {
  announcementBody,
  chatEventSchema,
  chatFlushDoor,
  chatHistoryQuery,
  chatHistoryResponse,
  chatMessageSchema,
  chatReactBody,
  chatSeedDoor,
  chatSendBody,
  chatSlowDoor,
  chatSystemKindSchema,
  chatSystemSchema,
  chatTrafficDoor,
} from '../src/schemas';

const author = { id: 'a1', nick: 'Olena', flagCode: 'UA', badges: ['pass'] as ('pass' | 'vip')[] };
const msg = { id: 'm1', room: 'world', kind: 'regular', createdAt: 1000, author, text: 'hi', moderation: 'ok', lang: 'uk' };
const msgFull = {
  ...msg,
  author: { ...author, isMine: true },
  replyTo: { id: 'm0', nick: 'Max', excerpt: 'yo' },
  reactions: { clap: { count: 2, mine: true }, fire: { count: 1 } },
  deleted: false,
};
const systems = [
  { kind: 'country-midnight', countries: [{ iso: 'UA', gender: null }], eventIds: ['e'] },
  { kind: 'greetings-counter', count: 7, flagCodes: ['UA'], eventId: 'e' },
  { kind: 'slow-mode', seconds: 5 },
  { kind: 'rating-leader', eventId: 'e', city: 'Kyiv', flagCode: 'UA', score: 5 },
  { kind: 'announcement', text: 'hello' },
  { kind: 'time-pending', eventId: 'e' },
];
const events = [
  { type: 'messages', messages: [msg, msgFull] },
  { type: 'update', id: 'm1', patch: { reactions: { clap: { count: 3 } }, moderation: 'hidden' } },
  { type: 'deleted', id: 'm1' },
  { type: 'slow-mode', seconds: 0 },
];

// SPEC-15 AC-42 / AC-12 / AC-51
describe('chat wire schemas', () => {
  it('pins vocabularies and defaults', () => {
    expect(CHAT_DEFAULTS).toEqual({
      sendIntervalMs: 2000,
      roomsPer10Min: 5,
      roomWindowMs: 600_000,
      reactionsPerMin: 30,
      slowModeSeconds: 0,
      historyLimit: 200,
      historyPerMin: 120,
    });
    expect(CHAT_SEND_REASONS).toHaveLength(8);
    expect(CHAT_REACTION_IDS).toHaveLength(25);
  });

  it('send body is strict, clientId 1..64', () => {
    const ok = { clientId: 'c', room: 'world', text: 'hi' };
    expect(chatSendBody.safeParse(ok).success).toBe(true);
    expect(chatSendBody.safeParse({ ...ok, replyToId: 'm0' }).success).toBe(true);
    expect(chatSendBody.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(chatSendBody.safeParse({ ...ok, clientId: 'x'.repeat(64) }).success).toBe(true);
    expect(chatSendBody.safeParse({ ...ok, clientId: 'x'.repeat(65) }).success).toBe(false);
    expect(chatSendBody.safeParse({ ...ok, clientId: '' }).success).toBe(false);
  });

  it('react body is strict with a known reaction', () => {
    const ok = { room: 'world', messageId: 'm1', reaction: 'clap', on: true };
    expect(chatReactBody.safeParse(ok).success).toBe(true);
    expect(chatReactBody.safeParse({ ...ok, reaction: 'poop' }).success).toBe(false);
    expect(chatReactBody.safeParse({ ...ok, x: 1 }).success).toBe(false);
  });

  it('history query limit 1..200', () => {
    expect(chatHistoryQuery.safeParse({ limit: '50' }).success).toBe(true);
    expect(chatHistoryQuery.safeParse({}).success).toBe(true);
    expect(chatHistoryQuery.safeParse({ limit: '0' }).success).toBe(false);
    expect(chatHistoryQuery.safeParse({ limit: '201' }).success).toBe(false);
    expect(chatHistoryQuery.safeParse({ limit: '1' }).success).toBe(true);
    expect(chatHistoryQuery.safeParse({ limit: '200' }).success).toBe(true);
  });

  it('message accepts lang and author.deleted, rejects unknown keys and toast', () => {
    expect(chatMessageSchema.safeParse({ ...msg, author: { ...author, deleted: true } }).success).toBe(true);
    expect(chatMessageSchema.safeParse(msgFull).success).toBe(true);
    expect(chatMessageSchema.safeParse({ ...msg, deleteAt: 5 }).success).toBe(false);
    expect(chatMessageSchema.safeParse({ ...msg, toast: { amount: 2 } }).success).toBe(false);
    expect(chatMessageSchema.safeParse({ ...msg, moderation: 'maybe' }).success).toBe(false);
  });

  it('history response and channel events', () => {
    expect(chatHistoryResponse.safeParse({ messages: [msg], viewerAuthorId: 'a1', channel: 'chat:world' }).success).toBe(true);
    expect(chatHistoryResponse.safeParse({ messages: [msg] }).success).toBe(false);
    for (const e of events) expect(chatEventSchema.safeParse(e).success).toBe(true);
    expect(chatEventSchema.safeParse({ type: 'snapshot', messages: [] }).success).toBe(false);
    expect(chatEventSchema.safeParse({ type: 'deleted', id: 'm1', extra: 1 }).success).toBe(false);
  });

  it('system kinds: allowed accepted, refused not in the list or schema', () => {
    expect([...CHAT_SYSTEM_KINDS_ALLOWED]).toEqual(systems.map((s) => s.kind));
    for (const s of systems) expect(chatSystemSchema.safeParse(s).success).toBe(true);
    for (const kind of CHAT_SYSTEM_KINDS_REFUSED) {
      expect((CHAT_SYSTEM_KINDS_ALLOWED as readonly string[]).includes(kind)).toBe(false);
      expect(chatSystemKindSchema.safeParse(kind).success).toBe(false);
      expect(chatSystemSchema.safeParse({ kind, pollId: 'p', zoneId: 'z', offsetMinutes: 0, countryIsos: [], toasters: [] }).success).toBe(false);
    }
  });

  it('door and admin bodies are strict', () => {
    expect(chatSlowDoor.safeParse({ room: 'world', seconds: 15 }).success).toBe(true);
    expect(chatSlowDoor.safeParse({ room: 'world', seconds: -1 }).success).toBe(false);
    expect(chatFlushDoor.safeParse({}).success).toBe(true);
    expect(chatFlushDoor.safeParse({ a: 1 }).success).toBe(false);
    expect(chatTrafficDoor.safeParse({ room: 'world', reactions: 500, messageId: 'm1' }).success).toBe(true);
    expect(chatSeedDoor.safeParse({ room: 'world', messages: [{ text: 't', nick: 'n', flagCode: 'UA' }] }).success).toBe(true);
    expect(chatSeedDoor.safeParse({ room: 'world', messages: [] }).success).toBe(false);
    expect(announcementBody.safeParse({ text: 'x'.repeat(500) }).success).toBe(true);
    expect(announcementBody.safeParse({ text: 'x'.repeat(501) }).success).toBe(false);
    expect(announcementBody.safeParse({ text: '' }).success).toBe(false);
  });
});

describe('chat guards equal schemas', () => {
  const messages: unknown[] = [
    msg,
    msgFull,
    { ...msg, author: { ...author, deleted: true } },
    ...systems.map((system, i) => ({ id: `s${i}`, room: 'world', kind: 'system', createdAt: 1, system, moderation: 'ok' })),
    { ...msg, deleteAt: 5 },
    { ...msg, toast: { amount: 2 } },
    { ...msg, moderation: 'maybe' },
    { ...msg, id: '' },
    { ...msg, lang: 'x' },
    { ...msg, reactions: { poop: { count: 1 } } },
    { ...msg, system: { kind: 'toast-midnight', zoneId: 'z', offsetMinutes: 0, countryIsos: [], toasters: [] } },
    { ...msg, author: { ...author, deleted: false } },
    'nope',
    null,
  ];
  it('messages agree', () => {
    for (const m of messages) expect(isChatMessage(m)).toBe(chatMessageSchema.safeParse(m).success);
    expect(isChatMessage(msg)).toBe(true);
    expect(isChatMessage({ ...msg, deleteAt: 5 })).toBe(false);
  });

  it('history agrees', () => {
    const cases: unknown[] = [
      { messages: [msg], viewerAuthorId: 'a1', channel: 'c' },
      { messages: [], channel: 'c' },
      { messages: [msg] },
      { messages: [{ ...msg, id: '' }], channel: 'c' },
      { messages: [], channel: 'c', extra: 1 },
    ];
    for (const c of cases) expect(isChatHistory(c)).toBe(chatHistoryResponse.safeParse(c).success);
    expect(isChatHistory(cases[0])).toBe(true);
  });

  it('events agree', () => {
    const cases: unknown[] = [
      ...events,
      { type: 'snapshot', messages: [] },
      { type: 'deleted', id: '' },
      { type: 'update', id: 'm1', patch: { moderation: 'x' } },
      { type: 'update', id: 'm1', patch: { foo: 1 } },
      { type: 'slow-mode', seconds: -1 },
      { type: 'messages', messages: [{ ...msg, id: '' }] },
      [],
    ];
    for (const c of cases) expect(isChatEvent(c)).toBe(chatEventSchema.safeParse(c).success);
    for (const e of events) expect(isChatEvent(e)).toBe(true);
  });
});
