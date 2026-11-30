/**
 * SPEC-17 W49 · AC-50, AC-52, AC-53, NFR-8 (browser). Integration build (`pnpm build:int` + `pnpm serve:int`) over the worktree
 * server started with the fake Creem's key and webhook secret, `T2F_E2E_SERVER` and `T2F_FAKE_CREEM_URL` set. Serial
 * (`server-clock` project). The buyer pays on the fake hosted page (`fakes/creem`), the signed webhook grants the pass.
 * Optional: `P18_W`/`P18_H` (viewport), `P18_SHOTS` (folder for screenshots).
 */
import { runAxe } from '../fixtures/axe';
import { API_KEY, FAKE, consentAndPay, door, fakeControl, payOnFake, setupPayments, shot } from '../fixtures/creemPay';
import { SERVER, SKIP_REASON, resetServer } from '../fixtures/serverClock';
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

test('guest buys the pass: consent by keyboard, fake Creem page, webhook grants, reload keeps it active', async ({ page }) => {
  await page.goto('/pass/');
  await expect(page.getByRole('heading', { level: 1, name: 'Новорічний пас' })).toBeVisible();
  // AC-53: perks split into «Доступно одразу» / «З 31.12»; FAQ says 30 days.
  await expect(page.getByText('Доступно одразу').first()).toBeVisible();
  await expect(page.getByText('З 31.12').first()).toBeVisible();
  await expect(page.getByText(/30 днів/).first()).toBeAttached();
  await shot(page, '01-pass-before-payment-full');

  const email = page.getByRole('textbox', { name: 'Email' });
  await email.fill('buyer@example.com');
  const pay = page.locator('[data-action="pay"], button[aria-disabled="true"]', { hasText: /Оформити пас/ }).first();
  // No consent yet: the button is aria-disabled, nothing happens on Enter.
  await expect(pay).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('[data-row="consent"]')).toBeVisible();
  await page.locator('[data-row="consent"]').scrollIntoViewIfNeeded();
  await shot(page, '02-consent-form', false);
  const axeForm = await runAxe(page);
  expect(axeForm, JSON.stringify(axeForm.map((v) => v.id))).toEqual([]);

  await email.focus();
  await consentAndPay(page);
  await payOnFake(page);

  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 60_000 });
  await shot(page, '03-paid-state');
  await page.reload();
  await expect(page.getByText(/Твій пас уже діє|Пас активний/).first()).toBeVisible({ timeout: 20_000 });
  const session = await (await page.request.get(`${SERVER}/api/auth/get-session`)).json();
  expect((session as { value: { hasPass: boolean } }).value.hasPass).toBe(true);
});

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

  await page.goto('/pass/');
  await expect(page.locator('[data-row="consent"]')).toBeVisible();
  await page.locator('[data-consent="age18"]').focus();
  await consentAndPay(page);
  await payOnFake(page);
  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 60_000 });

  await page.goto('/account/');
  await expect(page.locator('[data-block="pass-plaque"]')).toHaveAttribute('data-pass', 'active', { timeout: 20_000 });

  const tx = (await (await request.get(`${FAKE}/v1/transactions/search?page_size=5`, { headers: { 'x-api-key': API_KEY } })).json()) as { items: { id: string }[] };
  expect(tx.items.length).toBe(1);
  await fakeControl(request, '/refund-dashboard', { transactionId: tx.items[0]?.id });
  await expect
    .poll(async () => ((await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { passRefund?: { status: string } } }).value.passRefund?.status, { timeout: 30_000 })
    .toBe('refunded');

  await page.goto('/account/');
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
