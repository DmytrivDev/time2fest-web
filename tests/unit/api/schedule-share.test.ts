// «Поділитися графіком» коротким посиланням (рішення власника 2026-12-18): адаптер `http` (адреси, методи, тіла, id
// невірної форми — без запиту, `gone`), дії `lib/api/hooks/scheduleShare` (розклад відповіді на ok / gone / notFound /
// error) і `sim`: видалення акаунта забирає його посилання, експорт їх містить.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProfileService } from '@/lib/api/contracts/profile';
import { createScheduleShare, disableScheduleShare, fetchSharedSchedule } from '@/lib/api/hooks/scheduleShare';
import { createHttpProfile, type ProfileFetch } from '@/lib/api/http/profile';
import { setServicesForTest } from '@/lib/api/services';
import { createSimAuth } from '@/lib/api/sim/auth';
import { createSimProfile } from '@/lib/api/sim/profile';
import { loadShares, SIM_SHARES_KEY } from '@/lib/api/sim/scheduleShare';
import { fail, ok } from '@/lib/api/result';
import { useAccountStore } from '@/stores/account';
import { useAuthStore } from '@/stores/auth';
import { useGuestStore } from '@/stores/guest';

type Call = { url: string; method: string; body?: string };

function httpWith(answer: (c: Call) => { status: number; json: unknown }) {
  const calls: Call[] = [];
  const fetch: ProfileFetch = async (url, init) => {
    const c: Call = { url, method: init.method, ...(init.body !== undefined ? { body: init.body } : {}) };
    calls.push(c);
    const a = answer(c);
    return { ok: a.status < 400, status: a.status, json: async () => a.json };
  };
  return { svc: createHttpProfile({ fetch }), calls };
}

describe('http adapter', () => {
  it('POST / DELETE / GET on the share paths', async () => {
    const { svc, calls } = httpWith((c) => {
      if (c.method === 'POST') return { status: 200, json: { ok: true, value: { id: 'abcdefghjk', showNick: false } } };
      if (c.method === 'DELETE') return { status: 200, json: { ok: true, value: { ok: true } } };
      return { status: 200, json: { ok: true, value: { nick: null, flagCode: null, schedule: ['e1'] } } };
    });
    expect(await svc.shareSchedule!(false)).toEqual({ ok: true, value: { id: 'abcdefghjk', showNick: false } });
    expect(await svc.unshareSchedule!()).toEqual({ ok: true, value: undefined });
    expect(await svc.sharedSchedule!('abcdefghjk')).toEqual({ ok: true, value: { nick: null, flagCode: null, schedule: ['e1'] } });
    expect(calls).toEqual([
      { url: '/api/schedule/share', method: 'POST', body: '{"showNick":false}' },
      { url: '/api/schedule/share', method: 'DELETE' },
      { url: '/api/schedule/share/abcdefghjk', method: 'GET' },
    ]);
  });

  it('a malformed id → not_found without a request; gone keeps its reason; a bad body → unavailable', async () => {
    const { svc, calls } = httpWith((c) =>
      c.url.endsWith('gzgzgzgzgz')
        ? { status: 404, json: { ok: false, error: { code: 'not_found', reason: 'gone' } } }
        : { status: 200, json: { ok: true, value: { nick: null, flagCode: null, schedule: [], email: 'x@y.z' } } },
    );
    expect(await svc.sharedSchedule!('../me/profile')).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(calls).toHaveLength(0);
    expect(await svc.sharedSchedule!('gzgzgzgzgz')).toEqual({ ok: false, error: { code: 'not_found', reason: 'gone' } });
    expect((await svc.sharedSchedule!('abcdefghjk')).ok).toBe(false);
  });
});

describe('hooks/scheduleShare', () => {
  let restore: () => void = () => undefined;
  afterEach(() => restore());

  const withProfile = (svc: Partial<ProfileService>) => {
    restore = setServicesForTest({ profile: svc as ProfileService });
  };

  it('fetchSharedSchedule maps the answer', async () => {
    const answers = [
      ok({ nick: 'Ann', flagCode: 'UA', schedule: ['e1'] }),
      fail('not_found', { reason: 'gone' }),
      fail('not_found'),
      fail('rate_limited', { retryAfterMs: 5 }),
    ];
    withProfile({ sharedSchedule: async () => answers.shift() as never });
    expect(await fetchSharedSchedule('abcdefghjk')).toEqual({ nick: 'Ann', flagCode: 'UA', schedule: ['e1'] });
    expect(await fetchSharedSchedule('abcdefghjk')).toEqual({ gone: true });
    expect(await fetchSharedSchedule('abcdefghjk')).toEqual({ notFound: true });
    expect(await fetchSharedSchedule('abcdefghjk')).toEqual({ error: { code: 'rate_limited', retryAfterMs: 5 } });
  });

  it('create / disable pass the service result through; a service without them → unavailable', async () => {
    withProfile({ shareSchedule: async (showNick) => ok({ id: 'abcdefghjk', showNick }), unshareSchedule: async () => ok(undefined) });
    expect(await createScheduleShare(true)).toEqual({ ok: true, value: { id: 'abcdefghjk', showNick: true } });
    expect(await disableScheduleShare()).toEqual({ ok: true, value: undefined });
    restore();
    withProfile({});
    expect(await createScheduleShare(true)).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(await disableScheduleShare()).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(await fetchSharedSchedule('abcdefghjk')).toEqual({ error: { code: 'unavailable' } });
  });
});

describe('sim: export and account deletion', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: null, accounts: [], code: null, sends: [], passes: {}, unclaimed: {}, attached: {}, devicePass: null });
    useGuestStore.getState().resetGuest();
    useAccountStore.getState().reset();
    localStorage.removeItem(SIM_SHARES_KEY);
  });

  it('the export lists the account links; deleting the account removes them', async () => {
    const auth = createSimAuth();
    const email = 'share-sim@example.com';
    await auth.requestCode(email, 'signup');
    await auth.verifyCode(email, useAuthStore.getState().code!.code);
    useAuthStore.getState().grantDevicePass('payer@example.com', Date.now());
    const svc = createSimProfile();
    const s = await svc.shareSchedule!(true);
    expect(s.ok).toBe(true);
    const exp = await svc.exportData();
    const profile = (exp.ok ? (exp.value.data as Record<string, Record<string, unknown>>).profile : {}) as Record<string, unknown>;
    expect(profile.scheduleShares).toEqual([
      { id: s.ok ? s.value.id : '', showNick: true, createdAt: expect.any(String), disabledAt: null, opens: 0 },
    ]);
    expect(await svc.deleteAccount()).toEqual({ ok: true, value: undefined });
    expect(loadShares()).toEqual([]);
    if (s.ok) expect(await svc.sharedSchedule!(s.value.id)).toEqual({ ok: false, error: { code: 'not_found' } });
  });
});
