/**
 * SPEC-17 W49 · AC-55 (browser): guest purchase on the PRELAUNCH build against the server and the fake Creem.
 * The prelaunch export (`pnpm build:prelaunch`, `out-prelaunch`) is served on the worktree web port with `/api/*` proxied to the
 * server: `T2F_SERVE_DIR=out-prelaunch node server/scripts/serve-int.mjs` (the same origin as `time2fest.com/api` in production).
 * Needs `T2F_E2E_SERVER` and `T2F_FAKE_CREEM_URL`. Optional: `P18_W`/`P18_H`, `P18_SHOTS`.
 */
import { runAxe } from '../fixtures/axe';
import { FAKE, consentAndPay, payOnFake, setupPayments, shot } from '../fixtures/creemPay';
import { SERVER, SKIP_REASON, resetServer } from '../fixtures/serverClock';
import { expect, test } from '@playwright/test';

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

test('prelaunch: guest pays on the fake Creem page, returns, the pass is paid and stays active after a reload', async ({ page }) => {
  await page.goto('/uk/pass/');
  await expect(page.getByRole('heading', { level: 1, name: 'Новорічний пас' })).toBeVisible();
  await expect(page.getByText('Доступно одразу').first()).toBeVisible();
  await expect(page.getByText('З 31.12').first()).toBeVisible();
  await shot(page, '05-prelaunch-pass-before-payment-full');

  // No sign-in in the prelaunch build: no Google button, no "Увійти".
  await expect(page.getByRole('button', { name: 'Оформити з Google' })).toHaveCount(0);
  const email = page.getByRole('textbox', { name: 'Email' });
  await email.fill('buyer@example.com');
  await page.locator('[data-row="consent"]').scrollIntoViewIfNeeded();
  await shot(page, '06-prelaunch-consent-form', false);
  const axe = await runAxe(page);
  expect(axe, JSON.stringify(axe.map((v) => v.id))).toEqual([]);

  await email.focus();
  await consentAndPay(page);
  // The prelaunch page only knows the build's price version; when the server's differs the first press ends in «Ціну оновлено»
  // (AC-51) and the second goes through with the version read from the server.
  const changed = page.locator('[data-row="price-changed"]');
  await Promise.race([page.waitForURL(/\/pay\//, { timeout: 15_000 }), changed.waitFor({ timeout: 15_000 })]).catch(() => undefined);
  if (await changed.isVisible()) {
    await shot(page, '08-prelaunch-price-changed', false);
    await page.locator('[data-action="pay"]').press('Enter');
  }
  await payOnFake(page);
  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 60_000 });
  await shot(page, '07-prelaunch-paid-state');

  await page.reload();
  await expect(page.getByText(/Твій пас уже діє|Пас активний/).first()).toBeVisible({ timeout: 20_000 });
  const session = (await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { hasPass: boolean } };
  expect(session.value.hasPass).toBe(true);
});
