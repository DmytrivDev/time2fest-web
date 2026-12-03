/**
 * Передстарт (1.12): вхід, кабінет, «Мій графік», дзвіночок і стан №9 на /pass/ — на передстартовій збірці проти сервера й фейків.
 * Як `prelaunch-pass.spec.ts`: `pnpm build:prelaunch`, `T2F_SERVE_DIR=out-prelaunch node server/scripts/serve-int.mjs`
 * (`/api/*` того ж походження проксі на сервер), `T2F_E2E_SERVER`, `T2F_FAKE_CREEM_URL`; Google — фейковий OIDC
 * (`fakes/oidc`, compose `oidc` на 127.0.0.1:8091), код із листа — тестові двері `/api/_test/auth/last-code` (Mailpit).
 */
import type { APIRequestContext, Page } from '@playwright/test';
import { runAxe } from '../fixtures/axe';
import { cookiesAnswered } from '../fixtures/cookieConsent';
import { payFromCard, signInInCard } from '../fixtures/cardSignIn';
import { API_KEY, FAKE, door, fakeControl, payOnFake, setupPayments } from '../fixtures/creemPay';
import { SERVER, SKIP_REASON, resetServer } from '../fixtures/serverClock';
import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
// Згоду на cookies дано заздалегідь (плашку перевіряє окремий тест у prelaunch-account): вона не перекриває кнопки внизу.
test.beforeEach(async ({ page }) => {
  await cookiesAnswered(page);
});
test.describe.configure({ timeout: 180_000 });
test.skip(!SERVER, SKIP_REASON);

test.afterEach(async ({ request }) => {
  await resetServer(request);
});

const uniq = () => Date.now().toString(36);

async function expectAxeClean(page: Page) {
  const v = await runAxe(page);
  expect(v.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** Акаунт із профілем (нік, прапор) через API; кукі сесії після цього стираються — людина «вийшла». */
async function makeAccount(page: Page, request: APIRequestContext, origin: string, email: string, nick: string) {
  await door(request, '/api/_test/auth/free-gap', { email });
  const sent = await page.request.post(`${origin}/api/auth/email-otp/send-verification-otp`, { data: { email, intent: 'signup' }, headers: { origin } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const { code } = (await door(request, '/api/_test/auth/last-code', { to: email })) as { code: string };
  const ok = await page.request.post(`${origin}/api/auth/sign-in/email-otp`, { data: { email, otp: code }, headers: { origin } });
  expect(ok.ok(), await ok.text()).toBe(true);
  const sess = (await (await page.request.get(`${origin}/api/auth/get-session`)).json()) as { value: { user: { id: string } } };
  const id = sess.value.user.id;
  await door(request, '/api/_test/rights/profile-seed', { subject: id, nick, flagCode: 'UA' });
  await page.context().clearCookies();
  await door(request, '/api/_test/auth/free-gap', { email });
  return id;
}

/** Вхід кодом із листа через сторінку входу (вже наявна адреса — одразу повернення). */
async function signInByCode(page: Page, request: APIRequestContext, email: string) {
  await expect(page.getByRole('heading', { level: 1, name: 'Увійти' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.locator('main form').getByRole('button', { name: 'Отримати код', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Введи код із листа' })).toBeVisible({ timeout: 20_000 });
  const { code } = (await door(request, '/api/_test/auth/last-code', { to: email })) as { code: string };
  await page.getByRole('textbox', { name: 'Код із листа' }).fill(code);
}

const header = (page: Page) => page.locator('[data-header-mine]');
/** Точка «У графіку» на карті шляху (`PathMap`; пояс, що вже «зараз», — `data-point="now"`). */
const plannedPoint = (page: Page) => page.locator('[data-schedule-path] [data-point][aria-label*="У графіку"]').first();
/** Перша видима кнопка «Додати країну» (згорнуті пояси — `inert`, поза деревом доступності). */
const addButton = (page: Page) => page.locator('[data-schedule-page]').getByRole('button', { name: /^Додати країну в графік/ }).first();
/** Пояси «Попереду» (рядки акордеона). */
const aheadZones = (page: Page) => page.locator('section[aria-labelledby="schedule-ahead"] li[data-zone]');
/** Ніч свята ще не почалась (за 2 год до півночі на Кірибаті, 31.12 10:00 UTC): поясів «зараз» немає. */
const beforeNight = () => Date.now() < Date.parse('2026-12-31T08:00:00Z');

/** Розгорнути `n`-й пояс «Попереду» (згорнутий — як людина, кліком по рядку) і додати першу країну з вікна поясу. */
async function addInZone(page: Page, n: number) {
  const zone = aheadZones(page).nth(n);
  const zoneId = await zone.getAttribute('data-zone');
  if ((await zone.getAttribute('data-open')) !== 'true') await zone.locator('button[aria-expanded]').first().click();
  await expect(zone).toHaveAttribute('data-open', 'true');
  await zone.getByRole('button', { name: /^Додати країну в графік/ }).first().click();
  const card = page.locator(`[data-schedule-zone="${zoneId}"] [data-schedule-country]`).first();
  const iso = await card.getAttribute('data-schedule-country');
  const put = page.waitForResponse((r) => r.url().includes('/api/me/schedule') && r.request().method() !== 'GET');
  await card.locator('button').last().click();
  expect((await put).ok()).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator(`[data-schedule-zone="${zoneId}"]`)).toHaveCount(0);
  await expect(zone.locator(`[data-slot="${iso}"]`)).toBeVisible();
  return { zoneId, iso: iso as string };
}

test('головна: «Увійти», дзвіночок і favicon (uk і en)', async ({ page }) => {
  for (const path of ['/uk/', '/']) {
    await page.goto(path);
    await expect(header(page).locator('a[data-header-account]')).toBeVisible();
    await expect(header(page).locator('a[data-header-account]')).toHaveAttribute('href', path === '/' ? '/login/' : '/uk/login/');
    await expect(header(page).locator('button').first()).toHaveAttribute('aria-label', /Сповіщення|Notifications/);
    const icons = await page.locator('head link[rel~="icon"]').evaluateAll((ls) => ls.map((l) => l.getAttribute('href')));
    expect(icons.length, `icons on ${path}`).toBeGreaterThan(0);
  }
  await page.goto('/uk/');
  await expect(header(page).getByRole('link', { name: 'Увійти' })).toBeVisible();
  for (const f of ['/favicon.ico', '/icon.svg', '/apple-touch-icon.png']) {
    const r = await page.request.get(f);
    expect(r.status(), f).toBe(200);
  }
});

test('вхід кодом: повернення, аватар, кабінет uk/en, «Листи-нагадування» зберігаються', async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL as string).origin;
  const email = `olena-${uniq()}@example.com`;
  await makeAccount(page, request, origin, email, 'Олена');

  await page.goto('/uk/pricing/');
  await header(page).getByRole('link', { name: 'Увійти' }).click();
  await expect(page).toHaveURL(/\/uk\/login\/$/);
  await signInByCode(page, request, email);
  await expect(page).toHaveURL(/\/uk\/pricing\/$/, { timeout: 20_000 });
  const avatar = header(page).locator('a[data-header-account]');
  await expect(avatar).toHaveAttribute('aria-label', /Олена/);
  await expect(avatar).toHaveAttribute('href', '/uk/account/');

  await page.goto('/uk/account/');
  await expect(page).toHaveURL(/\/uk\/account\/$/);
  const notif = page.locator('section#notifications');
  await expect(notif).toBeVisible({ timeout: 20_000 });
  const emails = notif.locator('[data-block="reminder-emails"]').getByRole('switch');
  await expect(emails).toHaveAttribute('aria-checked', 'false');
  // Лише те, що працює до 31.12: «Усі сповіщення», «Трансляція з мого графіка», «Листи-нагадування»; без рядків чату й паспорта.
  await expect(notif.getByRole('switch')).toHaveCount(4);
  await expect(notif.getByRole('switch', { name: 'Фінансові' })).toHaveAttribute('aria-disabled', 'true');
  await expect(notif.getByRole('switch', { name: 'Трансляція з мого графіка' })).toBeVisible();
  const settings = page.locator('section#settings');
  for (const name of ['Показувати мій паспорт іншим', 'Показувати мій шлях у чаті', 'Підказки паспорта на сторінках', 'Тихий режим чату за замовчуванням'])
    await expect(settings.getByText(name)).toHaveCount(0);
  await expect(settings.getByRole('switch', { name: 'Зменшити рух' })).toBeVisible();
  const patch = page.waitForResponse((r) => r.url().includes('/api/me/profile') && r.request().method() === 'PATCH');
  await emails.click();
  expect((await patch).ok()).toBe(true);
  await expect(emails).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(page.locator('section#notifications [data-block="reminder-emails"]').getByRole('switch')).toHaveAttribute('aria-checked', 'true', { timeout: 20_000 });
  await expectAxeClean(page);

  // Телефон: закріплена кнопка «КАБІНЕТ · …» нічого не ховає — у самому низу підвал повністю над нею.
  await page.setViewportSize({ width: 390, height: 844 });
  const bar = page.locator('[data-cabinet-bar]');
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const barTop = document.querySelector('[data-cabinet-bar]')!.getBoundingClientRect().top;
        const footer = document.querySelector('footer')!;
        return Math.round(barTop - footer.getBoundingClientRect().bottom);
      }),
    )
    .toBeGreaterThanOrEqual(0);
  await page.setViewportSize({ width: 1520, height: 900 });

  await page.goto('/account/');
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/account\/$/);
  await expect(page.locator('section#notifications [data-block="reminder-emails"]').getByRole('switch')).toHaveAttribute('aria-checked', 'true', { timeout: 20_000 });
});

test('вхід Google через фейковий OIDC: повернення й аватар', async ({ page, request }) => {
  const sub = `g-${uniq()}`;
  const form = (await door(request, '/api/_test/auth/google-user', { sub, email: `${sub}@example.com`, emailVerified: true, name: 'Taras' })) as {
    username: string;
    claims: string;
  };
  await page.goto('/uk/countries/');
  await header(page).getByRole('link', { name: 'Увійти' }).click();
  await page.getByRole('button', { name: 'Продовжити з Google' }).click();
  await page.waitForURL(/127\.0\.0\.1:8091/, { timeout: 20_000 });
  await page.locator('input[name="username"]').fill(form.username);
  await page.locator('[name="claims"]').fill(form.claims);
  await page.locator('form [type="submit"]').first().click();
  // Локально (клас `test`) Better Auth має baseURL = сам сервер (`authBaseUrl`, 127.0.0.1:<порт сервера>), тож колбек
  // і повернення йдуть на порт сервера, а не на порт збірки; у продакшні це одне походження (Worker). Перевіряємо шлях
  // повернення з позначками входу й відкриваємо його на походженні сайту — кука сесії спільна для 127.0.0.1.
  await page.waitForURL((u) => u.port !== '8091' && /signin=google/.test(u.search), { timeout: 30_000 });
  const back = new URL(page.url());
  // Next сервера сам знімає кінцеву риску (308) — порівнюємо шлях без неї.
  expect(back.pathname.replace(/\/$/, '')).toBe('/uk/countries');
  await page.goto(`/uk/countries/${back.search}`);
  const done = page.getByRole('button', { name: 'Готово' });
  if (await done.isVisible({ timeout: 10_000 }).catch(() => false)) await done.click();
  await expect(header(page).locator('a[data-header-account]')).toHaveAttribute('href', '/uk/account/', { timeout: 20_000 });
});

test('«Мій графік»: без паса — ворота; з пасом — дві країни в різних поясах на карті й після перезавантаження', async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL as string).origin;
  const email = `ivan-${uniq()}@example.com`;
  const id = await makeAccount(page, request, origin, email, 'Іван');
  // Гість бачить сторінку з воротами (як на повному сайті, без перенаправлення); входить із шапки — і повертається сюди.
  await page.goto('/uk/schedule/');
  await expect(page.locator('[data-schedule-path] [data-locked]')).toBeVisible({ timeout: 20_000 });
  await header(page).getByRole('link', { name: 'Увійти' }).click();
  await expect(page).toHaveURL(/\/uk\/login\/$/, { timeout: 20_000 });
  await signInByCode(page, request, email);
  await expect(page).toHaveURL(/\/uk\/schedule\/$/, { timeout: 20_000 });

  await expect(page.locator('[data-schedule-path] [data-locked]')).toBeVisible({ timeout: 20_000 });
  const first = aheadZones(page).first();
  if ((await first.getAttribute('data-open')) !== 'true') await first.locator('button[aria-expanded]').first().click();
  await addButton(page).click();
  await expect(page.locator('[data-window="O-SCHEDULE-GATE"]')).toBeVisible();
  await expectAxeClean(page);
  await page.locator('[data-window="O-SCHEDULE-GATE"] [data-action="close"]').click();

  await door(request, '/api/_test/rights/pass-grant', { holder: { account: id }, source: 'purchase', grantRef: `k5-${uniq()}` });
  await page.reload();
  await expect(page.locator('[data-schedule-path] [data-locked]')).toHaveCount(0, { timeout: 20_000 });
  await expect(aheadZones(page).first()).toBeVisible({ timeout: 20_000 });
  // До ночі свята (передстарт, грудень): жодного поясу «зараз», на карті — без точки «Зараз».
  if (beforeNight()) {
    await expect(page.locator('[data-schedule-page] li[data-zone][data-state="live"]')).toHaveCount(0);
    await expect(page.locator('[data-schedule-page] li[data-zone][data-state="next"]')).toHaveCount(0);
  }
  // Дві країни в різних поясах (перший пояс і третій) — обидві в графіку й на карті, і після перезавантаження.
  const a = await addInZone(page, 0);
  const b = await addInZone(page, 2);
  expect(b.zoneId).not.toBe(a.zoneId);
  await expect(page.locator('[data-schedule-path] [data-point][aria-label*="У графіку"]')).toHaveCount(2);
  if (beforeNight()) await expect(page.locator('[data-schedule-path] [data-point="now"]')).toHaveCount(0);

  await page.reload();
  for (const it of [a, b]) await expect(page.locator(`li[data-zone="${it.zoneId}"] [data-slot="${it.iso}"]`)).toBeAttached({ timeout: 20_000 });
  await expect(page.locator('[data-schedule-path] [data-point][aria-label*="У графіку"]')).toHaveCount(2);
  await expect(plannedPoint(page)).toBeAttached();
  await expectAxeClean(page);
});

test('дзвіночок: вікно сповіщень, налаштування виду зберігаються на пристрої', async ({ page }) => {
  await page.goto('/uk/');
  const bell = header(page).locator('button').first();
  await bell.click();
  const dialog = page.getByRole('dialog', { name: 'Сповіщення' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('нагадування про північ у країнах з твого графіка');
  await dialog.getByRole('button', { name: 'Налаштувати' }).click();
  await expect(page.getByRole('dialog').getByRole('switch')).toHaveCount(3);
  const live = page.getByRole('dialog').getByRole('switch', { name: 'Трансляція з мого графіка' });
  await expect(live).toHaveAttribute('aria-checked', 'true');
  await live.click();
  await expect(live).toHaveAttribute('aria-checked', 'false');
  // SPEC-19: settings live on the server (guest session), not on the device any more.
  expect(await page.evaluate(() => localStorage.getItem('t2f:notif:v1'))).toBeNull();
  await expect
    .poll(async () => ((await (await page.request.get(`${SERVER}/api/me/notification-settings`)).json()) as { value: { kinds: { live: boolean } } }).value.kinds.live)
    .toBe(false);
  await page.reload();
  await header(page).locator('button').first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Налаштувати' }).click();
  await expect(page.getByRole('dialog').getByRole('switch', { name: 'Трансляція з мого графіка' })).toHaveAttribute('aria-checked', 'false');
});

test('гість: оплату повернено — на /pass/ плашка «refunded» і знову можна купити', async ({ page, request }) => {
  test.skip(!FAKE, 'T2F_FAKE_CREEM_URL is not set');
  await setupPayments(request);
  await page.goto('/uk/pass/');
  await signInInCard(page, request, `guest-${uniq()}@example.com`);
  await payFromCard(page);
  await payOnFake(page);
  await expect(page.getByText('Оплату підтверджено').first()).toBeVisible({ timeout: 60_000 });

  const tx = (await (await request.get(`${FAKE}/v1/transactions/search?page_size=5`, { headers: { 'x-api-key': API_KEY } })).json()) as { items: { id: string }[] };
  await fakeControl(request, '/refund-dashboard', { transactionId: tx.items[0]?.id });
  await expect
    .poll(async () => ((await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { passRefund?: { status: string } } }).value.passRefund?.status, { timeout: 30_000 })
    .toBe('refunded');

  await page.goto('/uk/pass/');
  await expect(page.locator('[data-pass="refunded"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-pass="refunded"]')).toContainText('Оплату повернено');
  // Форма оплати знову доступна: поле пошти, згоди й кнопка оплати ($7; активна після згод).
  const buy = page.getByRole('region', { name: 'Оформлення пасу' });
  await expect(buy.getByRole('textbox', { name: 'Email' })).toHaveCount(0); // signed in: account instead of e-mail (SPEC-19)
  await expect(buy.locator('[data-consent="age18"]')).toBeVisible();
  await expect(buy.getByRole('button', { name: /\$7/ })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Новорічний пас' })).toBeVisible();
});
