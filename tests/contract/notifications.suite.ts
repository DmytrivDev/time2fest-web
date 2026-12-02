import { describe, expect, it } from 'vitest';
import type { Notif, NotificationsService, NotifKind, NotifParams } from '@/lib/api/contracts/notifications';

/** What a notification created "from the outside" looks like (the server's job: sim: the store; http: door `notif-create`). */
export interface SuiteNotifInput {
  kind: NotifKind;
  /** Full key with the season (`streak:2027:3`). */
  key: string;
  params: NotifParams;
  href?: string;
}

/** One person on one device: its own session (http: cookie jar; sim: the shared fresh store). */
export interface NotifSubject {
  svc: NotificationsService;
  /** Creates a notification for this subject by the production path (settings gate included for non-service kinds). */
  create(input: SuiteNotifInput): Promise<void>;
}

/** What a notifications suite run needs from the world around the adapter. */
export interface NotificationsSuiteCtx {
  /** A subject that has made no request yet (no session): reads must not create one. */
  makeSubject(): NotifSubject;
  /** Sim has one store, so two subjects share it: the isolation case is skipped there. */
  multiSubject: boolean;
}

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string; reason?: string } };

async function unwrap<T>(p: Promise<Res<T>>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`${r.error.code}/${r.error.reason ?? ''}`);
  return r.value;
}

const streak = (n: number): SuiteNotifInput => ({ kind: 'streak', key: `streak:2027:${n}`, params: { count: n }, href: '/passport/' });
const live = (n: number): SuiteNotifInput => ({ kind: 'live', key: `live:2027:e${n}`, params: { eventId: `e${n}`, flagCode: 'JP', midnight: n }, href: '/live/' });
const pay: SuiteNotifInput = { kind: 'pay', key: 'pay:2027:o1:paid', params: { change: 'paid', orderId: 'o1' }, href: '/account/' };
const ids = (items: readonly Notif[]) => items.map((x) => x.id);
/** Items created in a row must differ in `createdAt` so "newest first" is decidable. */
const tick = () => new Promise((r) => setTimeout(r, 3));

/** One behaviour suite for the `notifications` domain (SPEC-19 AC-3), run on sim and http. */
export function describeDomain(name: string, ctx: NotificationsSuiteCtx): void {
  describe(name, () => {
    it('anonymous: empty list and default settings', async () => {
      const { svc } = ctx.makeSubject();
      expect(await unwrap(svc.list())).toEqual([]);
      const s = await unwrap(svc.getSettings());
      expect(s.enabled).toBe(true);
      expect(Object.values(s.kinds).every((v) => v === true)).toBe(true);
      expect(Object.keys(s.kinds).sort()).toEqual(['goal', 'live', 'reply', 'stamp', 'streak']);
    });

    it('a created item appears: unread, with its key as id, params and href', async () => {
      const s = ctx.makeSubject();
      await s.create(streak(3));
      const [item] = await unwrap(s.svc.list());
      expect(item).toMatchObject({ id: 'streak:2027:3', kind: 'streak', params: { count: 3 }, href: '/passport/', read: false });
      expect(Number.isInteger(item!.createdAt)).toBe(true);
    });

    it('newest first', async () => {
      const s = ctx.makeSubject();
      for (const n of [1, 2, 3]) {
        await s.create(streak(n));
        await tick();
      }
      expect(ids(await unwrap(s.svc.list()))).toEqual(['streak:2027:3', 'streak:2027:2', 'streak:2027:1']);
    });

    it('the same key twice gives one item', async () => {
      const s = ctx.makeSubject();
      await s.create(streak(1));
      await s.create(streak(1));
      expect(await unwrap(s.svc.list())).toHaveLength(1);
    });

    it('at most 60 items, and a key cut off beyond 60 does not come back', async () => {
      const s = ctx.makeSubject();
      for (let n = 1; n <= 61; n++) {
        await s.create(streak(n));
        await tick();
      }
      const list = await unwrap(s.svc.list());
      expect(list).toHaveLength(60);
      expect(ids(list)).not.toContain('streak:2027:1');
      await s.create(streak(1));
      const again = await unwrap(s.svc.list());
      expect(again).toHaveLength(60);
      expect(ids(again)).not.toContain('streak:2027:1');
    }, 60_000);

    it('markRead by ids touches only those; unknown ids are skipped silently', async () => {
      const s = ctx.makeSubject();
      await s.create(streak(1));
      await tick();
      await s.create(streak(2));
      await unwrap(s.svc.markRead({ ids: ['streak:2027:1', 'streak:2027:nope'] }));
      const byId = Object.fromEntries((await unwrap(s.svc.list())).map((x) => [x.id, x.read]));
      expect(byId).toEqual({ 'streak:2027:1': true, 'streak:2027:2': false });
    });

    it('markRead all', async () => {
      const s = ctx.makeSubject();
      await s.create(streak(1));
      await s.create(streak(2));
      await unwrap(s.svc.markRead('all'));
      expect((await unwrap(s.svc.list())).every((x) => x.read)).toBe(true);
    });

    it('markRead: more than 60 ids is a validation error', async () => {
      const s = ctx.makeSubject();
      await s.create(streak(1));
      const r = await s.svc.markRead({ ids: Array.from({ length: 61 }, (_, i) => `k${i}`) });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('validation');
    });

    it('settings patch merges: a later patch keeps earlier fields; getSettings returns what was saved', async () => {
      const s = ctx.makeSubject();
      const a = await unwrap(s.svc.updateSettings({ kinds: { reply: false } }));
      expect(a.kinds.reply).toBe(false);
      expect(a.enabled).toBe(true);
      const b = await unwrap(s.svc.updateSettings({ enabled: false }));
      expect(b.enabled).toBe(false);
      expect(b.kinds.reply).toBe(false);
      expect(b.kinds.stamp).toBe(true);
      expect(await unwrap(s.svc.getSettings())).toEqual(b);
    });

    it('settings: the service kinds are not switchable (validation)', async () => {
      const s = ctx.makeSubject();
      for (const patch of [{ kinds: { pay: false } }, { kinds: { account: false } }, { kinds: { nonsense: true } }, { extra: 1 }]) {
        const r = await s.svc.updateSettings(patch as never);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error.code).toBe('validation');
      }
    });

    it('a switched-off kind is not created; a service kind is, even with everything off', async () => {
      const s = ctx.makeSubject();
      await unwrap(s.svc.updateSettings({ kinds: { live: false } }));
      await s.create(live(1));
      expect(await unwrap(s.svc.list())).toEqual([]);
      await unwrap(s.svc.updateSettings({ enabled: false }));
      await s.create(streak(1));
      await s.create(pay);
      expect(ids(await unwrap(s.svc.list()))).toEqual(['pay:2027:o1:paid']);
    });

    it('turning a kind back on later does not bring back what was skipped', async () => {
      const s = ctx.makeSubject();
      await unwrap(s.svc.updateSettings({ kinds: { live: false } }));
      await s.create(live(1));
      await unwrap(s.svc.updateSettings({ kinds: { live: true } }));
      expect(await unwrap(s.svc.list())).toEqual([]);
    });

    it('subjects are isolated: items, read state and settings', async (t) => {
      if (!ctx.multiSubject) return t.skip();
      const a = ctx.makeSubject();
      const b = ctx.makeSubject();
      await a.create(streak(1));
      await b.create(streak(2));
      expect(ids(await unwrap(a.svc.list()))).toEqual(['streak:2027:1']);
      await unwrap(b.svc.markRead({ ids: ['streak:2027:1'] }));
      expect((await unwrap(a.svc.list()))[0]!.read).toBe(false);
      await unwrap(b.svc.updateSettings({ enabled: false }));
      expect((await unwrap(a.svc.getSettings())).enabled).toBe(true);
    });
  });
}
