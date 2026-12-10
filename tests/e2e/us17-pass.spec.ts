/**
 * Сторінка «Новорічний пас» `/pass/` (S-PASS, дошки `S-PASS · …`, v100), збірка демо (sim). Пас купує лише той, хто
 * увійшов у самій картці (SPEC-19 AP2, рішення власника 2026-12-02): Google або email → код; гостьової оплати поштою й
 * «пасу на пристрої» немає, тостів цього сезону немає. «Чекаємо підтвердження» переживає перезавантаження (A-1, 2026-11-09)
 * і закінчується «Пас активний» без другої оплати; «Твій пас уже діє» веде в паспорт.
 */
import { gotoAt, waitForTimeApi } from './fixtures/time';
import { expect, test } from './fixtures/youtube-stub';
import type { Page } from '@playwright/test';

/** Пас того, хто увійшов (те саме, що `session.hasPass`): є вхід і на його пошту оформлено пас. */
function accountPass(): boolean {
  const a = JSON.parse(localStorage.getItem('t2f:auth:v1') ?? '{}').state ?? {};
  return !!a.user && a.passes?.[a.user.email] !== undefined;
}

/** Вхід у картці: email → «Отримати код» → код із листа (імітація віддає його через `__t2f.lastCode`). */
async function signInByCode(page: Page, email: string) {
  const card = page.locator('[data-row="card-sign-in"]');
  await card.getByRole('textbox', { name: 'Email' }).fill(email);
  await card.getByRole('button', { name: 'Отримати код', exact: true }).click();
  const box = page.getByRole('textbox', { name: 'Код із листа' });
  await expect(box).toBeVisible();
  const code = await page.evaluate(() => window.__t2f?.lastCode()?.code ?? '');
  await box.fill(code);
}

/** Згоди й «Оформити пас» у формі того, хто увійшов. */
async function consentAndBuy(page: Page) {
  await page.locator('[data-consent="age18"]').click();
  await page.locator('[data-consent="immediate-supply"]').click();
  await page.locator('[data-action="pay"]').click();
}

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
test.describe.configure({ timeout: 120_000 });
test.beforeEach(async ({ page }, testInfo) => {
  void page;
  test.skip(testInfo.project.name === 'tv' || testInfo.project.name === 'prod', 'Пас: телефон і десктоп');
});

const AT = '2027-01-01T01:38:00+02:00';

test('гість: вхід у картці (Google чи пошта) замість оплати, посилання на умови й конфіденційність', async ({ page }) => {
  await gotoAt(page, AT, 1, '/uk/pass/');
  await expect(page.getByRole('heading', { level: 1, name: 'Новорічний пас' })).toBeVisible();
  const card = page.locator('[data-row="card-sign-in"]');
  await expect(card.getByRole('button', { name: 'Продовжити з Google' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Отримати код', exact: true })).toBeVisible();
  // Без входу ні згод, ні кнопки оплати.
  await expect(page.locator('[data-action="pay"]')).toHaveCount(0);
  await expect(page.locator('[data-consent="age18"]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Політикою конфіденційності' })).toHaveAttribute('href', '/uk/privacy/');
  // Жодного «мертвого» посилання на `#` у вмісті сторінки.
  await expect(page.locator('main a[href="#"]')).toHaveCount(0);
});

test('вхід кодом у картці → форма «Оформити на свій акаунт» → пас на акаунті', async ({ page }) => {
  await gotoAt(page, AT, 1, '/uk/pass/');
  await signInByCode(page, 'paid@example.com');
  await expect(page.locator('[data-row="card-sign-in"]')).toHaveCount(0);
  await expect(page.getByText('paid@example.com').first()).toBeVisible();
  await consentAndBuy(page);
  await expect(page.locator('[data-phase="success"]')).toContainText('Пас активний', { timeout: 60_000 });
  expect(await page.evaluate(accountPass)).toBe(true);
});

test('Google у картці: після входу картка зникає, лишаються згоди й «Оформити пас»', async ({ page }) => {
  await gotoAt(page, AT, 1, '/uk/pass/');
  await page.locator('[data-row="card-sign-in"]').getByRole('button', { name: 'Продовжити з Google' }).click();
  await expect(page.locator('[data-row="card-sign-in"]')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('[data-consent="age18"]')).toBeVisible();
  // Кнопка «Оформити пас» з’являється, коли поставлено обидві згоди.
  await page.locator('[data-consent="age18"]').click();
  await page.locator('[data-consent="immediate-supply"]').click();
  await expect(page.locator('[data-action="pay"]')).toBeAttached();
});

test('оплата після входу: «Чекаємо підтвердження» переживає перезавантаження → «Пас активний» → «Твій пас уже діє»', async ({ page }) => {
  // Швидкість 1: 30 с «Чекаємо підтвердження» не мають минути, поки сторінка перезавантажується.
  await gotoAt(page, AT, 1, '/uk/pass/');
  await page.evaluate(() => (window as unknown as { __t2f: { setPayResult(r: string): void } }).__t2f.setPayResult('pending'));
  await signInByCode(page, 'olena@example.com');
  await consentAndBuy(page);
  await expect(page.locator('[data-phase="pending"]')).toContainText('Чекаємо підтвердження оплати');

  await page.reload();
  await waitForTimeApi(page);
  // Після перезавантаження — те саме очікування, а не нова форма оплати.
  await expect(page.locator('[data-phase="pending"]')).toBeVisible();
  await expect(page.locator('[data-action="pay"]')).toHaveCount(0);

  await expect(page.locator('[data-phase="success"]')).toContainText('Пас активний', { timeout: 60_000 });

  await page.reload();
  const active = page.locator('[data-phase="active"]');
  await expect(active).toContainText('Твій пас уже діє');
  await expect(active.getByRole('link', { name: 'Мій паспорт Нових років' })).toHaveAttribute('href', '/uk/passport/');
  await expect(active.getByRole('link', { name: 'Допомога' })).toHaveAttribute('href', '/uk/help/');
});

/** Старий стан пристрою: пас гостя без входу (до правки 2026-11-10 так лишалось після виходу й скидання). */
const STALE_GUEST = {
  v: 1,
  id: 'g-old',
  locale: 'uk',
  consent: { answered: true, necessary: true, analytics: false, marketing: false, facebookVideo: false },
  reducedMotion: false,
  chatHidden: false,
  zoneStreamsCollapsed: false,
  chat: { lastRoom: 'world', sentAt: [] },
  room: { windows: [], soundSlot: null },
  stamps: [],
  pendingPresence: {},
  rate: {},
  offers: { nightId: '2026-27', history: [], visible: null },
  schedule: ['evt_lisbon_2027', 'evt_madrid_2027'],
  hasPass: true,
  nightId: '2026-27',
};

type Api = { __t2f: { signOut(): void; resetGuest(): void } };

test('без входу паса немає: старий «пас на пристрої» знімається, сторінка пасу — вхід у картці (правка 2026-11-10)', async ({ page }) => {
  await page.addInitScript((state) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('t2f:guest:v1', JSON.stringify({ state, version: 1 }));
  }, STALE_GUEST);
  await gotoAt(page, AT, 1, '/uk/pass/');
  await expect(page.locator('[data-row="card-sign-in"]')).toBeVisible();
  await expect(page.locator('[data-phase="active"]')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Твій пас уже діє');
  // Старе поле `hasPass` у стані гостя ніхто не читає: пасу немає, бо немає входу в акаунт з пасом.
  expect(await page.evaluate(accountPass)).toBe(false);
});

test('вхід Google без оплати пасу не дає; оплата дає; вихід знімає; «Скинути стан гостя» стирає все', async ({ page }) => {
  await gotoAt(page, AT, 1, '/uk/login/');
  await page.getByRole('button', { name: /Google/ }).first().click();
  await page.getByRole('button', { name: 'Готово' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/uk/login'));
  await gotoAt(page, AT, 1, '/uk/pass/');
  // Увійшов, але паса немає — форма оформлення для того, хто увійшов.
  await expect(page.locator('[data-phase="active"]')).toHaveCount(0);
  await consentAndBuy(page);
  await expect(page.locator('[data-phase="success"]')).toContainText('Пас активний', { timeout: 30_000 });

  // Вихід — без входу паса немає, картка знову просить увійти.
  await page.evaluate(() => (window as unknown as Api).__t2f.signOut());
  await page.reload();
  await waitForTimeApi(page);
  await expect(page.locator('[data-row="card-sign-in"]')).toBeVisible();
  await expect(page.locator('[data-phase="active"]')).toHaveCount(0);

  // «Скинути стан гостя» — жодного ключа сайту в localStorage, після перезавантаження — як новий гість.
  await page.evaluate(() => (window as unknown as Api).__t2f.resetGuest());
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('t2f:')));
  expect(keys).toEqual([]);
  await page.reload();
  await waitForTimeApi(page);
  // Знову Google — акаунт новий, паса немає.
  await gotoAt(page, AT, 1, '/uk/login/');
  await page.getByRole('button', { name: /Google/ }).first().click();
  await page.getByRole('button', { name: 'Готово' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/uk/login'));
  await gotoAt(page, AT, 1, '/uk/pass/');
  await expect(page.locator('[data-phase="active"]')).toHaveCount(0);
});

test('сторінка входу: «Оформити пас» веде на сторінку «Новорічний пас»', async ({ page }) => {
  await gotoAt(page, AT, 1, '/uk/login/');
  await page.locator('[data-block="pass-hint"] [data-action="get-pass"]').click();
  await page.waitForURL(/\/pass\//);
  await expect(page.getByRole('heading', { level: 1, name: 'Новорічний пас' })).toBeVisible();
});
