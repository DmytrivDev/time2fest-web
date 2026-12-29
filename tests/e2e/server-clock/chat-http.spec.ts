/**
 * SPEC-15 · AC-44, AC-45, NFR-9 (browser). Integration build + worktree server (`node server/scripts/stack.mjs serve`),
 * `T2F_E2E_SERVER` set; serial (`server-clock` project: it moves the one shared server clock).
 * Chat routes are faulted by Playwright interception (no door faults routes); rooms are seeded through `chat-seed`.
 * `room-forbidden` is the real server rule (P14b): five rooms written over http from the page, the sixth from the UI.
 * The video is the YouTube stub (no sound).
 */
import type { Page } from '@playwright/test';
import { SERVER, SKIP_REASON, resetServer, setDoorClock } from '../fixtures/serverClock';
import { runAxe } from '../fixtures/axe';
import { waitForTimeApi } from '../fixtures/time';
import { expect, test } from '../fixtures/youtube-stub';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
// Phone/desktop runs of the SPEC-16 cases below: `P16_W=390 P16_H=844` (default: the project's 1520 x 900).
if (process.env.P16_W) test.use({ viewport: { width: Number(process.env.P16_W), height: Number(process.env.P16_H ?? 900) } });
test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(!SERVER, SKIP_REASON);

const LIVE_AT = Date.parse('2027-01-01T01:50:00+02:00');
const UNAVAILABLE = 'Чат тимчасово недоступний, повернемося за хвилину';
const NOT_SENT = /Не надіслано/;
const COUNTRY = '/uk/country/united-kingdom/';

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

async function openAt(page: Page, path = '/uk/') {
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
  // `/api/_test/reset` keeps the site switches: a failure below must not leave the chat off for the next tests.
  try {
    await ac45ChatSwitch(page);
  } finally {
    await request.post(`${SERVER}/api/_test/site`, { data: { action: 'switch', key: 'chat', value: true, mode: 'manual' } });
  }
});

async function ac45ChatSwitch(page: Page): Promise<void> {
  await openAt(page, '/uk/');
  // The first history read of a cold dev server can take longer than the default 5 s.
  await expect(page.getByRole('log').first()).toBeVisible({ timeout: 30_000 });
  await post(page, '/api/_test/site', { action: 'switch', key: 'chat', value: false, mode: 'manual' });
  await expect(page.getByText(UNAVAILABLE).first()).toBeVisible({ timeout: 30_000 });
  await page.goto(COUNTRY);
  await waitForTimeApi(page);
  // Phone: the chat of a new page starts collapsed, the state shows once it is expanded (as in `openAt`).
  if (isPhone(page)) {
    const expand = page.getByRole('button', { name: /^Розгорнути чат/ });
    if (await expand.count()) await expand.first().click();
  }
  await expect(page.getByText(UNAVAILABLE).first()).toBeVisible({ timeout: 30_000 });
  await post(page, '/api/_test/site', { action: 'switch', key: 'chat', value: true, mode: 'manual' });
  await expect(page.getByText(UNAVAILABLE)).toBeHidden({ timeout: 30_000 });
}

test('AC-45: "room-forbidden" from the server (sixth room in 10 min) -> "not sent", the text stays in the composer', async ({ page }) => {
  await openAt(page, '/uk/');
  // The page's own guest gets a nick and writes to five country rooms over http (same cookies and origin as the UI),
  // 2.1 s apart (the server's 2 s interval between two sends of one subject).
  const answers = await page.evaluate(async () => {
    const json = async (url: string, method: string, body: unknown) => {
      const r = await fetch(url, { method, credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      return { status: r.status, body: (await r.json().catch(() => null)) as { ok?: boolean; error?: { reason?: string } } | null };
    };
    const out = [await json('/api/me/profile', 'PATCH', { nick: `P14b${Date.now().toString(36).slice(-6)}`, flagCode: 'UA' })];
    for (const [i, iso] of ['FR', 'DE', 'IT', 'ES', 'PL'].entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, 2_100));
      out.push(await json('/api/chat/send', 'POST', { clientId: `p14b-${iso}-${Date.now()}`, room: `country:${iso}`, text: `Привіт, ${iso}!` }));
    }
    return out;
  });
  expect(answers.map((a) => a.status), JSON.stringify(answers)).toEqual([200, 200, 200, 200, 200, 200]);
  // The sixth room is the world room of the home page. The site keeps the guest's nick locally, so the first own
  // message from the UI still asks for it (same subject, same server limit).
  await page.waitForTimeout(2_100);
  const refused = page.waitForResponse((r) => r.url().includes('/api/chat/send') && r.request().method() === 'POST', { timeout: 60_000 });
  await field(page).fill('Привіт зі шостої кімнати');
  await page.getByRole('button', { name: /^Надіслати/ }).click();
  const dialog = page.getByRole('dialog', { name: /Як тебе підписати/ });
  if (await dialog.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)) {
    await dialog.getByRole('textbox', { name: /Нік/ }).fill('P14bTester');
    await dialog.getByRole('button', { name: 'Готово' }).click();
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(500);
    if (!NOT_SENT.test((await page.locator('body').textContent()) ?? '')) await page.getByRole('button', { name: /^Надіслати/ }).click();
  }
  const res = await refused;
  expect(res.status()).toBe(403);
  expect(await res.json()).toMatchObject({ ok: false, error: { code: 'forbidden', reason: 'room-forbidden' } });
  await expect(page.getByText(NOT_SENT).first()).toBeVisible({ timeout: 15_000 });
  await expect(field(page)).toHaveValue('Привіт зі шостої кімнати');
});

test('NFR-9: axe clean with exactly one announcement row and the time-pending row; the log is polite', async ({ page }) => {
  await openAt(page, '/uk/');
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
  await expect(log.locator('[data-system="announcement"]')).toHaveCount(1);
  await expect(log.locator('[data-system="time-pending"]')).toContainText('час уточнюється');
  await expect(log).toHaveAttribute('aria-live', 'polite');

  const violations = await runAxe(page);
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
});

// The 30 s rule needs live pushes: the bursts reach the page only through the realtime transport, so the test runs on
// an integration build made with `NEXT_PUBLIC_REALTIME_URL` (pass the same variable to the Playwright run). Without
// realtime it would pass with nothing said, so it is skipped rather than weakened (P14b). SPEC-16 AC-3: the site takes
// every channel name from the server (`channels` of the site state), so Centrifugo never closes the socket for an
// unknown channel — no close event over 60 s from the page load.
test('NFR-9: exactly one polite "new messages" announcement for two bursts within 30 s', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_REALTIME_URL, 'needs an integration build made with NEXT_PUBLIC_REALTIME_URL');
  test.setTimeout(240_000);
  const sockets = { opened: 0, closed: 0 };
  page.on('websocket', (ws) => {
    sockets.opened += 1;
    ws.on('close', () => {
      sockets.closed += 1;
    });
  });
  const openedAt = Date.now();
  await openAt(page, '/uk/');
  const log = page.getByRole('log').first();
  await expect(log).toBeVisible({ timeout: 30_000 });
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
  // A full log first: a burst that fits on screen is "seen" while paused and makes no pill.
  await post(page, '/api/_test/chat/seed', {
    room: 'world',
    messages: Array.from({ length: 30 }, (_, i) => ({ text: `Раніше ${i}`, nick: 'Karim', flagCode: 'EG' })),
  });
  await post(page, '/api/_test/chat/flush', {});
  await expect(log.getByText('Раніше 29')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Пауза чату' }).first().click();
  for (let burst = 0; burst < 2; burst++) {
    await post(page, '/api/_test/chat/seed', {
      room: 'world',
      messages: Array.from({ length: 5 }, (_, i) => ({ text: `Повідомлення ${burst}-${i}`, nick: 'Karim', flagCode: 'EG' })),
    });
    await post(page, '/api/_test/chat/flush', {});
    await page.waitForTimeout(2_000);
  }
  // The bursts did arrive (the pill counts them), so an empty list would be a real failure.
  await expect(page.locator('[data-row="new-messages"]').first()).toBeVisible({ timeout: 15_000 });
  const said = await page.evaluate(() => (window as unknown as { __said: string[] }).__said);
  // Exactly one: both bursts arrive within 30 s, the first is announced, the second is held back.
  expect(said).toHaveLength(1);
  // AC-3: the realtime socket opened and stayed open for 60 s from the page load.
  const left = 60_000 - (Date.now() - openedAt);
  if (left > 0) await page.waitForTimeout(left);
  expect(sockets.opened).toBeGreaterThan(0);
  expect(sockets.closed).toBe(0);
});

// ---- SPEC-16 (P16): held state, release, report, translate, skeletons -------------------------------------------------
// The personal channel (`user#<subject>`) needs the realtime build (`NEXT_PUBLIC_REALTIME_URL`), as the NFR-9 test above.
const NEEDS_RT = 'needs an integration build made with NEXT_PUBLIC_REALTIME_URL (personal channel)';
const HELD_TEXT = 'Привіт з перевірки, шановні!';
const SHOTS = process.env.P16_SHOTS ?? 'test-results';
const row = (page: Page, text: string) => page.locator('[data-kind="regular"]', { hasText: text });
const tagOf = (page: Page) => (isPhone(page) ? 'phone390' : 'desktop1440');

/**
 * Sends `text` from the composer as a new guest and makes the message held. The nick check and the new-author verdict
 * use the same AI, so the `review` verdict is armed only after the nick is saved, while the send request is held back.
 */
async function sendHeld(page: Page, text: string, nick: string): Promise<void> {
  let release: () => void = () => {};
  const armed = new Promise<void>((r) => (release = r));
  await page.route('**/api/chat/send', async (route) => {
    await armed;
    await route.continue();
  });
  await field(page).fill(text);
  await page.getByRole('button', { name: /^Надіслати/ }).click();
  const dialog = page.getByRole('dialog', { name: /Як тебе підписати/ });
  await dialog.waitFor({ state: 'visible', timeout: 15_000 });
  await dialog.getByRole('textbox', { name: /Нік/ }).fill(nick);
  const saved = page.waitForResponse((r) => r.url().includes('/api/me/profile') && r.request().method() === 'PATCH' && r.status() === 200);
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await saved;
  await post(page, '/api/_test/chat/ai', { verdict: 'review', next: 1 });
  release();
  await expect(dialog).toBeHidden();
  await page.unroute('**/api/chat/send');
  // The row is shown at once with a local id; the server's id comes with the answer.
  await expect(row(page, text)).toHaveAttribute('data-msg-id', /^(?!local:)/, { timeout: 20_000 });
}

test('AC-16/AC-17: own held message is muted with the held label, controls disabled, delete stays; others never see it; release shows it once', async ({ page, browser }) => {
  test.skip(!process.env.NEXT_PUBLIC_REALTIME_URL, NEEDS_RT);
  await openAt(page, '/uk/');

  await sendHeld(page, HELD_TEXT, 'P16Tester');
  const mine = row(page, HELD_TEXT);
  await expect(mine).toHaveCount(1, { timeout: 20_000 });
  await expect(mine).toHaveAttribute('data-held', 'true');
  await expect(mine.locator('[data-held-label]')).toHaveText(/На перевірці/);
  await expect(mine.locator('[data-msg-delete]')).toBeVisible();
  // No reply / react action is reachable on the own held row (a fresh message has no reaction chips to disable).
  await expect(mine.getByRole('button', { name: /Відповісти|Реакція|Дії з повідомленням/ })).toHaveCount(0);
  await expect(mine.locator('[aria-disabled="false"]')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/held-${tagOf(page)}.png` });
  const violations = await runAxe(page);
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);

  // Another visitor (own context) does not see it.
  const other = await browser.newContext({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA', viewport: page.viewportSize() ?? undefined, baseURL: test.info().project.use.baseURL });
  const op = await other.newPage();
  await op.goto('/uk/');
  await waitForTimeApi(op);
  if (isPhone(op)) {
    const expand = op.getByRole('button', { name: /^Розгорнути чат/ });
    if (await expand.count()) await expand.first().click();
  }
  await expect(op.getByRole('log').first()).toBeVisible({ timeout: 30_000 });
  await op.waitForTimeout(1_500);
  await expect(row(op, HELD_TEXT)).toHaveCount(0);

  // The owner restores it: the same row (one) loses the held state; the other visitor sees it once.
  const id = await mine.getAttribute('data-msg-id');
  await post(page, '/api/_test/chat/ai', { decide: { messageId: id, action: 'restore' } });
  await expect(mine).toHaveCount(1);
  await expect(mine).not.toHaveAttribute('data-held', 'true', { timeout: 20_000 });
  await mine.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/released-${tagOf(page)}.png` });
  await expect(row(op, HELD_TEXT)).toHaveCount(1, { timeout: 20_000 });
  await other.close();
});

test('AC-16/AC-17: a hide verdict marks the row as rejected for its author, also after a reload', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_REALTIME_URL, NEEDS_RT);
  await openAt(page, '/uk/');
  await sendHeld(page, 'Це буде приховано', 'P16Hider');
  const mine = row(page, 'Це буде приховано');
  await expect(mine).toHaveAttribute('data-held', 'true', { timeout: 20_000 });
  await post(page, '/api/_test/chat/ai', { decide: { messageId: await mine.getAttribute('data-msg-id'), action: 'hide' } });
  await expect(mine).toHaveAttribute('data-rejected', 'true', { timeout: 20_000 });
  await expect(mine.locator('[data-held-label]')).toHaveText(/Відхилено/);
  await page.reload();
  await expect(row(page, 'Це буде приховано')).toHaveAttribute('data-rejected', 'true', { timeout: 20_000 });
});

async function seedForeign(page: Page, badges: ('pass' | 'vip')[] = []): Promise<void> {
  await post(page, '/api/_test/chat/seed', {
    room: 'world',
    messages: [{ text: 'Good evening everyone, happy new year!', nick: 'Emma', flagCode: 'GB', lang: 'en', createdAt: LIVE_AT - 60_000, badges }],
  });
  await post(page, '/api/_test/chat/flush', {});
}

async function reopenChat(page: Page): Promise<void> {
  await page.reload();
  await waitForTimeApi(page);
  if (isPhone(page)) await page.getByRole('button', { name: /^Розгорнути чат/ }).first().click();
  await expect(page.getByText('Good evening everyone').first()).toBeVisible({ timeout: 30_000 });
}

async function openMenu(page: Page, nick: string) {
  const log = page.getByRole('log').first();
  await log.getByRole('button', { name: new RegExp(`Дії з повідомленням · ${nick}`) }).last().click({ force: true });
}

test('report: the message menu sends a report the server accepts, and thanks', async ({ page }) => {
  await openAt(page, '/uk/');
  await seedForeign(page);
  await reopenChat(page);
  const posted = page.waitForResponse((r) => r.url().includes('/api/chat/report') && r.request().method() === 'POST', { timeout: 30_000 });
  await openMenu(page, 'Emma');
  await page.getByRole('menuitem', { name: /Поскаржитись/ }).or(page.getByRole('button', { name: /Поскаржитись/ })).first().click();
  const res = await posted;
  expect(res.status(), await res.text()).toBe(200);
  await expect(page.getByText('Дякуємо, скаргу передано').first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: `${SHOTS}/report-${tagOf(page)}.png` });
});

test('translate: without a pass the gate window; with a pass the server translation is shown', async ({ page }) => {
  await openAt(page, '/uk/');
  await seedForeign(page);
  await reopenChat(page);
  await openMenu(page, 'Emma');
  await page.locator('[data-action="translate"]').first().click();
  await expect(page.locator('[data-window="O-TRANSLATE-GATE"]')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/translate-gate-${tagOf(page)}.png` });

  await post(page, '/api/_test/rights/pass-grant', {
    holder: { device: 'current', paymentEmail: `t2f-e2e-${Date.now().toString(36)}@t2f.test` },
    source: 'purchase',
    grantRef: `p16-e2e-${Date.now().toString(36)}`,
  });
  await reopenChat(page);
  await openMenu(page, 'Emma');
  await page.locator('[data-action="translate"]').first().click();
  await expect(page.locator('[data-row="translated"]').first()).toContainText('Перекладено з англійської', { timeout: 20_000 });
  // The test-class AI answers `[<to>] <text>`: the server's translation, not the client text.
  await expect(row(page, 'Good evening').locator('p[lang="uk"]')).toContainText('[uk]');
  await page.screenshot({ path: `${SHOTS}/translate-pass-${tagOf(page)}.png` });
});

test('AC-48: feed skeleton while the history is slow, then the messages (the failing history is AC-44 above)', async ({ page }) => {
  await page.route('**/api/chat/history**', async (route) => {
    await new Promise((r) => setTimeout(r, 4_000));
    await route.continue();
  });
  await openAt(page, '/uk/');
  const skeleton = page.locator('[data-row="loading"]').first();
  await expect(skeleton).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: `${SHOTS}/feed-skeleton-${tagOf(page)}.png` });
  await expect(skeleton).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('log').first()).toBeVisible();
});

// The path belongs to the pass: the card polls (and shows the skeleton) only for an author with the pass badge (AC-49).
test('AC-49: the author card shows a skeleton while the path is slow, then settles', async ({ page }) => {
  await openAt(page, '/uk/');
  await seedForeign(page, ['pass']);
  await page.route('**/api/chat/authors/**/path**', async (route) => {
    await new Promise((r) => setTimeout(r, 3_000));
    await route.continue();
  });
  await reopenChat(page);
  await page.locator('[data-chat-author]').filter({ hasText: 'Emma' }).last().click({ force: true });
  const sk = page.locator('[data-row="path-loading"]');
  await expect(sk).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: `${SHOTS}/author-skeleton-${tagOf(page)}.png` });
  await expect(sk).toBeHidden({ timeout: 30_000 });
});
