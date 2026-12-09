/**
 * SPEC-19 W35 · AC-8 (browser): two browser contexts of ONE account on the integration build. markRead in one reaches the other
 * within 3 s; an item created through the `notif-create` door appears live in both. `pay`/`account` items are not switchable
 * (the «Фінансові» row is locked). Needs `T2F_E2E_SERVER`; serial (`server-clock` project).
 */
import { makeSignedInAccount, uniqEmail } from '../fixtures/cardSignIn';
import { SERVER, SKIP_REASON, resetServer } from '../fixtures/serverClock';
import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.skip(!SERVER, SKIP_REASON);

/** Resolves once the page's realtime socket has subscribed to its personal `notif:` channel (an item made earlier would be missed). */
function notifSubscribed(page: Page) {
  const seen = new Promise<void>((resolve) => {
    page.on('websocket', (ws) =>
      ws.on('framesent', (f) => {
        if (String(f.payload).includes('"channel":"notif:')) setTimeout(resolve, 2_000);
      }),
    );
  });
  return seen;
}

test.afterEach(async ({ request }) => {
  await resetServer(request);
});

test('two contexts of one account: door-created item appears live, read in one is read in the other within 3 s', async ({ browser, request, baseURL }) => {
  const origin = new URL(baseURL as string).origin;
  const email = uniqEmail('notif');
  const a = await browser.newContext({ baseURL: origin, timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
  const pa = await a.newPage();
  const subA = notifSubscribed(pa);
  await makeSignedInAccount(pa, request, origin, email, 'Олена');
  const cookies = await a.cookies();
  const b = await browser.newContext({ baseURL: origin, timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
  await b.addCookies(cookies);
  const pb = await b.newPage();
  const subB = notifSubscribed(pb);
  await pa.goto('/uk/');
  await pb.goto('/uk/');
  const bell = (p: typeof pa) => p.locator('[data-header-mine] button').first();
  await bell(pa).click();
  await bell(pb).click();
  const dialogA = pa.getByRole('dialog', { name: 'Сповіщення' });
  const dialogB = pb.getByRole('dialog', { name: 'Сповіщення' });
  await expect(dialogA).toBeVisible();
  await expect(dialogB).toBeVisible();

  await Promise.all([subA, subB]);
  // Door-created item appears live in both open windows (no reload).
  const made = await pa.request.post(`${SERVER}/api/_test/notif-create`, {
    data: { kind: 'pay', key: 'pay:2026-27:o-live:paid', params: { change: 'paid', orderId: 'o-live' }, href: '/pass/' },
  });
  expect(made.ok(), await made.text()).toBe(true);
  await expect(dialogA).toContainText('Оплату зараховано, пас активний', { timeout: 10_000 });
  await expect(dialogB).toContainText('Оплату зараховано, пас активний', { timeout: 10_000 });

  // markRead in A (the item is clicked) -> B updates within 3 s: the unread badge of B's bell clears.
  const unreadB = () => pb.evaluate(() => document.querySelector('[data-header-mine] button')?.getAttribute('aria-label') ?? '');
  const before = await unreadB();
  await dialogA.getByText('Оплату зараховано, пас активний').first().click();
  await expect.poll(unreadB, { timeout: 3_000 }).not.toBe(before);
  await a.close();
  await b.close();
});
