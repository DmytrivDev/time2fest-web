/**
 * SPEC-15 · AC-44, AC-45, NFR-9 (browser). Integration build + worktree server (`node server/scripts/stack.mjs serve`),
 * `T2F_E2E_SERVER` set; serial (`server-clock` project: it moves the one shared server clock).
 * Chat routes are faulted by Playwright interception (no door faults routes); rooms are seeded through `chat-seed`.
 * The video is the YouTube stub (no sound).
 */
import type { Page } from '@playwright/test';
import { SERVER, SKIP_REASON, resetServer, setDoorClock } from '../fixtures/serverClock';
import { runAxe } from '../fixtures/axe';
import { waitForTimeApi } from '../fixtures/time';
import { expect, test } from '../fixtures/youtube-stub';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(!SERVER, SKIP_REASON);

const LIVE_AT = Date.parse('2027-01-01T01:50:00+02:00');
const UNAVAILABLE = 'Чат тимчасово недоступний, повернемося за хвилину';
const NOT_SENT = /Не надіслано/;
const COUNTRY = '/country/velyka-brytaniia/';

const field = (page: Page) => page.getByRole('textbox', { name: /Повідомлення в чат/ });
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

test.afterEach(async ({ request }, testInfo) => {
  testInfo.setTimeout(testInfo.timeout + 60_000);
  await resetServer(request);
});

async function post(page: Page, path: string, data: unknown) {
  const res = await page.request.post(`${SERVER}${path}`, { data });
  expect(res.ok(), `${path} ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()) as { value?: unknown };
}

async function openAt(page: Page, path = '/') {
  await setDoorClock(page.request, { at: LIVE_AT, speed: 1, frozen: false });
  await page.goto(path);
  await waitForTimeApi(page);
  if (isPhone(page)) {
    const expand = page.getByRole('button', { name: /^Розгорнути чат/ });
    if (await expand.count()) await expand.first().click();
  }
}

test('AC-44: chat routes down + closed socket -> video plays, countdown runs, chat shows "unavailable"; release -> ok', async ({ page, ytStub }) => {
  await page.route('**/api/chat/**', (route) => (route.request().url().includes('/history') ? route.fulfill({ status: 503, body: '{}' }) : route.abort()));
  await openAt(page, COUNTRY);
  await ytStub.waitForPlayer();
  await expect(page.getByText(UNAVAILABLE).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-player-host] iframe').first()).toBeVisible();
  const timer = page.locator('[data-caption-timer]:visible').first();
  await expect(timer).toBeVisible();
  const before = await timer.textContent();
  await expect.poll(async () => timer.textContent(), { timeout: 10_000 }).not.toBe(before);

  await page.unroute('**/api/chat/**');
  await expect(page.getByText(UNAVAILABLE)).toBeHidden({ timeout: 30_000 });
});

test('AC-45: door site chat:false -> unavailable on home and on the country page without reload; open again -> ok', async ({ page, request }) => {
  await openAt(page, '/');
  await expect(page.getByRole('log').first()).toBeVisible();
  await post(page, '/api/_test/site', { action: 'switch', key: 'chat', value: false, mode: 'manual' });
  await expect(page.getByText(UNAVAILABLE).first()).toBeVisible({ timeout: 30_000 });
  await page.goto(COUNTRY);
  await waitForTimeApi(page);
  await expect(page.getByText(UNAVAILABLE).first()).toBeVisible({ timeout: 30_000 });
  await post(page, '/api/_test/site', { action: 'switch', key: 'chat', value: true, mode: 'manual' });
  await expect(page.getByText(UNAVAILABLE)).toBeHidden({ timeout: 30_000 });
  void request;
});

test('AC-45: "room-forbidden" from the server -> "not sent", the text stays in the composer', async ({ page }) => {
  await openAt(page, '/');
  await page.route('**/api/chat/send', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ ok: false, error: { code: 'forbidden', reason: 'room-forbidden' } }) }),
  );
  await field(page).fill('Привіт зі шостої кімнати');
  await page.getByRole('button', { name: /^Надіслати/ }).click();
  // First own message: the nick dialog (the guest has no nick yet).
  const dialog = page.getByRole('dialog', { name: /Як тебе підписати/ });
  if (await dialog.isVisible().catch(() => false)) {
    await dialog.getByRole('textbox', { name: /Нік/ }).fill('P14Tester');
    await dialog.getByRole('button', { name: 'Готово' }).click();
    await expect(dialog).toBeHidden();
    if (!NOT_SENT.test((await page.locator('body').textContent()) ?? '')) await page.getByRole('button', { name: /^Надіслати/ }).click();
  }
  await expect(page.getByText(NOT_SENT).first()).toBeVisible({ timeout: 15_000 });
  await expect(field(page)).toHaveValue('Привіт зі шостої кімнати');
});

test('NFR-9: axe clean with announcement and time-pending rows; the log is polite, one announcement per 30 s', async ({ page }) => {
  await openAt(page, '/');
  const at = LIVE_AT - 60_000;
  await post(page, '/api/_test/chat/seed', {
    room: 'world',
    messages: [
      { text: 'Привіт усім!', nick: 'Аміра', flagCode: 'CA', createdAt: at - 20_000 },
      { system: { kind: 'announcement', text: 'Дякуємо, що зустрічаєте Новий рік разом із нами!' }, createdAt: at - 10_000, id: 'ann:e2e' },
      { system: { kind: 'time-pending', eventId: 'evt_suva_2027' }, createdAt: at - 5_000, id: 'tp:e2e' },
    ],
  });
  await post(page, '/api/_test/chat/flush', {});
  await page.reload();
  await waitForTimeApi(page);
  if (isPhone(page)) await page.getByRole('button', { name: /^Розгорнути чат/ }).first().click();
  const log = page.getByRole('log').first();
  await expect(log.locator('[data-system="announcement"]')).toBeVisible({ timeout: 30_000 });
  await expect(log.locator('[data-system="time-pending"]')).toContainText('час уточнюється');
  await expect(log).toHaveAttribute('aria-live', 'polite');

  const violations = await runAxe(page);
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);

  // At most one polite "new messages" announcement per 30 s: pause the feed, then two bursts a few seconds apart.
  await page.evaluate(() => {
    const w = window as unknown as { __said: string[] };
    w.__said = [];
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[role="status"]')) {
        const text = (el.textContent ?? '').trim();
        if (/^Нові повідомлення \d+/.test(text) && w.__said[w.__said.length - 1] !== text) w.__said.push(text);
      }
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  });
  await page.getByRole('button', { name: 'Пауза чату' }).first().click();
  for (let burst = 0; burst < 2; burst++) {
    await post(page, '/api/_test/chat/seed', {
      room: 'world',
      messages: Array.from({ length: 5 }, (_, i) => ({ text: `Повідомлення ${burst}-${i}`, nick: 'Karim', flagCode: 'EG' })),
    });
    await post(page, '/api/_test/chat/flush', {});
    await page.waitForTimeout(2_000);
  }
  const said = await page.evaluate(() => (window as unknown as { __said: string[] }).__said);
  expect(said.length).toBeLessThanOrEqual(1);
});
