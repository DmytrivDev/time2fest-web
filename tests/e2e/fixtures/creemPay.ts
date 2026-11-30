/**
 * Shared by the SPEC-17 pass e2e (`server-clock/pass-http`, `server-clock/prelaunch-pass`): test doors, the fake Creem
 * (`fakes/creem`) and the keyboard-only consent flow. Needs `T2F_E2E_SERVER` and `T2F_FAKE_CREEM_URL`.
 */
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import path from 'node:path';
import { SERVER, resetServer } from './serverClock';

export const FAKE = process.env.T2F_FAKE_CREEM_URL;
export const SHOTS = process.env.P18_SHOTS;
export const API_KEY = 'creem_test_fake_api_key';
export const PRODUCT = { productId: 'prod_fake_pass', key: 'pass', price: { amount: 700, currency: 'USD' } };

export async function door(api: APIRequestContext, p: string, data: unknown, origin?: string) {
  const res = await api.post(`${SERVER}${p}`, { data, ...(origin ? { headers: { origin } } : {}) });
  expect(res.ok(), `${p} ${res.status()} ${await res.text()}`).toBe(true);
  return ((await res.json()) as { value: Record<string, unknown> }).value;
}

export async function fakeControl(api: APIRequestContext, p: string, data: unknown = {}) {
  const res = await api.post(`${FAKE}/_control/creem${p}`, { data });
  expect(res.ok(), `fake ${p} ${res.status()}`).toBe(true);
  return (await res.json()) as Record<string, unknown>;
}

/** Server reset, empty fake, the server's Creem client pointed at the fake, the $7 pass product listed and selected. */
export async function setupPayments(request: APIRequestContext) {
  await resetServer(request);
  await request.post(`${FAKE}/_control/reset`, { data: {} });
  await door(request, '/api/_test/payments-config', { fakeBase: FAKE });
  await door(request, '/api/_test/site', { action: 'products', list: [PRODUCT] });
  await door(request, '/api/_test/site', { action: 'select', key: 'pass', productId: PRODUCT.productId });
}

export async function shot(page: Page, name: string, fullPage = true) {
  if (!SHOTS) return;
  const w = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: path.join(SHOTS, `${name}.${w}.png`), fullPage });
}

export const focusedConsent = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.closest('[data-consent]')?.getAttribute('data-consent') ?? null);
export const focusedAction = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.closest('[data-action]')?.getAttribute('data-action') ?? null);

/** Tab until `probe` answers `want` (max 15 presses). */
export async function tabTo(page: Page, probe: (p: Page) => Promise<string | null>, want: string) {
  const trail: string[] = [];
  for (let i = 0; i < 15; i++) {
    if ((await probe(page)) === want) return;
    trail.push(await page.evaluate(() => { const e = document.activeElement as HTMLElement | null; return `${e?.tagName}.${(e?.textContent ?? '').slice(0, 25)}`; }));
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${want}: ${trail.join(' > ')}`);
}

/** Keyboard only, starting with the first box focused: both consent boxes (Space), then the pay button (Enter). */
export async function consentAndPay(page: Page) {
  await tabTo(page, focusedConsent, 'age18');
  await page.keyboard.press('Space');
  await tabTo(page, focusedConsent, 'immediate-supply');
  await page.keyboard.press('Space');
  // The pay button turns from aria-disabled to submit once both boxes and the site price version are in.
  await expect(page.locator('[data-action="pay"]')).toBeAttached();
  await tabTo(page, focusedAction, 'pay');
  await page.keyboard.press('Enter');
}

/** The fake hosted page: pays with the test card and returns to `success_url`. */
export async function payOnFake(page: Page) {
  await page.waitForURL(/\/pay\/[^/]+$/, { timeout: 30_000 });
  expect(page.url().startsWith(FAKE as string)).toBe(true);
  await page.getByRole('button', { name: 'Pay' }).click();
  await page.waitForURL((u) => u.origin !== new URL(FAKE as string).origin, { timeout: 30_000 });
}
