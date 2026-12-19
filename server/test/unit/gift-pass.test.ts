/**
 * SPEC-26 (unit): gift texts ([Г3]), states ([Г6], [Г8]), the token (NFR-1), the rate rows ([Г9]) and the claim service
 * over in-memory ports — one-time link, same-account retry, `pass-owned` keeps the link (AC-7), a grant refused after the
 * claim releases it (AC-8), a race of parallel claims has one winner (AC-6), revoked / expired / unpaid (AC-9…AC-11).
 */
import { describe, expect, it } from 'vitest';
import { cleanGiftText, giftTextsOf } from '../../src/domain/gifts/text';
import { giftPublicStatus, giftStatus } from '../../src/domain/gifts/state';
import { createGiftsService, newGiftToken, type GiftsDeps } from '../../src/gifts/service';
import type { GiftRow, GiftsStore } from '../../src/gifts/store';
import { rateLimitRegistry } from '../../src/registries/rateLimits';
import type { GrantResult } from '../../src/rights/passes';

describe('gift texts', () => {
  it.each([
    ['  Оля  ', 'Оля'],
    ['Ann\u202eRTL', 'AnnRTL'],
    ['a\n\tb   c', 'a b c'],
    ['\u200b\u200b', ''],
    ['x'.repeat(60), 'x'.repeat(40)],
    ['🎉'.repeat(41), '🎉'.repeat(40)],
  ])('%j → %j', (raw, out) => expect(cleanGiftText(raw, 40)).toBe(out));
  it('signature is required, the name optional', () => {
    expect(giftTextsOf({ signature: '  ' })).toEqual({ signature: null, recipientName: null });
    expect(giftTextsOf({})).toEqual({ signature: null, recipientName: null });
    expect(giftTextsOf({ recipientName: 'Ann' })).toEqual({ signature: null, recipientName: 'Ann' });
    expect(giftTextsOf({ signature: 'Mom', recipientName: ' ' })).toEqual({ signature: 'Mom', recipientName: null });
    expect(giftTextsOf({ signature: 'Mom', recipientName: 'Ann' })).toEqual({ signature: 'Mom', recipientName: 'Ann' });
  });
});

describe('gift states', () => {
  const g = (paidAt: number | null, activatedAt: number | null, revokedAt: number | null) => ({ paidAt, activatedAt, revokedAt });
  it('derived from the facts', () => {
    expect(giftStatus(g(null, null, null))).toBe('pending');
    expect(giftStatus(g(1, null, null))).toBe('ready');
    expect(giftStatus(g(1, 2, null))).toBe('activated');
    expect(giftStatus(g(1, 2, 3))).toBe('activated');
    expect(giftStatus(g(1, null, 3))).toBe('revoked');
  });
  it('public view: unpaid is not found, ready after the season is expired', () => {
    expect(giftPublicStatus(g(null, null, null), 0, 10)).toBeNull();
    expect(giftPublicStatus(g(1, null, null), 5, 10)).toBe('ready');
    expect(giftPublicStatus(g(1, null, null), 10, 10)).toBe('expired');
    expect(giftPublicStatus(g(1, 2, null), 99, 10)).toBe('activated');
  });
  it('token: 43 chars of base64url, unique', () => {
    const a = newGiftToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Set(Array.from({ length: 200 }, newGiftToken)).size).toBe(200);
  });
});

describe('gift rate rows', () => {
  it.each([
    ['gift-claim', 10, 60_000, ['subject'], 'fail-closed'],
    ['gift-claim-ip-day', 30, 86_400_000, [], 'fail-closed'],
    ['gift-lookup', 20, 60_000, ['ipDay'], 'memory'],
    ['gift-lookup-day', 200, 86_400_000, [], 'memory'],
  ])('%s', (key, limit, windowMs, keys, onStoreDown) => {
    expect(rateLimitRegistry.find((r) => r.key === key)).toMatchObject({ limit, windowMs, keys, onStoreDown });
  });
});

// ---- the claim service over in-memory ports -------------------------------------------------------------------------

const TOKEN = 'T'.repeat(43);
const ACC_A = '00000000-0000-4000-8000-00000000000a';
const ACC_B = '00000000-0000-4000-8000-00000000000b';

function world(opts: { paid?: boolean; seasonEnd?: number; owners?: Set<string>; grantRefuse?: Set<string>; ownGrantRaceOnce?: Set<string> } = {}) {
  const gift: GiftRow = {
    id: '00000000-0000-4000-8000-000000000001',
    orderId: '00000000-0000-4000-8000-000000000002',
    token: TOKEN,
    buyerAccountId: ACC_A,
    recipientName: 'Ann',
    signature: 'Mom',
    locale: 'en',
    siteOrigin: 'https://time2fest.com',
    createdAt: 1,
    paidAt: opts.paid === false ? null : 5,
    activatedAt: null,
    activatedBy: null,
    revokedAt: null,
    refundedAt: null,
    erasedAt: null,
  };
  const passes = new Map<string, string>(); // grantRef → account
  const owners = opts.owners ?? new Set<string>();
  const grants: string[] = [];
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const store: GiftsStore = {
    insert: async () => gift,
    byOrder: async () => ({ ...gift }),
    byToken: async (_q, t) => (t === TOKEN ? { ...gift } : null),
    ofBuyer: async () => [{ ...gift }],
    markReady: async () => true,
    markRefunded: async () => ({ ...gift }),
    async claim(_q, _id, accountId, at) {
      await tick();
      if (gift.paidAt === null || gift.activatedAt !== null || gift.revokedAt !== null) return null;
      gift.activatedAt = at;
      gift.activatedBy = accountId;
      return { ...gift };
    },
    async release(_q, _id, accountId) {
      if (gift.activatedBy !== accountId) return false;
      gift.activatedAt = null;
      gift.activatedBy = null;
      return true;
    },
  };
  const deps: GiftsDeps = {
    db: async () => ({ query: async () => ({ rows: [], rowCount: 0 }), tx: async (fn: (q: unknown) => unknown) => fn({ query: async () => ({ rows: [], rowCount: 0 }) }) }) as never,
    now: () => 7,
    seasonEnd: () => opts.seasonEnd ?? 100,
    signInGate: async ({ subjectKind }) => (subjectKind === 'account' ? { ok: true, value: 'x@y.z' } : { ok: false, error: { code: 'unauthorized', reason: 'sign-in-required' } }),
    passes: {
      view: async ({ accountId }) => ({ hasPass: accountId !== null && (owners.has(accountId) || [...passes.values()].includes(accountId)) }),
      passOwnedByEmail: async () => false,
      async grantPass({ holder, grantRef }): Promise<GrantResult> {
        await tick();
        const account = (holder as { account: string }).account;
        grants.push(account);
        if (opts.grantRefuse?.has(account)) return { kind: 'pass-owned' };
        // The account's own-pass check saw this gift's pass a parallel claim of the same account just granted (CI race).
        if (opts.ownGrantRaceOnce?.delete(account)) {
          passes.set(grantRef, account);
          return { kind: 'pass-owned' };
        }
        // Like `rights/passes.grantPass`: an existing pass of this `grantRef` is returned as it is, whoever holds it.
        const had = passes.get(grantRef);
        if (had === undefined) passes.set(grantRef, account);
        return { kind: 'granted', created: had === undefined, pass: { revokedAt: null, attachedUserId: had ?? account } as never };
      },
      revokePass: async () => ({ pass: null, revoked: false }),
    },
    newId: () => 'id',
    store,
    log: { info: () => undefined, warn: () => undefined },
  };
  const service = createGiftsService(deps);
  const claim = (account: string, kind: 'account' | 'guest' = 'account', token = TOKEN) => service.claim({ subject: account, subjectKind: kind, device: 'd', token });
  return { gift, passes, grants, service, claim };
}

describe('gift claim service', () => {
  it('activates once; the same account again is idempotent; another account gets gift-used', async () => {
    const w = world();
    expect(await w.claim(ACC_B)).toEqual({ ok: true, value: { status: 'activated' } });
    expect(w.gift.activatedBy).toBe(ACC_B);
    expect(await w.claim(ACC_B)).toEqual({ ok: true, value: { status: 'activated' } });
    expect(w.passes.size).toBe(1);
    expect(await w.claim(ACC_A)).toEqual({ ok: false, error: { code: 'conflict', reason: 'gift-used' } });
  });

  it('a guest must sign in first', async () => {
    expect(await world().claim('guest-1', 'guest')).toEqual({ ok: false, error: { code: 'unauthorized', reason: 'sign-in-required' } });
  });

  it('pass-owned keeps the link alive (AC-7)', async () => {
    const w = world({ owners: new Set([ACC_A]) });
    expect(await w.claim(ACC_A)).toEqual({ ok: false, error: { code: 'conflict', reason: 'pass-owned' } });
    expect(w.gift.activatedAt).toBeNull();
    expect(await w.claim(ACC_B)).toEqual({ ok: true, value: { status: 'activated' } });
  });

  it('a grant refused after the claim releases it (AC-8)', async () => {
    const w = world({ grantRefuse: new Set([ACC_A]) });
    expect(await w.claim(ACC_A)).toEqual({ ok: false, error: { code: 'conflict', reason: 'pass-owned' } });
    expect(w.gift.activatedAt).toBeNull();
    expect((await w.service.lookup(TOKEN)).ok).toBe(true);
  });

  it('the account\'s own parallel grant seen as «pass-owned» never releases the claim (AC-6)', async () => {
    const w = world({ ownGrantRaceOnce: new Set([ACC_A]) });
    expect(await w.claim(ACC_A)).toEqual({ ok: true, value: { status: 'activated' } });
    expect(w.gift.activatedBy).toBe(ACC_A);
    expect(await w.claim(ACC_B)).toEqual({ ok: false, error: { code: 'conflict', reason: 'gift-used' } });
  });

  it('a race of parallel claims has exactly one winner (AC-6)', async () => {
    const w = world();
    const accounts = Array.from({ length: 10 }, (_, i) => `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`);
    const results = await Promise.all(accounts.flatMap((a) => [w.claim(a), w.claim(a)]));
    const winners = new Set(accounts.filter((_, i) => results[2 * i]!.ok || results[2 * i + 1]!.ok));
    expect(winners.size).toBe(1);
    expect(w.passes.size).toBe(1);
    expect([...w.passes.values()][0]).toBe(w.gift.activatedBy);
    for (const r of results) if (!r.ok) expect(r.error.reason).toBe('gift-used');
  });

  it('unpaid, malformed and unknown tokens are one not_found (AC-9)', async () => {
    const nf = { ok: false, error: { code: 'not_found' } };
    expect(await world({ paid: false }).service.lookup(TOKEN)).toEqual(nf);
    expect(await world({ paid: false }).claim(ACC_A)).toEqual(nf);
    expect(await world().service.lookup('x')).toEqual(nf);
    expect(await world().service.lookup('U'.repeat(43))).toEqual(nf);
    expect(await world().claim(ACC_A, 'account', 'bad')).toEqual(nf);
  });

  it('revoked and expired gifts are refused (AC-10, AC-11)', async () => {
    const r = world();
    r.gift.revokedAt = 6;
    expect(await r.service.lookup(TOKEN)).toMatchObject({ ok: true, value: { status: 'revoked' } });
    expect(await r.claim(ACC_A)).toEqual({ ok: false, error: { code: 'conflict', reason: 'gift-revoked' } });
    const e = world({ seasonEnd: 7 });
    expect(await e.service.lookup(TOKEN)).toMatchObject({ ok: true, value: { status: 'expired' } });
    expect(await e.claim(ACC_A)).toEqual({ ok: false, error: { code: 'conflict', reason: 'gift-expired' } });
    expect(e.passes.size).toBe(0);
  });

  it('lookup shows the name and the signature, never the token; list gives the link only while ready (AC-5)', async () => {
    const w = world();
    const pub = await w.service.lookup(TOKEN);
    expect(pub).toEqual({ ok: true, value: { status: 'ready', recipientName: 'Ann', signature: 'Mom', locale: 'en' } });
    const list = await w.service.list(ACC_A);
    expect(list.ok && list.value[0]?.link).toBe(`https://time2fest.com/gift/#${TOKEN}`);
    await w.claim(ACC_B);
    const after = await w.service.list(ACC_A);
    expect(after.ok && after.value[0]?.link).toBeUndefined();
    expect(await w.service.list(null)).toEqual({ ok: true, value: [] });
  });
});
