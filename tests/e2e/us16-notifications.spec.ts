/**
 * Сповіщення (дошка `Desk-Notif-New`, рішення власника 2026-11-09): дзвіночок з лічильником відкриває список на місці чату
 * (десктоп) чи шторкою (телефон); нові зверху, «Прочитати все»; «Налаштувати» — у тому ж вікні; відповідь у чаті
 * створює сповіщення сама.
 */
import type { APIRequestContext, Page } from '@playwright/test';
import { makeSignedInAccount, uniqEmail } from './fixtures/cardSignIn';
import { SERVER, resetServer, setDoorClock } from './fixtures/serverClock';
import { expect, test } from './fixtures/youtube-stub';
import { gotoAt, waitForTimeApi } from './fixtures/time';

/**
 * On the http (integration) build the bell is the server's: items come from the server (door `notif-create`, presence/chat
 * paths), not from the sim generator. `server-clock` is that project; phone/desktop keep the sim flows.
 */
const isHttp = () => test.info().project.name === 'server-clock';
const LONDON = 'evt_london_2027';
const LONDON_MIDNIGHT = Date.parse('2027-01-01T00:00:00Z');

test.afterEach(async ({ request }) => {
  if (isHttp() && SERVER) await resetServer(request);
});

/** Item rows of the door (kind, key, params, href); the first `n` of the list. */
const SEED_ITEMS = [
  { kind: 'stamp', key: 'stamp:2026-27:evt_london_2027', params: { eventId: LONDON, flagCode: 'GB' }, href: '/passport/', flag: 'GB' },
  { kind: 'goal', key: 'goal:2026-27:countries:3', params: { what: 'countries', count: 3 }, href: '/passport/' },
  { kind: 'goal', key: 'goal:2026-27:zones:3', params: { what: 'zones', count: 3 }, href: '/passport/' },
  { kind: 'streak', key: 'streak:2026-27:3', params: { count: 3 }, href: '/passport/' },
];

/** http build: a signed-in account holding `n` unread server items (`notif-create` door), page opened on the london air. */
async function seedServerBell(page: Page, request: APIRequestContext, baseURL: string | undefined, n: number, readFirst = 0) {
  const origin = new URL(baseURL as string).origin;
  await makeSignedInAccount(page, request, origin, uniqEmail('bell'), 'Олена');
  for (const it of SEED_ITEMS.slice(0, n)) {
    const r = await page.request.post(`${SERVER}/api/_test/notif-create`, { data: it });
    expect(r.ok(), await r.text()).toBe(true);
  }
  if (readFirst > 0) {
    const r = await page.request.post(`${origin}/api/me/notifications/read`, { data: { ids: SEED_ITEMS.slice(0, readFirst).map((i) => i.key) }, headers: { origin } });
    expect(r.ok(), await r.text()).toBe(true);
  }
  await gotoAt(page, '2027-01-01T01:38:00+02:00', 0);
}

/** Stamp by the production path (SPEC-14): a presence beat before the midnight, the claim after it, both on the server clock. */
async function stampLondon(page: Page, request: APIRequestContext, origin: string) {
  await setDoorClock(request, { at: LONDON_MIDNIGHT - 1_000, speed: 0, frozen: true });
  const beat = await page.request.post(`${origin}/api/presence`, { data: { eventIds: [LONDON], source: 'tv', openedAt: LONDON_MIDNIGHT - 1_000 }, headers: { origin } });
  expect(beat.ok(), await beat.text()).toBe(true);
  await setDoorClock(request, { at: LONDON_MIDNIGHT + 16_000, speed: 0, frozen: true });
  const claim = await page.request.post(`${origin}/api/me/stamps`, { data: { eventId: LONDON, source: 'tv', at: LONDON_MIDNIGHT + 16_000 }, headers: { origin } });
  expect(claim.ok(), await claim.text()).toBe(true);
}

test.beforeEach(async ({ page }, testInfo) => {
  void page;
  test.skip(testInfo.project.name === 'tv' || testInfo.project.name === 'prod', 'Сповіщення: телефон і десктоп');
});

const bell = (page: import('@playwright/test').Page) => page.getByRole('banner').getByRole('button', { name: /^Сповіщення/ });

test('дзвіночок → список: нові, «Прочитати все», налаштування', async ({ page, request, baseURL, ytStub }) => {
  void ytStub;
  if (isHttp()) await seedServerBell(page, request, baseURL, 3);
  else {
    await gotoAt(page, '2027-01-01T01:38:00+02:00', 0);
    await page.evaluate(() => localStorage.removeItem('t2f:notif:v1'));
    await page.evaluate(() => (window as unknown as { __t2f: { setNotifications(n: number): void } }).__t2f.setNotifications(3));
  }
  await expect(bell(page)).toHaveAttribute('aria-label', 'Сповіщення, 3 нові');
  await bell(page).click();
  const list = page.locator('[data-block="notif-list"]');
  await expect(list.getByRole('heading', { name: 'Нові · 3' })).toBeVisible();
  if (test.info().project.name !== 'phone') await expect(page.locator('#chat-slot [data-block="notif-list"]')).toBeVisible();
  await list.getByRole('button', { name: 'Прочитати все' }).click();
  // Поки вікно відкрите — група лишається («Нові» без числа), без стрибка (правка 2026-11-10).
  await expect(list.getByRole('heading', { name: 'Нові', exact: true })).toBeVisible();
  await expect(bell(page)).toHaveAttribute('aria-label', 'Сповіщення');
  await list.getByRole('button', { name: 'Налаштувати' }).click();
  const settings = page.locator('[data-block="notif-settings"]');
  await settings.getByRole('switch', { name: 'Відповіді в чаті' }).click();
  await expect(settings.getByRole('switch', { name: 'Відповіді в чаті' })).not.toBeChecked();
});

test('відповідь у чаті створює сповіщення', async ({ page, ytStub }) => {
  void ytStub;
  test.skip(isHttp(), 'http-збірка: відповідь у чаті — окремий тест нижче (двері чату, обліковий запис із пасом)');
  await gotoAt(page, '2027-01-01T01:38:00+02:00', 0);
  await page.evaluate(() => {
    localStorage.removeItem('t2f:notif:v1');
    const g = JSON.parse(localStorage.getItem('t2f:guest:v1')!);
    g.state.nick = 'Олена';
    localStorage.setItem('t2f:guest:v1', JSON.stringify(g));
  });
  await page.reload();
  await waitForTimeApi(page);
  await page.evaluate(() => (window as unknown as { __t2f: { emitReply(): void } }).__t2f.emitReply());
  await expect(bell(page)).toHaveAttribute('aria-label', 'Сповіщення, 1 нове');
  await bell(page).click();
  await expect(page.locator('[data-notif="reply"]')).toContainText('Відповідь від');
});

// AC-58 / AC-40 / AC-55 on the http build: the server makes the items. The account with a pass is answered in the world room by
// another account (real chat send), and its stamp comes from a presence beat + claim on the server clock.
test('http: відповідь іншого облікового запису в чаті → сповіщення «Відповідь від …» у дзвіночку', async ({ page, request, baseURL, browser, ytStub }) => {
  void ytStub;
  test.skip(!isHttp() || !SERVER, 'лише http-збірка (project server-clock, T2F_E2E_SERVER)');
  test.setTimeout(180_000);
  const origin = new URL(baseURL as string).origin;
  const userA = await makeSignedInAccount(page, request, origin, uniqEmail('answered'), 'Олена');
  const grant = await page.request.post(`${SERVER}/api/_test/rights/pass-grant`, { data: { holder: { account: userA }, source: 'purchase', grantRef: `us16-${Date.now().toString(36)}` } });
  expect(grant.ok(), await grant.text()).toBe(true);
  await setDoorClock(request, { at: Date.parse('2027-01-01T01:50:00+02:00'), speed: 1, frozen: false });
  const sent = await page.request.post(`${origin}/api/chat/send`, { data: { clientId: `a-${Date.now()}`, room: 'world', text: 'Хто вже зустрічає Новий рік?' }, headers: { origin } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const original = ((await sent.json()) as { value: { message?: { id: string }; id?: string } }).value;
  const originalId = original.message?.id ?? original.id;
  expect(originalId, JSON.stringify(original)).toBeTruthy();

  const other = await browser.newContext({ baseURL: origin, timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
  const op = await other.newPage();
  await makeSignedInAccount(op, request, origin, uniqEmail('replier'), 'Максим');
  const reply = await op.request.post(`${origin}/api/chat/send`, { data: { clientId: `b-${Date.now()}`, room: 'world', text: 'Ми вже тут, вітаємо!', replyToId: originalId }, headers: { origin } });
  expect(reply.ok(), await reply.text()).toBe(true);
  await other.close();

  await page.goto('/uk/');
  await waitForTimeApi(page);
  await bell(page).click();
  await expect(page.locator('[data-notif="reply"]')).toContainText('Відповідь від Максим', { timeout: 30_000 });
  await expect(page.locator('[data-notif="reply"]')).toContainText('Ми вже тут, вітаємо!');
});

// AC-53 / AC-58: a stamp granted by the real presence path appears in the bell with its text, the item leads to the passport.
test('http: штамп з присутності (beat + claim на годиннику сервера) → сповіщення «Штамп … у паспорті»', async ({ page, request, baseURL, ytStub }) => {
  void ytStub;
  test.skip(!isHttp() || !SERVER, 'лише http-збірка (project server-clock, T2F_E2E_SERVER)');
  test.setTimeout(180_000);
  const origin = new URL(baseURL as string).origin;
  await makeSignedInAccount(page, request, origin, uniqEmail('stamped'), 'Олена');
  await stampLondon(page, request, origin);
  await expect
    .poll(async () => ((await (await page.request.get(`${SERVER}/api/me/notifications`)).json()) as { value?: { items: { kind: string }[] } }).value?.items.some((i) => i.kind === 'stamp'), { timeout: 60_000 })
    .toBe(true);
  await page.goto('/uk/');
  await waitForTimeApi(page);
  await bell(page).click();
  const item = page.locator('[data-notif="stamp"]').first();
  await expect(item).toContainText(/Штамп «.+» у паспорті/);
  await expect(item).toHaveAttribute('href', /^\/uk\/passport/);
});

test('клік по сповіщенню: вікно відкрите, доки не відкриється нова сторінка (без проблиску чату)', async ({ page, request, baseURL, ytStub }) => {
  void ytStub;
  if (isHttp()) await seedServerBell(page, request, baseURL, 3);
  else {
    await gotoAt(page, '2027-01-01T01:38:00+02:00', 0);
    await page.evaluate(() => localStorage.removeItem('t2f:notif:v1'));
    await page.evaluate(() => (window as unknown as { __t2f: { setNotifications(n: number): void } }).__t2f.setNotifications(3));
  }
  await bell(page).click();
  const list = page.locator('[data-block="notif-list"]');
  await expect(list).toBeVisible();
  // Стежимо: у мить, коли вікно сповіщень зникає, адреса вже має бути нова.
  await page.evaluate(() => {
    const w = window as unknown as { __notifClosedAt?: string };
    const mo = new MutationObserver(() => {
      if (!document.querySelector('[data-block="notif-list"]') && w.__notifClosedAt === undefined) {
        w.__notifClosedAt = location.pathname;
        mo.disconnect();
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
  });
  const link = list.locator('a[data-notif][href^="/uk/passport"]').first();
  await link.click();
  await expect(page).toHaveURL(/\/passport\/?/);
  await expect(list).toHaveCount(0);
  const closedAt = await page.evaluate(() => (window as unknown as { __notifClosedAt?: string }).__notifClosedAt);
  expect(closedAt).toMatch(/^\/uk\/passport/);
});

test('«Прочитати все» — без стрибка: перший рядок і заголовок групи на тому самому місці (правка 2026-11-10)', async ({ page, request, baseURL, ytStub }) => {
  void ytStub;
  if (isHttp()) {
    // The oldest item (the first one created) is already read: the «Раніше» group exists too.
    await seedServerBell(page, request, baseURL, 4, 1);
  } else {
    await gotoAt(page, '2027-01-01T01:38:00+02:00', 0);
    await page.evaluate(() => localStorage.removeItem('t2f:notif:v1'));
    await page.evaluate(() => (window as unknown as { __t2f: { setNotifications(n: number): void } }).__t2f.setNotifications(4));
    await page.evaluate(() => {
      // Одне вже прочитане — є й група «Раніше» (саме вона раніше перестрибувала вгору).
      const raw = JSON.parse(localStorage.getItem('t2f:notif:v1')!);
      raw.state.items[3].read = true;
      localStorage.setItem('t2f:notif:v1', JSON.stringify(raw));
    });
    await page.reload();
    await waitForTimeApi(page);
  }
  await bell(page).click();
  const list = page.locator('[data-block="notif-list"]');
  await expect(list.getByRole('heading', { name: 'Нові · 3' })).toBeVisible();
  // Дочекатися кінця анімації відкриття шторки чи панелі.
  await page.waitForTimeout(800);
  const boxes = () =>
    list.evaluate((el) =>
      [...el.querySelectorAll('[data-notif], h3')].map((n) => {
        const r = n.getBoundingClientRect();
        return [Math.round(r.top), Math.round(r.height)];
      }),
    );
  const before = await boxes();
  await list.getByRole('button', { name: 'Прочитати все' }).click();
  await expect(bell(page)).toHaveAttribute('aria-label', 'Сповіщення');
  await page.waitForTimeout(400);
  expect(await boxes()).toEqual(before);
});
