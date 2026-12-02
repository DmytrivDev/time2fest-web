import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTIF_SETTINGS,
  NOTIF_KINDS,
  NOTIF_TOGGLE_KINDS,
  applyNotifEvent,
  applyNotifSettingsPatch,
  type Notif,
} from '../src/notifications';
import { isNotif, isNotifEvent, isNotifList, isNotifReadBody, isNotifSettings, isNotifSettingsPatch } from '../src/notificationsGuard';
import { notifEventSchema, notifListSchema, notifReadBody, notifSchema, notifSettingsPatchBody, notifSettingsSchema } from '../src/schemas';

// SPEC-19 AC-1 / AC-7 / AC-11
const base = { createdAt: 1000, read: false, href: '/passport/' };
const items: Record<string, unknown> = {
  live: { ...base, id: 'live:2026-27:e1', kind: 'live', params: { eventId: 'e1', flagCode: 'UA', midnight: 5000 }, flag: 'UA' },
  stamp: { ...base, id: 'stamp:2026-27:e1', kind: 'stamp', params: { eventId: 'e1', flagCode: 'UA' } },
  reply: { ...base, id: 'reply:2026-27:m1', kind: 'reply', params: { messageId: 'm1', nick: 'Ann', text: 'hi' } },
  goal: { ...base, id: 'goal:2026-27:countries:3', kind: 'goal', params: { count: 3, what: 'countries' } },
  streak: { ...base, id: 'streak:2026-27:3', kind: 'streak', params: { count: 3 } },
  pay: { ...base, id: 'pay:2026-27:o1:paid', kind: 'pay', params: { change: 'paid', orderId: 'o1' } },
  pay2: { ...base, id: 'pay:2026-27:o1:refund-started', kind: 'pay', params: { change: 'refund-started', reason: 'mismatch', orderId: 'o1' } },
  account: { ...base, id: 'account:2026-27:setup', kind: 'account', params: { action: 'setup' } },
};

describe('kinds', () => {
  it('seven kinds, five toggles, defaults cover toggles only', () => {
    expect(NOTIF_KINDS).toHaveLength(7);
    expect(NOTIF_TOGGLE_KINDS).toEqual(['live', 'stamp', 'reply', 'goal', 'streak']);
    expect(Object.keys(DEFAULT_NOTIF_SETTINGS.kinds)).toEqual([...NOTIF_TOGGLE_KINDS]);
  });
});

describe('notif wire: schema and guard agree', () => {
  it('accepts params of every kind', () => {
    for (const it of Object.values(items)) {
      expect(notifSchema.safeParse(it).success).toBe(true);
      expect(isNotif(it)).toBe(true);
    }
    expect(notifListSchema.safeParse(Object.values(items)).success && isNotifList(Object.values(items))).toBe(true);
  });
  it('rejects wrong params, unknown kind, extra keys, old sim params', () => {
    const bad: unknown[] = [
      { ...(items.live as object), params: { city: 'Kyiv', country: 'UA', time: '10:00' } },
      { ...(items.stamp as object), params: { eventId: 'e1' } },
      { ...(items.goal as object), params: { count: 3, what: 'continents' } },
      { ...(items.pay as object), params: { change: 'weird', orderId: 'o1' } },
      { ...(items.pay as object), params: { change: 'paid', orderId: 'o1', reason: 'nope' } },
      { ...(items.account as object), params: { action: 'sign-in' } },
      { ...(items.live as object), kind: 'toast' },
      { ...(items.streak as object), extra: 1 },
      { ...(items.reply as object), params: { messageId: 'm', nick: 'a', text: 'x'.repeat(91) } },
    ];
    for (const b of bad) {
      expect(notifSchema.safeParse(b).success).toBe(false);
      expect(isNotif(b)).toBe(false);
    }
  });
  it('list is capped at 60', () => {
    const many = Array.from({ length: 61 }, (_, i) => ({ ...(items.stamp as object), id: `stamp:s:${i}` }));
    expect(notifListSchema.safeParse(many).success || isNotifList(many)).toBe(false);
    expect(notifListSchema.safeParse(many.slice(0, 60)).success && isNotifList(many.slice(0, 60))).toBe(true);
  });
});

describe('settings and patch', () => {
  it('settings carry the five toggles only', () => {
    expect(notifSettingsSchema.safeParse(DEFAULT_NOTIF_SETTINGS).success && isNotifSettings(DEFAULT_NOTIF_SETTINGS)).toBe(true);
    const withPay = { enabled: true, kinds: { ...DEFAULT_NOTIF_SETTINGS.kinds, pay: true } };
    expect(notifSettingsSchema.safeParse(withPay).success || isNotifSettings(withPay)).toBe(false);
  });
  it('patch accepts partial toggles, rejects pay/account/unknown kinds and extra keys', () => {
    for (const ok of [{}, { enabled: false }, { kinds: { live: false } }, { enabled: true, kinds: { goal: true, streak: false } }])
      expect(notifSettingsPatchBody.safeParse(ok).success && isNotifSettingsPatch(ok)).toBe(true);
    for (const bad of [{ kinds: { pay: false } }, { kinds: { account: true } }, { kinds: { toast: true } }, { kinds: { live: 'yes' } }, { x: 1 }])
      expect(notifSettingsPatchBody.safeParse(bad).success || isNotifSettingsPatch(bad)).toBe(false);
  });
  it('patch reducer merges', () => {
    const s = applyNotifSettingsPatch(DEFAULT_NOTIF_SETTINGS, { kinds: { live: false } });
    expect(s.kinds.live).toBe(false);
    expect(s.kinds.stamp).toBe(true);
    expect(s.enabled).toBe(true);
  });
});

describe('read body', () => {
  it('ids 1..60 or all', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `k${i}`);
    for (const ok of [{ ids: ids(1) }, { ids: ids(60) }, { all: true }]) expect(notifReadBody.safeParse(ok).success && isNotifReadBody(ok)).toBe(true);
    for (const bad of [{ ids: ids(61) }, { ids: [] }, { all: false }, { ids: ['a'], all: true }, {}, { ids: [''] }])
      expect(notifReadBody.safeParse(bad).success || isNotifReadBody(bad)).toBe(false);
  });
});

describe('events and reducer', () => {
  const n = items.stamp as Notif;
  it('schema and guard agree', () => {
    const evs = [
      { type: 'added', item: n },
      { type: 'read', target: 'all' },
      { type: 'read', target: { ids: ['a'] } },
      { type: 'snapshot', items: [n] },
      { type: 'settings', settings: DEFAULT_NOTIF_SETTINGS },
    ];
    for (const e of evs) expect(notifEventSchema.safeParse(e).success && isNotifEvent(e)).toBe(true);
    for (const e of [{ type: 'added' }, { type: 'read', target: 'some' }, { type: 'other' }]) expect(notifEventSchema.safeParse(e).success || isNotifEvent(e)).toBe(false);
  });
  it('applyNotifEvent: add once, read, snapshot', () => {
    const a = applyNotifEvent([], { type: 'added', item: n });
    expect(applyNotifEvent(a, { type: 'added', item: n })).toHaveLength(1);
    expect(applyNotifEvent(a, { type: 'read', target: 'all' })[0]!.read).toBe(true);
    expect(applyNotifEvent(a, { type: 'read', target: { ids: [n.id] } })[0]!.read).toBe(true);
    expect(applyNotifEvent(a, { type: 'snapshot', items: [] })).toEqual([]);
  });
});
