/**
 * Повернення з оплати Creem: `?order=<наш номер>` плюс параметри самого Creem (`request_id`, `checkout_id`, `order_id`,
 * `customer_id`, `product_id`, `signature` …). Лічильники (тег Google, Meta Pixel, Plerdy) беруть повну адресу сторінки, а далі
 * показують її і як джерело переходу (GA4 `page_referrer`, 2026-12-25). Тому інлайн-скрипт стоїть у `<head>` ПЕРЕД тегом
 * Google: прибирає ці параметри з адреси, а номер замовлення лишає смузі повернення (`ReturnNotice` → `takeReturnOrder`).
 * Решта адреси (utm_*, gclid, fbclid, `fm`, якір) лишається.
 *
 * Номер живе в пам'яті сторінки й у `sessionStorage` (перезавантаження чи перехід до гідратації), не довше 10 хв.
 */
export const RETURN_ORDER_KEY = 't2f:return-order';
export const RETURN_ORDER_TTL_MS = 10 * 60_000;

/** Параметри повернення, яких не має бути в лічильниках. */
export const RETURN_PARAMS = ['order', 'request_id', 'checkout_id', 'order_id', 'customer_id', 'subscription_id', 'product_id', 'signature'] as const;

declare global {
  interface Window {
    /** Номер замовлення з адреси, поки його не забрала смуга; `stateWatcher` за ним не перезавантажує сторінку. */
    __t2fReturnOrder?: string;
  }
}

export const RETURN_URL_SCRIPT = `(function(){try{var u=new URL(location.href),p=u.searchParams,o=p.get('order'),n=${JSON.stringify(RETURN_PARAMS)},hit=0;
for(var i=0;i<n.length;i++)if(p.has(n[i])){hit=1;p.delete(n[i]);}
if(!hit)return;
if(o){window.__t2fReturnOrder=o;try{sessionStorage.setItem('${RETURN_ORDER_KEY}',JSON.stringify([o,Date.now()]));}catch(e){}}
history.replaceState(history.state,'',u.pathname+u.search+u.hash);}catch(e){}})();`;

/** Забрати номер замовлення, який скрипт прибрав з адреси: один раз. */
export function takeReturnOrder(now: number = Date.now()): string | null {
  let order = window.__t2fReturnOrder ?? null;
  delete window.__t2fReturnOrder;
  try {
    const raw = window.sessionStorage.getItem(RETURN_ORDER_KEY);
    window.sessionStorage.removeItem(RETURN_ORDER_KEY);
    const [id, at] = JSON.parse(raw ?? '[]') as [unknown, unknown];
    if (!order && typeof id === 'string' && typeof at === 'number' && now - at < RETURN_ORDER_TTL_MS) order = id;
  } catch {
    /* без сховища - лише пам'ять сторінки */
  }
  return order;
}
