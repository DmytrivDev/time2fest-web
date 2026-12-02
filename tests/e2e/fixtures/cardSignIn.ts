/**
 * SPEC-19 AP3: sign-in INSIDE the checkout card of `/pass/` (the only way to buy a pass) and the helpers the pass e2e
 * share: a unique buyer address, the e-mail code step through the `auth/last-code` door, an account made by API,
 * and the order id read from the return URL. Needs `T2F_E2E_SERVER` (test doors answer on loopback only).
 */
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { consentAndPay, door } from './creemPay';

export const uniqEmail = (tag = 'buyer') => `${tag}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}@example.com`;

/** The card's own sign-in form (no consent, no pay button while signed out). */
export const signInCard = (page: Page) => page.locator('[data-row="card-sign-in"]');

/** Signed-out card → e-mail → code step → code from the Mailpit door; leaves the card after the sign-in (consents + pay). */
export async function signInInCard(page: Page, request: APIRequestContext, email: string, onCodeStep?: () => Promise<void>) {
  await door(request, '/api/_test/auth/free-gap', { email });
  const card = signInCard(page);
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.getByRole('textbox', { name: 'Email' }).fill(email);
  await card.getByRole('button', { name: 'Отримати код', exact: true }).click();
  const code = page.getByRole('textbox', { name: 'Код із листа' });
  await expect(code).toBeVisible({ timeout: 20_000 });
  await onCodeStep?.();
  const { code: digits } = (await door(request, '/api/_test/auth/last-code', { to: email })) as { code: string };
  await code.fill(digits);
}

/** An account with a nick made by API (cookies of `page` carry the session). */
export async function makeSignedInAccount(page: Page, request: APIRequestContext, origin: string, email: string, nick: string | null) {
  await door(request, '/api/_test/auth/free-gap', { email });
  const sent = await page.request.post(`${origin}/api/auth/email-otp/send-verification-otp`, { data: { email, intent: 'signup' }, headers: { origin } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const { code } = (await door(request, '/api/_test/auth/last-code', { to: email })) as { code: string };
  const ok = await page.request.post(`${origin}/api/auth/sign-in/email-otp`, { data: { email, otp: code }, headers: { origin } });
  expect(ok.ok(), await ok.text()).toBe(true);
  const sess = (await (await page.request.get(`${origin}/api/auth/get-session`)).json()) as { value: { user: { id: string } } };
  if (nick) await door(request, '/api/_test/rights/profile-seed', { subject: sess.value.user.id, nick, flagCode: 'UA' });
  return sess.value.user.id;
}

/** Remembers the `order` id of every URL the page visits (the return page strips it from the address at once). */
export function trackOrderId(page: Page): () => string {
  let id = '';
  page.on('framenavigated', (f) => {
    if (f !== page.mainFrame()) return;
    const m = /[?&]order=([^&#]+)/.exec(f.url());
    if (m?.[1]) id = decodeURIComponent(m[1]);
  });
  return () => id;
}

/**
 * Waits until the server holds a notification of `kind` for the page's session, then nudges the page to re-read (focus), as the
 * prelaunch bell has no realtime channel and polls (adapter: subscribe/focus/visibility/60 s).
 */
export async function waitForNotif(page: Page, serverUrl: string | undefined, kind: string) {
  await expect
    .poll(async () => ((await (await page.request.get(`${serverUrl}/api/me/notifications`)).json()) as { value?: { items: { kind: string }[] } }).value?.items.some((i) => i.kind === kind), { timeout: 60_000 })
    .toBe(true);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/**
 * Consents by keyboard and pay. The pay button stays `aria-disabled` until the site price version is in and may answer
 * «Ціну оновлено» (AC-51) first, so an Enter that lands too early is repeated until the page leaves for the fake Creem.
 */
export async function payFromCard(page: Page) {
  await page.locator('[data-consent="age18"]').focus();
  await consentAndPay(page);
  const changed = page.locator('[data-row="price-changed"]');
  for (let i = 0; i < 5; i++) {
    const r = await Promise.race([
      page.waitForURL(/\/pay\//, { timeout: 12_000 }).then(() => 'pay'),
      changed.waitFor({ timeout: 12_000 }).then(() => 'changed'),
    ]).catch(() => 'none');
    if (r === 'pay' || /\/pay\//.test(page.url())) return;
    const btn = page.locator('[data-action="pay"]');
    if (await btn.count()) await btn.press('Enter');
  }
}
