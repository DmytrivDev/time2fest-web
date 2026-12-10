/**
 * SPEC-17 W49 · AC-55 + SPEC-19 W34/AW8 (AC-21, 21a, 22, 27, 29, 30, 31, 33, 39): the buyer signs in INSIDE the checkout card
 * of the PRELAUNCH build (e-mail code), pays on the fake Creem page, returns with two strips and the server bell.
 * The prelaunch export (`pnpm build:prelaunch:domain`, `out-prelaunch`) is served on the worktree web port with `/api/*` proxied to the
 * server: `T2F_SERVE_DIR=out-prelaunch node server/scripts/serve-int.mjs`. Needs `T2F_E2E_SERVER` and `T2F_FAKE_CREEM_URL`.
 * Optional: `P18_W`/`P18_H`, `P18_SHOTS`.
 */
import { runAxe } from '../fixtures/axe';
import { cookiesAnswered } from '../fixtures/cookieConsent';
import { makeSignedInAccount, signInCard, signInInCard, payFromCard, trackOrderId, uniqEmail, waitForNotif } from '../fixtures/cardSignIn';
import { FAKE, payOnFake, setupPayments, shot } from '../fixtures/creemPay';
import { SERVER, SKIP_REASON, resetServer } from '../fixtures/serverClock';
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Bell title of the «set up your profile» notification, read from the catalog (not hard-coded). The prelaunch site shows
 * its own wording: `prelaunch.overrides.notif…` over the full site's `notif…`.
 */
const SETUP_BELL_TITLE = (
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'messages', 'uk.json'), 'utf8')) as {
    prelaunch: { overrides: { notif: { items: { account: { setup: { title: string } } } } } };
  }
).prelaunch.overrides.notif.items.account.setup.title;

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
// Згоду на cookies дано заздалегідь (плашку перевіряє окремий тест у prelaunch-account): вона не перекриває кнопки внизу.
test.beforeEach(async ({ page }) => {
  await cookiesAnswered(page);
});
if (process.env.P18_W) test.use({ viewport: { width: Number(process.env.P18_W), height: Number(process.env.P18_H ?? 900) } });
test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(!SERVER || !FAKE, SKIP_REASON);

test.beforeEach(async ({ request }) => {
  await setupPayments(request);
});
test.afterEach(async ({ request }) => {
  await resetServer(request);
});

const header = (page: Page) => page.locator('[data-header-mine]');

test('prelaunch: signed-out card signs in by code, pays on the fake Creem page, returns with two strips and the bell items', async ({ page, request }) => {
  const email = uniqEmail('pre');
  const orderId = trackOrderId(page);
  await page.goto('/uk/pass/');
  await expect(page.getByRole('heading', { level: 1, name: 'Новорічний пас' })).toBeVisible();
  await expect(page.getByText('Доступно одразу').first()).toBeVisible();
  await expect(page.getByText('З 31.12').first()).toBeVisible();

  // AC-21: signed out = Google + e-mail, no consents, no pay button, no guest e-mail form.
  const card = signInCard(page);
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card.getByRole('button', { name: /Google/ })).toBeVisible();
  await expect(card.getByRole('textbox', { name: 'Email' })).toBeVisible();
  await expect(page.locator('[data-row="consent"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Оформити пас/ })).toHaveCount(0);
  await shot(page, '05-prelaunch-pass-signed-out', false);
  const axe = await runAxe(page);
  expect(axe, JSON.stringify(axe.map((v) => v.id))).toEqual([]);

  // AC-21a: the code step in the card, then consents + pay without a reload (AC-30: the header shows the account).
  await signInInCard(page, request, email, async () => {
    await shot(page, '06-prelaunch-code-step', false);
  });
  await expect(page.locator('[data-row="consent"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /Оформити пас/ })).toBeVisible();
  await expect(header(page).locator('a[data-header-account]')).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/uk\/pass\/$/);
  await page.locator('[data-row="consent"]').scrollIntoViewIfNeeded();
  await shot(page, '07-prelaunch-signed-in-card', false);

  await payFromCard(page);
  await payOnFake(page);
  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 60_000 });
  const setup = page.locator('[data-return-notice="account-setup"]');
  await expect(setup).toBeVisible({ timeout: 30_000 });
  await expect(setup).toContainText('Налаштуй акаунт');
  await shot(page, '08-prelaunch-paid-two-strips', false);

  // AC-39: the server bell carries both items (pay + account), settings «Фінансові» is on and locked.
  await waitForNotif(page, SERVER, 'account');
  await header(page).locator('button').first().click();
  const dialog = page.getByRole('dialog', { name: 'Сповіщення' });
  await expect(dialog).toContainText('Оплату зараховано, пас активний', { timeout: 30_000 });
  await expect(dialog).toContainText(SETUP_BELL_TITLE);
  await dialog.getByRole('button', { name: 'Налаштувати' }).click();
  const fin = page.getByRole('dialog').getByRole('switch', { name: 'Фінансові' });
  await expect(fin).toHaveAttribute('aria-checked', 'true');
  await expect(fin).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  // AC-29: the strip action opens the nick + flag step on /signup/.
  await setup.getByRole('button', { name: 'Налаштувати' }).click();
  await expect(page).toHaveURL(/\/uk\/signup\/$/, { timeout: 20_000 });

  // AC-31: closed strip stays closed on the same order; the bell item remains.
  await page.goto(`/uk/pass/?order=${orderId()}`);
  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 30_000 });
  await page.locator('[data-return-notice="account-setup"]').getByRole('button', { name: 'Закрити' }).click();
  await expect(page.locator('[data-return-notice="account-setup"]')).toHaveCount(0);
  await page.goto(`/uk/pass/?order=${orderId()}`);
  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-return-notice="account-setup"]')).toHaveCount(0);
  await header(page).locator('button').first().click();
  await expect(page.getByRole('dialog', { name: 'Сповіщення' })).toContainText(SETUP_BELL_TITLE);

  // The pass stays active after a reload.
  await page.goto('/uk/pass/');
  await expect(page.getByText(/Твій пас уже діє|Пас активний/).first()).toBeVisible({ timeout: 20_000 });
  const session = (await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { hasPass: boolean } };
  expect(session.value.hasPass).toBe(true);
});

test('prelaunch: an account with a nick pays and sees only the paid strip (AC-31)', async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL as string).origin;
  await makeSignedInAccount(page, request, origin, uniqEmail('nick'), 'Олена');
  await page.goto('/uk/pass/');
  await expect(page.locator('[data-row="consent"]')).toBeVisible({ timeout: 30_000 });
  await expect(signInCard(page)).toHaveCount(0);
  await payFromCard(page);
  await payOnFake(page);
  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-return-notice="account-setup"]')).toHaveCount(0);
  // Package 4.23 (owner, live site): the bell gets the unread badge on its own — no reload and no focus/visibility event
  // (`waitForNotif` dispatches those, so the badge is checked before it).
  const badge = header(page).locator('[data-bell-badge]');
  await expect(badge).toHaveText('1', { timeout: 20_000 });
  await waitForNotif(page, SERVER, 'pay');
  await header(page).locator('button').first().click();
  const dialog = page.getByRole('dialog', { name: 'Сповіщення' });
  await expect(dialog).toContainText('Оплату зараховано, пас активний', { timeout: 30_000 });
  await expect(dialog).not.toContainText(SETUP_BELL_TITLE);
  // Read → the badge is gone (and stays gone after a reload: the read state is on the server).
  await dialog.getByRole('button', { name: 'Прочитати все' }).click();
  await expect(badge).toHaveCount(0);
  await page.reload();
  await expect(header(page).locator('button').first()).toBeVisible();
  await expect(header(page).locator('[data-bell-badge]')).toHaveCount(0, { timeout: 10_000 });
});

// SPEC-25 AC-47 (with AC-37, AC-41): the pass bought on the prelaunch site from `/pass/`, `/uk/pass/`, `/es/pass/`, `/fr/pass/` goes
// start -> fake Creem -> return -> consent letter in the language of the page, as on the base branch. The start body names the
// language, the return page keeps it, the letter (shared Mailpit, found by the buyer's unique address) has the subject word of
// that language (`server/src/mail/templates/passPurchaseConsent.ts`, `SUBJECT_WORD` of `payments-consent-mail.int.test.ts`).
type L = 'en' | 'uk' | 'es' | 'fr';
const LANGS = (process.env.T2F_I18N_LOCALES ?? 'en,uk,es,fr').split(',').map((l) => l.trim()).filter((l): l is L => ['en', 'uk', 'es', 'fr'].includes(l));
const pfx = (l: L) => (l === 'en' ? '' : `/${l}`);
const SUBJECT_WORD: Record<L, string> = { uk: 'Новорічний пас', en: 'New Year Pass', es: 'Pase de Año Nuevo', fr: 'Pass Nouvel An' };
const MAILPIT = 'http://127.0.0.1:8025';

for (const l of LANGS) {
  test(`prelaunch ${pfx(l)}/pass/: start locale ${l}, return on ${pfx(l)}/pass/?order=, consent letter in ${l} (AC-47)`, async ({ page, request, baseURL }) => {
    const origin = new URL(baseURL as string).origin;
    const email = uniqEmail(`pl${l}`);
    await makeSignedInAccount(page, request, origin, email, 'Olena');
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
    expect(starts[starts.length - 1]?.locale).toBe(l);
    await expect.poll(() => returns.length, { timeout: 30_000 }).toBeGreaterThan(0);
    expect(returns[0]).toBe(`${pfx(l)}/pass/`);
    await expect(page.locator('html')).toHaveAttribute('lang', l);
    await expect
      .poll(async () => ((await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { hasPass: boolean } }).value.hasPass, { timeout: 60_000 })
      .toBe(true);
    // The consent letter: fake SMTP side = the shared Mailpit the test server sends to.
    await expect
      .poll(
        async () => {
          const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}&limit=20`);
          if (!res.ok()) return [];
          const body = (await res.json()) as { messages?: { Subject: string }[] | null };
          return (body.messages ?? []).map((m) => m.Subject);
        },
        { timeout: 60_000, message: `a letter to the buyer with «${SUBJECT_WORD[l]}» in the subject` },
      )
      .toEqual(expect.arrayContaining([expect.stringContaining(SUBJECT_WORD[l])]));
  });
}
