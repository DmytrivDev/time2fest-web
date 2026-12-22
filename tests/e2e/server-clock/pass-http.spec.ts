/**
 * SPEC-17 W49 · AC-50, AC-52, AC-53, NFR-8 (browser). Integration build (`pnpm build:int` + `pnpm serve:int`) over the worktree
 * server started with the fake Creem's key and webhook secret, `T2F_E2E_SERVER` and `T2F_FAKE_CREEM_URL` set. Serial
 * (`server-clock` project). The buyer pays on the fake hosted page (`fakes/creem`), the signed webhook grants the pass.
 * Optional: `P18_W`/`P18_H` (viewport), `P18_SHOTS` (folder for screenshots).
 */
import { runAxe } from '../fixtures/axe';
import { makeSignedInAccount, signInCard, signInInCard, payFromCard, trackOrderId, uniqEmail, waitForNotif } from '../fixtures/cardSignIn';
import { API_KEY, FAKE, consentAndPay, door, fakeControl, payOnFake, setupPayments, shot } from '../fixtures/creemPay';
import { SERVER, SKIP_REASON, resetServer } from '../fixtures/serverClock';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from '../fixtures/youtube-stub';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
if (process.env.P18_W) test.use({ viewport: { width: Number(process.env.P18_W), height: Number(process.env.P18_H ?? 900) } });
test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(!SERVER || !FAKE, SKIP_REASON);

test.beforeEach(async ({ request }) => {
  await setupPayments(request);
});
test.afterEach(async ({ request }) => {
  await resetServer(request);
});

test('signed-out buyer signs in by code in the card, pays on the fake Creem page, returns with two strips; the bell shows both', async ({ page, request, baseURL }) => {
  const email = uniqEmail('http');
  const orderId = trackOrderId(page);
  await page.goto('/uk/pass/');
  await expect(page.getByRole('heading', { level: 1, name: 'Новорічний пас' })).toBeVisible();
  // AC-53: perks split into «Доступно одразу» / «З 31.12»; FAQ says 30 days.
  await expect(page.getByText('Доступно одразу').first()).toBeVisible();
  await expect(page.getByText('З 31.12').first()).toBeVisible();
  await expect(page.getByText(/30 днів/).first()).toBeAttached();
  await shot(page, '01-pass-before-payment-full');

  // AC-21: signed out = Google + e-mail in the card; no consents, no pay button.
  const card = signInCard(page);
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card.getByRole('button', { name: /Google/ })).toBeVisible();
  await expect(page.locator('[data-row="consent"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Оформити пас/ })).toHaveCount(0);
  // AC-22: the server refuses a start without a verified account.
  const refused = await page.request.post(`${SERVER}/api/checkout`, { data: { product: { kind: 'pass' }, returnPath: '/pass/', clientId: 'c-guest', priceVersion: 1, consent: { age18: true, immediateSupply: true, textVersion: '2026-12-21' } }, headers: { origin: new URL(baseURL as string).origin } });
  expect(refused.status()).toBe(401);

  // AC-21a: code in the card, then consents + pay without a reload.
  await signInInCard(page, request, email);
  await expect(page.locator('[data-row="consent"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /Оформити пас/ })).toBeVisible();
  await page.locator('[data-row="consent"]').scrollIntoViewIfNeeded();
  await shot(page, '02-consent-form', false);
  const axeForm = await runAxe(page);
  expect(axeForm, JSON.stringify(axeForm.map((v) => v.id))).toEqual([]);

  await payFromCard(page);
  await payOnFake(page);

  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 60_000 });
  // AC-27/AC-29: second strip, its action opens the nick + flag step.
  const setup = page.locator('[data-return-notice="account-setup"]');
  await expect(setup).toBeVisible({ timeout: 30_000 });
  await shot(page, '03-paid-state');
  // AC-8/AC-39: the bell carries the paid item and the account item.
  await waitForNotif(page, SERVER, 'account');
  await page.locator('[data-header-mine] button').first().click();
  // On /pass/ the panel opens inside the checkout card region (no role=dialog there): match its items as links.
  await expect(page.getByRole('link', { name: /Оплату зараховано, пас активний/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: /Налаштуй профіль: нік і прапор для чату щойно/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await setup.getByRole('button', { name: 'Налаштувати' }).click();
  await expect(page).toHaveURL(/\/signup\/$/, { timeout: 20_000 });
  expect(orderId()).not.toBe('');

  await page.goto('/uk/pass/');
  await expect(page.getByText(/Твій пас уже діє|Пас активний/).first()).toBeVisible({ timeout: 20_000 });
  const session = await (await page.request.get(`${SERVER}/api/auth/get-session`)).json();
  expect((session as { value: { hasPass: boolean } }).value.hasPass).toBe(true);
});

// SPEC-25 AC-37, AC-41, AC-47: the pass bought from `/pass/`, `/uk/pass/`, `/es/pass/`, `/fr/pass/` of the assembled int build.
// Locales under test: `T2F_I18N_LOCALES` (default all four; the smoke build has `uk,es`). English has no prefix.
type L = 'en' | 'uk' | 'es' | 'fr';
const I18N_LOCALES = (process.env.T2F_I18N_LOCALES ?? 'en,uk,es,fr').split(',').map((l) => l.trim()).filter((l): l is L => ['en', 'uk', 'es', 'fr'].includes(l));
const pfx = (l: L) => (l === 'en' ? '' : `/${l}`);
const DONE = /Готово|Done|Listo|Terminé/;

async function googleReturn(page: Page, request: APIRequestContext, l: L) {
  const sub = `g-${Date.now().toString(36)}`;
  const form = (await door(request, '/api/_test/auth/google-user', { sub, email: `${sub}@example.com`, emailVerified: true, name: 'Taras' })) as { username: string; claims: string };
  await page.goto(`${pfx(l)}/pass/`);
  await signInCard(page).getByRole('button', { name: /Google/ }).click();
  await page.waitForURL(/127\.0\.0\.1:8091/, { timeout: 20_000 });
  await page.locator('input[name="username"]').fill(form.username);
  await page.locator('[name="claims"]').fill(form.claims);
  await page.locator('form [type="submit"]').first().click();
  // Locally the callback lands on the server port; the session cookie is shared by 127.0.0.1, so the return path is opened on the site origin.
  await page.waitForURL((u) => u.port !== '8091' && /signin=google/.test(u.search), { timeout: 30_000 });
  const back = new URL(page.url());
  // AC-41: the return path carries the language of the page the sign-in started on.
  expect(back.pathname.replace(/\/$/, '')).toBe(`${pfx(l)}/pass`);
  await page.goto(`${pfx(l)}/pass/${back.search}`);
  const done = page.getByRole('button', { name: DONE });
  const consent = page.locator('[data-row="consent"]');
  // A new account (`&new=1`) is sent on to the profile step (`/signup/`, «Done» returns to /pass/); the consents row of
  // /pass/ may flash for a moment before that redirect, so racing «Done» against it is flaky — branch on the flag.
  if (/[?&]new=1\b/.test(back.search)) {
    await done.waitFor({ state: 'visible', timeout: 30_000 });
    await done.click();
  }
  await expect(consent).toBeVisible({ timeout: 30_000 });
  await expect(signInCard(page)).toHaveCount(0); // signed in: consents instead of the sign-in form (the pay button appears once both are ticked)
}

test('Google in the card (fake OIDC) returns to /pass/ signed in with the consents (AC-21b)', async ({ page, request }) => {
  await googleReturn(page, request, 'uk');
});

for (const l of I18N_LOCALES) {
  test(`${l}: Google sign-in from ${pfx(l)}/pass/ returns to the same-language page (AC-41)`, async ({ page, request }) => {
    await googleReturn(page, request, l);
  });

  test(`${l}: pay from ${pfx(l)}/pass/ sends locale ${l}, the fake Creem returns to ${pfx(l)}/pass/?order= (AC-37, AC-41, AC-47)`, async ({ page, request, baseURL }) => {
    const origin = new URL(baseURL as string).origin;
    await makeSignedInAccount(page, request, origin, uniqEmail(`l${l}`), 'Olena');
    const starts: { locale?: string }[] = [];
    const returns: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/checkout') starts.push(r.postDataJSON() as { locale?: string });
      if (r.isNavigationRequest() && r.frame() === page.mainFrame() && /[?&]order=/.test(r.url()) && r.url().startsWith(origin)) returns.push(new URL(r.url()).pathname);
    });
    await page.goto(`${pfx(l)}/pass/`);
    await expect(page.locator('[data-row="consent"]')).toBeVisible({ timeout: 30_000 });
    await payFromCard(page);
    await payOnFake(page);
    // AC-37: the start body names the language of the page.
    expect(starts.length).toBeGreaterThan(0);
    expect(starts[starts.length - 1]?.locale).toBe(l);
    // AC-41: the return page is the same language (English: no prefix).
    await expect.poll(() => returns.length, { timeout: 30_000 }).toBeGreaterThan(0);
    expect(returns[0]).toBe(`${pfx(l)}/pass/`);
    await expect(page.locator('html')).toHaveAttribute('lang', l);
    await expect
      .poll(async () => ((await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { hasPass: boolean } }).value.hasPass, { timeout: 60_000 })
      .toBe(true);
  });
}

test('signed-in buyer: refund in the Creem dashboard -> state 9 «Оплату повернено, пас вимкнено» (cabinet and header)', async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL as string).origin;
  const email = 'olena@example.com';
  await door(request, '/api/_test/auth/free-gap', { email });
  await page.request.post(`${origin}/api/auth/email-otp/send-verification-otp`, { data: { email, intent: 'signup' }, headers: { origin } });
  const { code } = (await door(request, '/api/_test/auth/last-code', { to: email })) as { code: string };
  const ok = await page.request.post(`${origin}/api/auth/sign-in/email-otp`, { data: { email, otp: code }, headers: { origin } });
  expect(ok.ok()).toBe(true);
  const sess = (await (await page.request.get(`${origin}/api/auth/get-session`)).json()) as { value: { user: { id: string } } };
  await door(request, '/api/_test/rights/profile-seed', { subject: sess.value.user.id, nick: 'Олена', flagCode: 'UA' });

  await page.goto('/uk/pass/');
  await expect(page.locator('[data-row="consent"]')).toBeVisible();
  await page.locator('[data-consent="age18"]').focus();
  await consentAndPay(page);
  await payOnFake(page);
  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 60_000 });

  await page.goto('/uk/account/');
  await expect(page.locator('[data-block="pass-plaque"]')).toHaveAttribute('data-pass', 'active', { timeout: 20_000 });

  const tx = (await (await request.get(`${FAKE}/v1/transactions/search?page_size=5`, { headers: { 'x-api-key': API_KEY } })).json()) as { items: { id: string }[] };
  expect(tx.items.length).toBe(1);
  await fakeControl(request, '/refund-dashboard', { transactionId: tx.items[0]?.id });
  await expect
    .poll(async () => ((await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { passRefund?: { status: string } } }).value.passRefund?.status, { timeout: 30_000 })
    .toBe('refunded');

  await page.goto('/uk/account/');
  const plaque = page.locator('[data-block="pass-plaque"]');
  await expect(plaque).toHaveAttribute('data-pass', 'refunded', { timeout: 20_000 });
  await expect(plaque).toContainText('Оплату повернено, пас вимкнено');
  await expect(page.getByText('Новорічний пас вимкнено').first()).toBeVisible();
  await expect(plaque.getByText(/Оформити — \$7/)).toBeVisible();
  const necessary = page.getByRole('button', { name: 'Лише необхідні' });
  if (await necessary.isVisible().catch(() => false)) await necessary.click();
  await plaque.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -120));
  await shot(page, '04-refunded-state', false);
  const axe9 = await runAxe(page);
  expect(axe9, JSON.stringify(axe9.map((v) => v.id))).toEqual([]);
});
