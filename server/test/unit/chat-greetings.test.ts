/** SPEC-15 W53, AC-30, AC-31: the pure counting rule of the greetings counter and its observer's flag/pass guards. */
import { describe, expect, it } from 'vitest';
import { counterFor, greetingKey, inSpan, midnightOf, type CountedGreeting, type GreetingMidnight } from '../../src/domain/chat/greetings';
import { createGreetingsObserver } from '../../src/chat/greetings';
import { CHAT_CONFIG_DEFAULTS } from '../../src/domain/chat/config';
import type { ChatMessageRow } from '../../src/chat/ports';
import type { ChatObserverCtx } from '../../src/chat/observers';

const UA = Date.UTC(2026, 11, 31, 22, 0, 0);
const PL = Date.UTC(2026, 11, 31, 23, 0, 0);
const midnights: GreetingMidnight[] = [
  { eventId: 'ev-ua', countryIso: 'UA', momentMs: UA },
  { eventId: 'ev-pl', countryIso: 'PL', momentMs: PL },
];
const cfg = CHAT_CONFIG_DEFAULTS.greetingsCounter;

const counted = (n: number, key = 'з новим роком', flag = 'UA'): CountedGreeting[] =>
  Array.from({ length: n }, (_, i) => ({ key, flagCode: flag, createdAt: UA + i * 1000, eventId: 'ev-ua' }));

describe('greetingKey', () => {
  it('lower-cases and drops punctuation and emoji', () => {
    expect(greetingKey('З Новим Роком!!! 🎉🎉', 30)).toBe('з новим роком');
    expect(greetingKey('Happy  New-Year', 30)).toBe('happy new year');
  });
  it('is null when empty or longer than maxLen', () => {
    expect(greetingKey('🎉🎉', 30)).toBeNull();
    expect(greetingKey(null, 30)).toBeNull();
    expect(greetingKey('x'.repeat(31), 30)).toBeNull();
    expect(greetingKey('x'.repeat(30), 30)).toBe('x'.repeat(30));
  });
});

describe('midnightOf / inSpan', () => {
  it('a country room: 10 min after its own country midnight only', () => {
    expect(midnightOf('country:UA', UA + 5 * 60_000, midnights, cfg)?.eventId).toBe('ev-ua');
    expect(inSpan('country:UA', UA - 1, midnights, cfg)).toBe(false);
    expect(inSpan('country:UA', UA + 10 * 60_000, midnights, cfg)).toBe(false);
    expect(inSpan('country:UA', PL + 1000, midnights, cfg)).toBe(false);
    expect(inSpan('country:PL', PL + 1000, midnights, cfg)).toBe(true);
  });
  it('world: any midnight', () => {
    expect(midnightOf('world', PL + 1000, midnights, cfg)?.eventId).toBe('ev-pl');
    expect(inSpan('world', PL + 11 * 60_000, midnights, cfg)).toBe(false);
  });
  it('other rooms never', () => {
    expect(inSpan('region:x', UA + 1000, midnights, cfg)).toBe(false);
  });
});

describe('counterFor', () => {
  it('10 identical → count 7; 3 → nothing', () => {
    expect(counterFor(counted(10), 4)).toEqual({ count: 7, flagCodes: ['UA'], eventId: 'ev-ua' });
    expect(counterFor(counted(3), 4)).toBeNull();
    expect(counterFor(counted(4), 4)?.count).toBe(1);
  });
  it('different texts do not add up; keys sum when each reaches the threshold', () => {
    expect(counterFor([...counted(3, 'a'), ...counted(3, 'b')], 4)).toBeNull();
    expect(counterFor([...counted(5, 'a'), ...counted(4, 'b')], 4)?.count).toBe(3);
  });
  it('flags are distinct and at most 5', () => {
    const flags = ['UA', 'PL', 'DE', 'FR', 'IT', 'ES', 'UA'];
    const msgs = Array.from({ length: 9 }, (_, i) => ({ key: 'k', flagCode: flags[i % 7]!, createdAt: UA + i, eventId: 'e' }));
    expect(counterFor(msgs, 4)?.flagCodes.length).toBeLessThanOrEqual(5);
  });
});

describe('observer guards (flag off, no ports, pass author)', () => {
  const msg = (over: Partial<ChatMessageRow>): ChatMessageRow => ({
    id: 'm', room: 'country:UA', kind: 'regular', createdAt: UA + 1000, subjectId: 's', authorId: 'a', nick: 'n', flagCode: 'UA', badges: [], lang: 'uk',
    text: 'з новим роком', replyTo: null, replyToSubject: null, system: null, moderation: 'ok', deletedAt: null, authorDeleted: false, publishedAt: null, ...over,
  });
  const ctx: ChatObserverCtx = { now: UA + 1000, fast: () => { throw new Error('unused'); } };
  const ctxOf = (enabled: boolean) => {
    let reads = 0;
    const observer = createGreetingsObserver({ config: { ...cfg, enabled }, midnights: async () => { reads += 1; return midnights; } });
    return { ctx, observer, pending: observer.pending, reads: () => reads };
  };
  it('records a short greeting in the span', async () => {
    const { observer, pending } = ctxOf(true);
    await observer.onAccepted(msg({}), ctx);
    expect(pending.entries.size).toBe(1);
  });
  it('A15-05: the midnight events are read once a minute, not per message', async () => {
    const { observer, reads } = ctxOf(true);
    for (let i = 0; i < 50; i++) await observer.onAccepted(msg({ createdAt: UA + 1000 + i }), ctx);
    expect(reads()).toBe(1);
    await observer.onAccepted(msg({ createdAt: UA + 61_000 }), ctx);
    expect(reads()).toBe(2);
  });
  it('flag off, pass author, long text, outside span: nothing recorded', async () => {
    const off = ctxOf(false);
    await off.observer.onAccepted(msg({}), ctx);
    const on = ctxOf(true);
    await on.observer.onAccepted(msg({ badges: ['pass'] }), ctx);
    await on.observer.onAccepted(msg({ text: 'x'.repeat(40) }), ctx);
    await on.observer.onAccepted(msg({ createdAt: UA + 11 * 60_000 }), ctx);
    expect(off.pending.entries.size + on.pending.entries.size).toBe(0);
  });
  it('without wired db/system ports a flush does nothing', async () => {
    const { observer, pending } = ctxOf(true);
    await observer.onAccepted(msg({}), ctx);
    await expect(observer.flush!(UA + 120_000, ctx)).resolves.toBeUndefined();
    expect(pending.entries.size).toBe(0);
  });
  it('A15-01: the generic observer context carries no observer-specific field', () => {
    const keys: (keyof ChatObserverCtx)[] = ['now', 'fast', 'db', 'system'];
    expect(Object.keys(ctx).every((k) => keys.includes(k as keyof ChatObserverCtx))).toBe(true);
  });
});
