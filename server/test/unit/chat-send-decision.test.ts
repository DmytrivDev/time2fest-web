/** SPEC-15 AC-3, AC-23: send decision order and codes; target checks. */
import { describe, expect, it } from 'vitest';
import { decideSend, type SendDecisionInput } from '../../src/domain/chat/sendDecision';
import { targetOk } from '../../src/domain/chat/targets';

const ok: SendDecisionInput = {
  chatOpen: true,
  banned: false,
  roomAllowed: true,
  text: 'Привіт',
  nick: 'Ola',
  slowSeconds: 0,
  now: 100_000,
};

describe('decideSend', () => {
  it('allows a clean send', () => expect(decideSend(ok)).toBeNull());

  it('each reason alone gives its code', () => {
    expect(decideSend({ ...ok, chatOpen: false })).toEqual({ code: 'unavailable', reason: 'chat-closed' });
    expect(decideSend({ ...ok, banned: true })).toEqual({ code: 'forbidden', reason: 'banned' });
    expect(decideSend({ ...ok, roomAllowed: false })).toEqual({ code: 'forbidden', reason: 'room-forbidden' });
    expect(decideSend({ ...ok, text: '' })).toEqual({ code: 'validation', reason: 'empty' });
    expect(decideSend({ ...ok, text: 'a'.repeat(201) })).toEqual({ code: 'validation', reason: 'too-long' });
    expect(decideSend({ ...ok, text: 'go to http://x.com' })).toEqual({ code: 'validation', reason: 'link-forbidden' });
    expect(decideSend({ ...ok, nick: '' })).toEqual({ code: 'validation', reason: 'nick-required' });
    expect(decideSend({ ...ok, nick: null })).toEqual({ code: 'validation', reason: 'nick-required' });
    expect(decideSend({ ...ok, slowSeconds: 15, lastSentInRoomAt: 95_000 })).toEqual({
      code: 'rate_limited',
      reason: 'slow-mode',
      retryAfterMs: 10_000,
    });
  });

  it('the project account may post a link, the other rules stay (owner 2026-12-31)', () => {
    expect(decideSend({ ...ok, linksAllowed: true, text: 'go to https://time2fest.com' })).toBeNull();
    expect(decideSend({ ...ok, linksAllowed: true, text: 'a'.repeat(201) })?.reason).toBe('too-long');
    expect(decideSend({ ...ok, linksAllowed: false, text: 'go to https://time2fest.com' })?.reason).toBe('link-forbidden');
  });

  it('banned subject without nick sending a link gets banned', () => {
    expect(decideSend({ ...ok, banned: true, nick: '', text: 'http://x.com' })?.reason).toBe('banned');
  });

  it('order: closed > banned > room > text > nick > slow', () => {
    const all = { ...ok, chatOpen: false, banned: true, roomAllowed: false, text: '', nick: '', slowSeconds: 9, lastSentInRoomAt: 99_999 };
    expect(decideSend(all)?.reason).toBe('chat-closed');
    expect(decideSend({ ...all, chatOpen: true })?.reason).toBe('banned');
    expect(decideSend({ ...all, chatOpen: true, banned: false })?.reason).toBe('room-forbidden');
    expect(decideSend({ ...all, chatOpen: true, banned: false, roomAllowed: true })?.reason).toBe('empty');
    expect(decideSend({ ...all, chatOpen: true, banned: false, roomAllowed: true, text: 'x' })?.reason).toBe('nick-required');
    expect(decideSend({ ...all, chatOpen: true, banned: false, roomAllowed: true, text: 'x', nick: 'Ola' })?.reason).toBe('slow-mode');
  });

  it('slow mode passes after the interval or when off', () => {
    expect(decideSend({ ...ok, slowSeconds: 15, lastSentInRoomAt: 85_000 })).toBeNull();
    expect(decideSend({ ...ok, slowSeconds: 0, lastSentInRoomAt: 99_999 })).toBeNull();
    // A send dated in the future (the test clock went back) does not block (2026-12-29).
    expect(decideSend({ ...ok, slowSeconds: 15, lastSentInRoomAt: 200_000_000 })).toBeNull();
  });
});

describe('targetOk', () => {
  const base = { room: 'world', kind: 'regular', moderation: 'ok' };
  it('accepts a visible regular message of the same room', () => expect(targetOk(base, 'world')).toBe(true));
  it('refuses system, hidden, deleted, unknown, other room', () => {
    expect(targetOk({ ...base, kind: 'system' }, 'world')).toBe(false);
    expect(targetOk({ ...base, moderation: 'hidden' }, 'world')).toBe(false);
    expect(targetOk({ ...base, deleted: true }, 'world')).toBe(false);
    expect(targetOk(null, 'world')).toBe(false);
    expect(targetOk(base, 'country:UA')).toBe(false);
  });
});
