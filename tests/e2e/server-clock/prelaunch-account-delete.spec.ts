/**
 * Account self-deletion and «Download my data» on the PRELAUNCH build (SPEC-20 part, pulled forward 2026-12-04), the owner's
 * goal: sign in → buy the pass on the fake Creem page → delete the account → signed out on the home page → the SAME email
 * signs up again and buys again. Plus the error texts per reason (no «check your connection» unless it is the network) and
 * the export file.
 * Served like `prelaunch-pass.spec.ts`: `T2F_SERVE_DIR=out-prelaunch node server/scripts/serve-int.mjs`; needs `T2F_E2E_SERVER`
 * and `T2F_FAKE_CREEM_URL`. `AD_SHOTS=<dir>` writes the screenshots (390 and 1440).
 */
import fs from 'node:fs';
import path from 'node:path';
import { cookiesAnswered } from '../fixtures/cookieConsent';
import { makeSignedInAccount, payFromCard, signInCard, signInInCard, uniqEmail } from '../fixtures/cardSignIn';
import { FAKE, payOnFake, setupPayments } from '../fixtures/creemPay';
import { SERVER, SKIP_REASON, resetServer } from '../fixtures/serverClock';
import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
test.describe.configure({ mode: 'serial', timeout: 240_000 });
test.skip(!SERVER || !FAKE, SKIP_REASON);

test.beforeEach(async ({ page, request }) => {
  await cookiesAnswered(page);
  await setupPayments(request);
});
test.afterEach(async ({ request }) => {
  await resetServer(request);
});

const SHOTS = process.env.AD_SHOTS;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const w = page.viewportSize()?.width ?? 0;
  const box = page.locator('section#data');
  await box.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, `${name}-${w}.png`) });
}

const header = (page: Page) => page.locator('[data-header-mine]');
const data = (page: Page) => page.locator('section#data');

async function buyPass(page: Page, request: Parameters<typeof signInInCard>[1], email: string) {
  await page.goto('/uk/pass/');
  await signInInCard(page, request, email);
  await expect(page.locator('[data-row="consent"]')).toBeVisible({ timeout: 30_000 });
  await payFromCard(page);
  await payOnFake(page);
  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 60_000 });
}

async function openDelete(page: Page) {
  await page.goto('/uk/account/');
  await expect(data(page)).toBeVisible({ timeout: 20_000 });
  await data(page).getByRole('button', { name: 'Видалити', exact: true }).click();
  await expect(data(page).getByRole('button', { name: 'Так, видалити назавжди' })).toBeVisible();
}

test('buy the pass → delete the account → signed out at home → the same email signs up and buys again', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = uniqEmail('del');
  await buyPass(page, request, email);
  const before = (await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { user: { id: string } | null; hasPass: boolean } };
  expect(before.value.user).not.toBeNull();

  await openDelete(page);
  await expect(data(page)).toContainText(email);
  const answer = page.waitForResponse((r) => r.url().endsWith('/api/me/delete'));
  await data(page).getByRole('button', { name: 'Так, видалити назавжди' }).click();
  expect((await answer).status()).toBe(200);
  const done = data(page).getByTestId('account-deleted');
  await expect(done).toContainText('Акаунт видалено. Вхід закрито на всіх пристроях.');
  await shot(page, 'deleted');

  await expect(page).toHaveURL(/\/uk\/$/, { timeout: 10_000 });
  await expect(header(page).getByRole('link', { name: 'Увійти' })).toBeVisible({ timeout: 20_000 });
  const after = (await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { user: unknown; hasPass: boolean } };
  expect(after.value.user).toBeNull();
  expect(after.value.hasPass).toBe(false);

  // The same email: signed out card, sign-up by code, pay again.
  await page.goto('/uk/pass/');
  await expect(signInCard(page)).toBeVisible({ timeout: 20_000 });
  await buyPass(page, request, email);
  const again = (await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { user: { id: string } | null; hasPass: boolean } };
  expect(again.value.user?.id).toBeTruthy();
  expect(again.value.user?.id).not.toBe(before.value.user?.id);
  expect(again.value.hasPass).toBe(true);
});

for (const width of [390, 1440]) {
  test(`error texts by reason, spacing, the export file and the delete confirmation at ${width}`, async ({ page, request, baseURL }) => {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    const origin = new URL(baseURL as string).origin;
    await makeSignedInAccount(page, request, origin, uniqEmail(`dele${width}`), `Del${width}`);

    // «Download my data»: the file is the export (format, profile with the nick).
    await page.goto('/uk/account/');
    await expect(data(page)).toBeVisible({ timeout: 20_000 });
    const download = page.waitForEvent('download');
    await data(page).getByRole('button', { name: 'Завантажити' }).click();
    const file = await download;
    const body = JSON.parse(fs.readFileSync((await file.path()) as string, 'utf8')) as { format: string; data: { profile: { nick: string } } };
    expect(body.format).toBe('time2fest-export-1');
    expect(body.data.profile.nick).toBe(`Del${width}`);
    // A refused export says why.
    await page.route('**/api/me/export', (r) => r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ ok: false, error: { code: 'rate_limited' } }) }));
    await data(page).getByRole('button', { name: 'Завантажити' }).click();
    await expect(data(page).getByTestId('download-error')).toHaveText('Забагато завантажень. Спробуй ще раз за кілька хвилин.');
    await page.unroute('**/api/me/export');

    // The server could not finish: a real reason, not «check your connection»; a gap above the line.
    await openDelete(page);
    await page.route('**/api/me/delete', (r) =>
      r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: { code: 'unavailable', reason: 'erase-failed' } }) }),
    );
    await data(page).getByRole('button', { name: 'Так, видалити назавжди' }).click();
    const err = data(page).getByTestId('delete-error');
    await expect(err).toHaveText('Не вдалося видалити акаунт — дані не змінено. Спробуй ще раз трохи згодом або напиши на support@time2fest.com.');
    await expect(err).not.toContainText('зв’язок');
    // 12 px in the design; the proportional layout scales it on a phone (≈11.3 px at 390).
    expect(parseFloat(await err.evaluate((e) => getComputedStyle(e).marginTop))).toBeGreaterThanOrEqual(10);
    await shot(page, 'error-failed');

    // Session gone.
    await page.unroute('**/api/me/delete');
    await page.route('**/api/me/delete', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ ok: false, error: { code: 'unauthorized' } }) }));
    await data(page).getByRole('button', { name: 'Так, видалити назавжди' }).click();
    await expect(err).toHaveText('Сесія завершилась. Увійди знову, щоб видалити акаунт.');

    // Only a real network failure speaks of the connection.
    await page.unroute('**/api/me/delete');
    await page.route('**/api/me/delete', (r) => r.abort('internetdisconnected'));
    await data(page).getByRole('button', { name: 'Так, видалити назавжди' }).click();
    await expect(err).toHaveText('Немає зв’язку з сервером — перевір інтернет і спробуй ще раз.');
    await shot(page, 'error-network');
    await page.unroute('**/api/me/delete');

    // The real deletion: the confirmation, then home signed out.
    await data(page).getByRole('button', { name: 'Так, видалити назавжди' }).click();
    await expect(data(page).getByTestId('account-deleted')).toBeVisible();
    await expect(err).toHaveCount(0);
    await shot(page, 'deleted');
    await expect(page).toHaveURL(/\/uk\/$/, { timeout: 10_000 });
  });
}
