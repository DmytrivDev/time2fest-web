/** SPEC-19 W5 (AC-9, AC-10, AC-12, AC-17, AC-55): the pure notification rules. */
import { DEFAULT_NOTIF_SETTINGS, NOTIF_KINDS, NOTIF_TOGGLE_KINDS } from '@time2fest/contracts';
import type { Notif, NotifSettings } from '@time2fest/contracts';
import { describe, expect, it } from 'vitest';
import { kindOfKey, notifKeys } from '../../src/domain/notifications/keys';
import { mergeItems, mergeSettings, newest } from '../../src/domain/notifications/merge';
import { REPLY_TEXT_MAX, trimReplyText } from '../../src/domain/notifications/params';
import { isDefaultSettings, isServiceKind, shouldCreate } from '../../src/domain/notifications/settings';

const S = '2027';
const settings = (over: Partial<NotifSettings> = {}, kinds: Partial<NotifSettings['kinds']> = {}): NotifSettings => ({
  enabled: true,
  ...over,
  kinds: { ...DEFAULT_NOTIF_SETTINGS.kinds, ...kinds },
});
const item = (id: string, createdAt: number, read = false): Notif => ({ id, kind: 'streak', params: { count: 2 }, createdAt, read, href: '/' });

describe('keys carry the season (AC-9, [А3])', () => {
  it.each([
    ['live', notifKeys.live(S, 'ev1'), 'live:2027:ev1'],
    ['stamp', notifKeys.stamp(S, 'ev1'), 'stamp:2027:ev1'],
    ['reply', notifKeys.reply(S, 'm1'), 'reply:2027:m1'],
    ['goal countries', notifKeys.goal(S, 'countries', 5), 'goal:2027:countries:5'],
    ['goal zones', notifKeys.goal(S, 'zones', 3), 'goal:2027:zones:3'],
    ['streak', notifKeys.streak(S, 4), 'streak:2027:4'],
    ['pay', notifKeys.pay(S, 'o1', 'refund-started'), 'pay:2027:o1:refund-started'],
    ['account', notifKeys.account(S), 'account:2027:setup'],
  ])('%s', (_n, key, expected) => {
    expect(key).toBe(expected);
    expect(NOTIF_KINDS as readonly string[]).toContain(kindOfKey(key));
  });

  it('another season is another key', () => {
    expect(notifKeys.stamp('2027', 'ev1')).not.toBe(notifKeys.stamp('2028', 'ev1'));
  });
  it('malformed key has no kind', () => {
    expect(kindOfKey('nokind')).toBeNull();
  });
});

describe('shouldCreate (AC-10, AC-17)', () => {
  it('service kinds ignore every setting', () => {
    for (const s of [settings(), settings({ enabled: false }), settings({ enabled: false }, { live: false })]) {
      expect(shouldCreate(s, 'pay')).toBe(true);
      expect(shouldCreate(s, 'account')).toBe(true);
    }
    expect(isServiceKind('pay')).toBe(true);
    expect(isServiceKind('live')).toBe(false);
  });
  it.each(NOTIF_TOGGLE_KINDS)('%s needs enabled and its own toggle', (kind) => {
    expect(shouldCreate(settings(), kind)).toBe(true);
    expect(shouldCreate(settings({ enabled: false }), kind)).toBe(false);
    expect(shouldCreate(settings({}, { [kind]: false }), kind)).toBe(false);
    const other = NOTIF_TOGGLE_KINDS.find((k) => k !== kind)!;
    expect(shouldCreate(settings({}, { [other]: false }), kind)).toBe(true);
  });
  it('defaults are recognised', () => {
    expect(isDefaultSettings(DEFAULT_NOTIF_SETTINGS)).toBe(true);
    expect(isDefaultSettings(settings({}, { reply: false }))).toBe(false);
    expect(isDefaultSettings(settings({ enabled: false }))).toBe(false);
  });
});

describe('streams on air (SPEC-21b)', () => {
  it('one key per event and class', () => {
    expect(notifKeys.stream(S, 'ev1', 'tv')).toBe('stream:2027:ev1:tv');
  });
  it('needs `live` and its own switch; the reminder itself does not', () => {
    expect(shouldCreate(settings(), 'live', 'main')).toBe(true);
    expect(shouldCreate(settings(), 'live', 'webcam')).toBe(false);
    expect(shouldCreate(settings({}, { live: false }), 'live', 'main')).toBe(false);
    expect(shouldCreate(settings({}, { streamMain: false }), 'live', 'main')).toBe(false);
    expect(shouldCreate(settings({}, { streamMain: false }), 'live')).toBe(true);
    expect(isDefaultSettings(settings({}, { streamWebcam: true }))).toBe(false);
  });
});

describe('merge (AC-12, [А14])', () => {
  it('union by key, read in either, newest first', () => {
    const merged = mergeItems([item('a', 10, false), item('b', 30, true)], [item('a', 10, true), item('c', 20)]);
    expect(merged.map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect(merged.find((x) => x.id === 'a')?.read).toBe(true);
    expect(merged.find((x) => x.id === 'c')?.read).toBe(false);
  });
  it('is idempotent', () => {
    const a = [item('a', 10), item('b', 5, true)];
    const g = [item('b', 5), item('c', 1)];
    const once = mergeItems(a, g);
    expect(mergeItems(once, g)).toEqual(once);
  });
  it('newest keeps 60 by default', () => {
    const many = Array.from({ length: 70 }, (_, i) => item(`k${i}`, i));
    const top = newest(mergeItems(many, []));
    expect(top).toHaveLength(60);
    expect(top[0]?.id).toBe('k69');
  });
  it('settings: the account unless default, else the guest', () => {
    const custom = settings({}, { reply: false });
    const guest = settings({ enabled: false });
    expect(mergeSettings(DEFAULT_NOTIF_SETTINGS, guest)).toBe(guest);
    expect(mergeSettings(custom, guest)).toBe(custom);
    expect(mergeSettings(DEFAULT_NOTIF_SETTINGS, DEFAULT_NOTIF_SETTINGS)).toEqual(DEFAULT_NOTIF_SETTINGS);
  });
});

describe('trimReplyText (AC-55)', () => {
  it('keeps short text, flattens whitespace', () => {
    expect(trimReplyText('  hi\n there ')).toBe('hi there');
  });
  it('cuts to 90 characters, never inside a surrogate pair', () => {
    const out = trimReplyText('😀'.repeat(100));
    expect(Array.from(out)).toHaveLength(REPLY_TEXT_MAX);
    expect(out).toBe('😀'.repeat(90));
    expect(trimReplyText('x'.repeat(90))).toHaveLength(90);
  });
});
