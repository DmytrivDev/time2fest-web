/** SPEC-19 W47 (AC-62, FR-PRIV-02): the unsubscribe token round-trips, refuses any tamper, and shows nothing personal. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodeUnsubscribe, encodeUnsubscribe, unsubscribeKeyOf } from '../../src/domain/notifications/unsubscribe';

const key = unsubscribeKeyOf('secret-one');

describe('unsubscribe token', () => {
  it('round-trips the subject', () => {
    const subject = randomUUID();
    expect(decodeUnsubscribe(encodeUnsubscribe(subject, key), key)).toBe(subject);
  });

  it('has no @ and no part of the subject id; two tokens of one subject differ', () => {
    const subject = randomUUID();
    const t = encodeUnsubscribe(subject, key);
    expect(t).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(t).not.toContain('@');
    for (const part of subject.split('-')) expect(t).not.toContain(part);
    expect(encodeUnsubscribe(subject, key)).not.toBe(t);
  });

  it('a tampered token, another key, garbage and empty decode to null', () => {
    const t = encodeUnsubscribe(randomUUID(), key);
    for (let i = 0; i < t.length; i += 7) {
      const bad = t.slice(0, i) + (t[i] === 'A' ? 'B' : 'A') + t.slice(i + 1);
      expect(decodeUnsubscribe(bad, key)).toBeNull();
    }
    expect(decodeUnsubscribe(t.slice(0, -2), key)).toBeNull();
    expect(decodeUnsubscribe(t, unsubscribeKeyOf('secret-two'))).toBeNull();
    for (const g of ['', 'x', 'not a token', 'a@b.c', 'A'.repeat(600)]) expect(decodeUnsubscribe(g, key)).toBeNull();
  });
});
