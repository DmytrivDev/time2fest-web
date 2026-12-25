/** Параметри повернення з Creem не доходять до лічильників (2026-12-25): скрипт прибирає їх до тегу Google. */
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { RETURN_ORDER_KEY, RETURN_ORDER_TTL_MS, RETURN_URL_SCRIPT, takeReturnOrder } from '@/lib/checkout/returnUrl';

const open = (address: string) => {
  window.history.replaceState({ keep: 1 }, '', address);
  new Function(RETURN_URL_SCRIPT)();
  return window.location.pathname + window.location.search + window.location.hash;
};
const CREEM = 'request_id=r1&checkout_id=ch_1&order_id=ord_1&customer_id=cust_1&subscription_id=s&product_id=prod_1&signature=abc';

afterEach(() => {
  takeReturnOrder();
  window.history.replaceState(null, '', '/');
});

describe('адреса повернення з оплати', () => {
  it('чиста адреса, реклама й якір лишаються, стан історії теж', () => {
    expect(open(`/uk/pass/?utm_source=ig&order=o1&fm=a.b&gclid=G&fbclid=F&${CREEM}#perks`)).toBe('/uk/pass/?utm_source=ig&fm=a.b&gclid=G&fbclid=F#perks');
    expect(window.history.state).toEqual({ keep: 1 });
    expect(takeReturnOrder()).toBe('o1');
    expect(takeReturnOrder()).toBeNull();
  });

  it('адресу без параметрів оплати не чіпає', () => {
    expect(open('/pass/?gift&utm_source=a%20b')).toBe('/pass/?gift&utm_source=a%20b');
    expect(takeReturnOrder()).toBeNull();
  });

  it('перезавантаження до смуги: номер береться зі сховища, старий - ні', () => {
    open(`/pass/?order=o2&${CREEM}`);
    delete window.__t2fReturnOrder;
    expect(takeReturnOrder()).toBe('o2');
    window.sessionStorage.setItem(RETURN_ORDER_KEY, JSON.stringify(['o3', 0]));
    expect(takeReturnOrder(RETURN_ORDER_TTL_MS + 1)).toBeNull();
  });

  it('скрипт стоїть перед тегом Google', () => {
    const layout = fs.readFileSync('app/layout.tsx', 'utf8');
    const at = layout.indexOf('__html: RETURN_URL_SCRIPT');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(layout.indexOf('__html: GOOGLE_TAG_SCRIPT'));
  });
});
