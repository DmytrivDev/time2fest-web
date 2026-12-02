/**
 * SPEC-19 W36 + AW8: screenshot set for the owner (1440 and 390, uk). Not a regression test: it only runs when `T2F_SHOT_DIR` is set.
 *   T2F_SHOT_BUILD=prelaunch (default): the PRELAUNCH export served by `serve-int` (`T2F_SERVE_DIR=out-prelaunch`):
 *     a signed-out card, b code step, c card after sign-in, d `/pass/?order=` after a paid order, f settings with the locked row.
 *   T2F_SHOT_BUILD=int: the integration (full-site) build: e the bell with financial items, account setup and a live reminder, f settings.
 * Run once per width with `P18_W=1440|390`. Needs `T2F_E2E_SERVER`, `T2F_FAKE_CREEM_URL`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { payFromCard, waitForNotif, signInCard, signInInCard, trackOrderId, makeSignedInAccount, uniqEmail } from '../fixtures/cardSignIn';
import { API_KEY, FAKE, fakeControl, payOnFake, setupPayments } from '../fixtures/creemPay';
import { SERVER, SKIP_REASON, resetServer } from '../fixtures/serverClock';
import { expect, test, type Page } from '@playwright/test';

const DIR = process.env.T2F_SHOT_DIR;
const BUILD = process.env.T2F_SHOT_BUILD ?? 'prelaunch';
const W = Number(process.env.P18_W ?? 1440);
const P = BUILD === 'prelaunch' ? '/uk' : '';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA', viewport: { width: W, height: Number(process.env.P18_H ?? (W < 700 ? 844 : 900)) } });
test.describe.configure({ mode: 'serial', timeout: 240_000 });
test.skip(!SERVER || !FAKE || !DIR, SKIP_REASON);

test.beforeEach(async ({ request }) => {
  await setupPayments(request);
});
test.afterEach(async ({ request }) => {
  await resetServer(request);
});

const header = (page: Page) => page.locator('[data-header-mine]');
async function snap(page: Page, name: string, fullPage = false) {
  fs.mkdirSync(DIR as string, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(DIR as string, `${name}-${W}.png`), fullPage });
}
async function hideConsent(page: Page) {
  const necessary = page.getByRole('button', { name: 'Лише необхідні' });
  if (await necessary.isVisible().catch(() => false)) await necessary.click();
}
async function pay(page: Page) {
  await payFromCard(page);
  await payOnFake(page);
}

if (BUILD === 'prelaunch') {
  test('prelaunch shots a-d, f', async ({ page, request }) => {
    const email = uniqEmail('shot');
    const orderId = trackOrderId(page);
    await page.goto(`${P}/pass/`);
    await expect(signInCard(page)).toBeVisible({ timeout: 20_000 });
    await hideConsent(page);
    await signInCard(page).scrollIntoViewIfNeeded();
    await snap(page, 'a-pass-signedout');
    await snap(page, 'a-pass-signedout-full', true);
    await signInInCard(page, request, email, async () => {
      await page.getByRole('textbox', { name: 'Код із листа' }).scrollIntoViewIfNeeded();
      await snap(page, 'b-pass-code-step');
    });
    await expect(page.locator('[data-row="consent"]')).toBeVisible({ timeout: 30_000 });
    await page.locator('[data-row="consent"]').scrollIntoViewIfNeeded();
    await snap(page, 'c-pass-signedin');
    await pay(page);
    await expect(page.locator('[data-return-notice="order-paid"]')).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('[data-return-notice="account-setup"]')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('Твій пас уже діє')).toBeVisible({ timeout: 30_000 });
    await snap(page, 'd-pass-paid-strips');
    expect(orderId()).not.toBe('');
    await waitForNotif(page, SERVER, 'account');
    await header(page).locator('button').first().click();
    await page.getByRole('dialog', { name: 'Сповіщення' }).getByRole('button', { name: 'Налаштувати' }).click();
    const fin = page.getByRole('dialog').getByRole('switch', { name: 'Фінансові' });
    await expect(fin).toBeVisible();
    await expect(fin).toBeDisabled();
    await fin.scrollIntoViewIfNeeded();
    await snap(page, 'f-notif-settings-prelaunch');
  });
} else {
  test('int shots e, f: bell with financial items', async ({ page, request, baseURL }) => {
    const origin = new URL(baseURL as string).origin;
    await makeSignedInAccount(page, request, origin, uniqEmail('bell'), null);
    await page.goto(`${P}/pass/`);
    await expect(page.locator('[data-row="consent"]')).toBeVisible({ timeout: 30_000 });
    await pay(page);
    await expect(page.locator('[data-return-notice="account-setup"]')).toBeVisible({ timeout: 60_000 });
    // Real refund from the Creem dashboard -> `refunded` item; `refund-started` and the live reminder through the door.
    const tx = (await (await request.get(`${FAKE}/v1/transactions/search?page_size=5`, { headers: { 'x-api-key': API_KEY } })).json()) as { items: { id: string }[] };
    await fakeControl(request, '/refund-dashboard', { transactionId: tx.items[0]?.id });
    await expect
      .poll(async () => ((await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { passRefund?: { status: string } } }).value.passRefund?.status, { timeout: 30_000 })
      .toBe('refunded');
    const create = async (data: unknown) => {
      const r = await page.request.post(`${SERVER}/api/_test/notif-create`, { data });
      expect(r.ok(), await r.text()).toBe(true);
    };
    await create({ kind: 'pay', key: 'pay:2026-27:o-shot:refund-started', params: { change: 'refund-started', reason: 'mismatch', orderId: 'o-shot' }, href: '/pass/' });
    await create({ kind: 'live', key: 'live:2026-27:evt_madrid_2027', params: { eventId: 'evt_madrid_2027', flagCode: 'ES', midnight: Date.now() + 3_600_000 }, href: '/countries/', flag: 'ES' });
    await page.goto(`${P}/`);
    await hideConsent(page);
    await header(page).locator('button').first().click();
    const dialog = page.getByRole('dialog', { name: 'Сповіщення' });
    await expect(dialog).toContainText('Гроші повернуто', { timeout: 30_000 });
    await expect(dialog).toContainText('Налаштуй акаунт');
    await snap(page, 'e-bell-financial');
    await dialog.getByRole('button', { name: 'Налаштувати' }).click();
    const fin = page.getByRole('dialog').getByRole('switch', { name: 'Фінансові' });
    await expect(fin).toBeVisible();
    await expect(fin).toBeDisabled();
    await fin.scrollIntoViewIfNeeded();
    await snap(page, 'f-settings-full');
  });
}
