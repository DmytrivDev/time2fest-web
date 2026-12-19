import { describe, expect, it } from 'vitest';
import { LEGAL_TEXT_VERSIONS, type CheckoutService, type CheckoutStartRequest, type Order } from '@/lib/api/contracts/checkout';

/** What a checkout suite run needs from the world around the adapter (sim: fake timers; http: the Creem fake's control URL). */
export interface CheckoutSuiteCtx {
  /** The price version the server (sim: the sim server) currently knows. */
  priceVersion(): number;
  /** The buyer pays order `order` (webhook arrives): sim moves the roundtrip timer; http calls the fake's control URL, then waits for the webhook. */
  pay(svc: CheckoutService, order: Order): Promise<void>;
  /** Another subject (other cookie jar) cannot read this subject's order (http only; the sim keeps one device). */
  isolatesSubjects: boolean;
  /** The buyer of `svc` signs in with a verified email (SPEC-19: checkout needs an account). Sim: the sim sign-in; http: code sign-in on the jar (AP3). */
  signIn?(svc: CheckoutService): Promise<void>;
}

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string; reason?: string } };

async function unwrap<T>(p: Promise<Res<T>>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`${r.error.code}/${r.error.reason ?? ''}`);
  return r.value;
}

let seq = 0;
const unique = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

/** One behaviour suite for the `checkout` domain (SPEC-17 AC-3), run on sim and http. */
export function describeDomain(name: string, makeService: () => CheckoutService, ctx: CheckoutSuiteCtx): void {
  const request = (over: Partial<CheckoutStartRequest> = {}): CheckoutStartRequest => {
    const id = unique();
    return {
      product: { kind: 'pass' },
      returnPath: '/pass/',
      clientId: `c-${id}`,
      priceVersion: ctx.priceVersion(),
      consent: { age18: true, immediateSupply: true, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! },
      ...over,
    };
  };

  /** One signed-in buyer (checkout without an account is `unauthorized/sign-in-required`). */
  const buyer = async (): Promise<CheckoutService> => {
    const svc = makeService();
    await ctx.signIn?.(svc);
    return svc;
  };

  describe(name, () => {
    it('start returns an unfinished order and a payment page; a repeat with the same clientId returns the same order', async () => {
      const svc = await buyer();
      const req = request();
      const first = await unwrap(svc.start(req));
      expect(['open', 'pending']).toContain(first.order.status);
      expect(first.order.clientId).toBe(req.clientId);
      expect(first.checkoutUrl.length).toBeGreaterThan(0);
      const again = await unwrap(svc.start(req));
      expect(again.order.id).toBe(first.order.id);
    });

    it('start without the consent, with a false box or with an unknown text version → validation', async () => {
      const svc = await buyer();
      const ok = request().consent;
      const bad: unknown[] = [undefined, { ...ok, age18: false }, { ...ok, immediateSupply: false }, { ...ok, textVersion: '1999-01-01' }];
      for (const consent of bad) {
        const r = await svc.start(request({ consent } as Partial<CheckoutStartRequest>));
        expect(r).toMatchObject({ ok: false, error: { code: 'validation' } });
      }
    });

    it('a stale priceVersion → conflict / price-changed, and no order is left', async () => {
      const svc = await buyer();
      const r = await svc.start(request({ priceVersion: ctx.priceVersion() + 1 }));
      expect(r).toMatchObject({ ok: false, error: { code: 'conflict', reason: 'price-changed' } });
      expect(await unwrap(svc.open())).toEqual([]);
    });

    it('status reads the own order; an unknown id → not_found', async () => {
      const svc = await buyer();
      const { order } = await unwrap(svc.start(request()));
      expect((await unwrap(svc.status(order.id))).id).toBe(order.id);
      expect(await svc.status('no-such-order')).toMatchObject({ ok: false, error: { code: 'not_found' } });
    });

    it('another subject gets not_found for the order and cannot cancel it', async (t) => {
      if (!ctx.isolatesSubjects) return t.skip();
      const owner = await buyer();
      const stranger = await buyer();
      const { order } = await unwrap(owner.start(request()));
      expect(await stranger.status(order.id)).toMatchObject({ ok: false, error: { code: 'not_found' } });
      expect(await stranger.cancel(order.id)).toMatchObject({ ok: false, error: { code: 'not_found' } });
      expect((await unwrap(owner.status(order.id))).status).not.toBe('cancelled');
    });

    it('the open list holds the unfinished order; cancel finishes it and it leaves the list', async () => {
      const svc = await buyer();
      const { order } = await unwrap(svc.start(request()));
      expect((await unwrap(svc.open())).map((o) => o.id)).toContain(order.id);
      expect((await unwrap(svc.cancel(order.id))).status).toBe('cancelled');
      expect((await unwrap(svc.open())).map((o) => o.id)).not.toContain(order.id);
    });

    it('after the payment the order is paid and cancel → conflict / already-paid', async () => {
      const svc = await buyer();
      const { order } = await unwrap(svc.start(request()));
      await ctx.pay(svc, order);
      expect((await unwrap(svc.status(order.id))).status).toBe('paid');
      expect(await svc.cancel(order.id)).toMatchObject({ ok: false, error: { code: 'conflict', reason: 'already-paid' } });
    });

    // SPEC-26: the gift pass — the same order with a gift; paid → a one-time link for a friend, the buyer gets no pass.
    it('a gift without a name and a signature is fine (owner 2026-12-19); the order carries the gift id', async () => {
      const svc = await buyer();
      const blank = await unwrap(svc.start(request({ gift: { signature: ' ' } })));
      expect(blank.order.gift?.id).toEqual(expect.any(String));
      const { order } = await unwrap(svc.start(request({ gift: { recipientName: 'Ann', signature: 'Mom' } })));
      expect(order.gift?.id).toEqual(expect.any(String));
    });

    it('a paid gift is listed with a link; the link token looks the gift up; an unknown token → not_found', async () => {
      const svc = await buyer();
      const { order } = await unwrap(svc.start(request({ gift: { recipientName: 'Ann', signature: 'Mom' } })));
      await ctx.pay(svc, order);
      const gift = (await unwrap(svc.gifts())).find((x) => x.orderId === order.id);
      expect(gift).toMatchObject({ id: order.gift!.id, status: 'ready', recipientName: 'Ann', signature: 'Mom', refunded: false });
      const token = /\/gift\/#([A-Za-z0-9_-]{43})$/.exec(gift!.link ?? '')?.[1];
      expect(token).toBeDefined();
      expect(await unwrap(svc.giftLookup(token!))).toMatchObject({ status: 'ready', recipientName: 'Ann', signature: 'Mom' });
      expect(await svc.giftLookup('A'.repeat(43))).toMatchObject({ ok: false, error: { code: 'not_found' } });
    });
  });
}
