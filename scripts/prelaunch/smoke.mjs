// Димова перевірка зібраного передстартового сайту в браузері (сервер: node scripts/prelaunch/serve.mjs; запити `/api/*` не рахуються).
//   node scripts/prelaunch/smoke.mjs [--base http://127.0.0.1:4310] [--prefix /en]
// `--prefix` — префікс англійської мови: порожній для збірки для домену, `/en` для демо.
import { chromium } from '@playwright/test';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? fallback : process.argv[i + 1];
};
const base = arg('--base', 'http://127.0.0.1:4310');
const en = arg('--prefix', '');

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch();

// 1. Перехід між сторінками без перезавантаження, адреси без префікса головної мови.
{
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const bad = [];
  page.on('response', (r) => {
    // `/api/*` — сервер (вхід, сповіщення); `serve.mjs` віддає лише статику, тож без сервера там 404 — це не помилка збірки.
    const { pathname } = new URL(r.url());
    if (r.status() >= 400 && !pathname.startsWith('/api/')) bad.push(`${r.status()} ${pathname}`);
  });
  await page.goto(`${base}${en}/`, { waitUntil: 'load' });
  // Згода на cookies (дрібниці перед Creem): плашка на першому візиті, лише необхідні; закриваємо — не перекриває кнопки.
  const cookieBar = page.locator('[data-cookie-banner]');
  await cookieBar.waitFor({ timeout: 10000 });
  check((await cookieBar.innerText()).includes('Only necessary ones'), 'плашка cookies: лише необхідні');
  await cookieBar.getByRole('button', { name: 'Necessary only', exact: true }).click();
  check((await cookieBar.count()) === 0, 'плашка cookies закривається');
  await page.evaluate(() => (window.__smoke = 1));
  await page.locator('header nav a', { hasText: 'Countries' }).first().click();
  await page.waitForURL(`**${en}/countries/`);
  check((await page.locator('h1').count()) === 1, 'головна → «Країни»: один h1');
  check((await page.evaluate(() => window.__smoke)) === 1, 'перехід без перезавантаження сторінки');
  // Пояси на «Країнах» згорнуті: розгортаємо перший і переходимо в його країну — без перезавантаження.
  await page.locator('main button[aria-expanded="false"]').first().click();
  await page.locator('main a[href*="/country/"]:visible').first().click();
  await page.waitForURL(`**${en}/country/*/`);
  check((await page.evaluate(() => window.__smoke)) === 1, '«Країни» → сторінка країни без перезавантаження');
  await page.goto(`${base}${en}/country/japan/`, { waitUntil: 'load' });
  check(
    (await page.locator('article[data-state="story"]').count()) === 1,
    'Японія — стан «описано»',
  );
  check(
    await page
      .locator('h1')
      .innerText()
      .then((t) => t.includes('Japan')),
    'заголовок сторінки країни англійською',
  );
  await page.goto(`${base}${en}/country/andorra/`, { waitUntil: 'load' });
  check((await page.locator('article[data-state]').count()) === 1, 'Андорра — сторінка країни');
  check(
    (await page.getByText(/збираємо|collecting|coming soon/i).count()) === 0,
    'без заглушки «збираємо розповідь»',
  );
  // Перемикач мов: відкривається й веде на ту саму сторінку українською.
  await page.locator('button[aria-expanded]', { hasText: 'English' }).first().click();
  const uk = page.locator('a[hreflang="uk"]', { hasText: 'Українська' }).first();
  check(
    (await uk.getAttribute('href')) === '/uk/country/andorra/',
    'перемикач мов веде на /uk/country/andorra/',
  );
  await uk.click();
  await page.waitForURL('**/uk/country/andorra/');
  check(
    (await page.evaluate(() => document.documentElement.lang)) === 'uk',
    '<html lang="uk"> на українській сторінці',
  );
  check(
    (await page.evaluate(() => localStorage.getItem('t2f:lang'))) === 'uk',
    'вибір мови запам’ятано',
  );
  // Мапа на головній малюється й не падає без бекенду.
  await page.goto(`${base}/uk/#map`, { waitUntil: 'load' });
  await page.locator('#map svg path').first().waitFor({ timeout: 20000 });
  check(true, 'мапа поясів намальована');
  // «Ціни» (нова сторінка 2026-12-02): рівно одна видима кнопка «Оформити пас» — посилання на /pass/, без оформлення тут.
  await page.goto(`${base}/uk/pricing/`, { waitUntil: 'load' });
  const toPass = page.locator('a[href$="/pass/"]:visible').filter({ hasText: /оформити пас/i });
  check((await toPass.count()) === 1, '/pricing/: одна кнопка «Оформити пас» на /pass/');
  // Сторінка пасу (SPEC-19 A): продаж відкрито — картка оформлення з входом; тостів немає; у шапці є «Увійти».
  await page.goto(`${base}/uk/pass/`, { waitUntil: 'load' });
  check((await page.getByRole('region', { name: 'Оформлення пасу' }).count()) === 1, '/pass/: картка оформлення');
  check((await page.getByText('Продаж стане доступний згодом').count()) === 0, '/pass/: без «продаж згодом»');
  check((await page.getByText(/сказати тост/i).count()) === 0, '/pass/: без тостів');
  check((await page.getByRole('banner').getByRole('link', { name: /увійти/i }).count()) === 1, 'у шапці є «Увійти»');
  check(errors.length === 0, `без помилок сторінки${errors.length ? `: ${errors[0]}` : ''}`);
  check(
    bad.length === 0,
    `без невдалих запитів${bad.length ? `: ${bad.slice(0, 3).join(', ')}` : ''}`,
  );
  await context.close();
}

// 1b. Сторінки передстарту (ціни, кімната, паспорт, рейтинг, режим вечірки, допомога) кожною мовою збірки:
//     код 200, маркер сторінки `data-page`, мова `data-locale` і `<html lang>`, без помилок сторінки.
//     Англійська — з префіксом `--prefix` (порожній для домену, `/en` для демо), решта — `/uk/`, `/es/`, `/fr/`.
{
  const pages = [
    ['/pricing/', 'S-PL-PRICING'],
    ['/room/', 'S-PL-ROOM'],
    ['/passport/', 'S-PL-PASSPORT'],
    ['/rating/', 'S-PL-RATING'],
    ['/tv/', 'S-PL-TV'],
    ['/tv-info/', 'S-PL-TV-INFO'],
    ['/help/', 'S-PL-LEGAL-help'],
  ];
  const locales = [
    ['uk', '/uk'],
    ['en', en],
    ['es', '/es'],
    ['fr', '/fr'],
  ];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  for (const [loc, prefix] of locales) {
    for (const [path, marker] of pages) {
      const res = await page.goto(`${base}${prefix}${path}`, { waitUntil: 'load' });
      check(res?.status() === 200, `${prefix}${path}: код 200`);
      check(
        (await page.locator(`[data-page="${marker}"][data-locale="${loc}"]`).count()) === 1,
        `${prefix}${path}: маркер ${marker} мови ${loc}`,
      );
      check(
        (await page.evaluate(() => document.documentElement.lang)) === loc,
        `${prefix}${path}: <html lang="${loc}">`,
      );
    }
  }
  check(errors.length === 0, `сторінки передстарту без помилок${errors.length ? `: ${errors[0]}` : ''}`);
  await context.close();
}

// 2. Підказка мови: браузер українською на англійській сторінці; без автоматичного перекидання.
{
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    locale: 'uk-UA',
  });
  const page = await context.newPage();
  await page.goto(`${base}${en}/about/`, { waitUntil: 'load' });
  // Спершу згода на cookies — підказка мови чекає, поки плашку закриють.
  await page.locator('[data-cookie-banner]').waitFor({ timeout: 10000 });
  check((await page.locator('[data-lang-hint]').count()) === 0, 'підказка мови чекає на плашку cookies');
  await page.locator('[data-cookie-banner]').getByRole('button', { name: 'Necessary only', exact: true }).click();
  const hint = page.locator('[data-lang-hint="uk"]');
  await hint.waitFor({ timeout: 10000 });
  check(new URL(page.url()).pathname === `${en}/about/`, 'підказка мови не перекидає сама');
  check((await hint.innerText()).includes('Читати українською?'), 'підказка мовою, яку пропонуємо');
  await hint.locator('button').click();
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  check(
    (await page.locator('[data-lang-hint]').count()) === 0,
    'закрита підказка більше не з’являється',
  );
  // Телефон: меню (бічне вікно) відкривається, у ньому навігація.
  await page.locator('header button[aria-haspopup="dialog"]', { hasText: 'Menu' }).click();
  const menu = page.getByRole('dialog');
  await menu.waitFor({ timeout: 10000 });
  check((await menu.locator('a[href*="/countries/"]').count()) >= 1, 'меню телефона: навігація видно');
  await context.close();
}

// 3. Невідома адреса — сторінка 404 своєї мови.
{
  const page = await browser.newPage();
  const res = await page.goto(`${base}/uk/nema-takoi/`, { waitUntil: 'load' });
  check(res?.status() === 404, '/uk/nema-takoi/ → код 404');
  check(
    (await page.locator('[data-page="S-PL-404"][data-locale="uk"]').count()) === 1,
    'сторінка 404 українською',
  );
  await page.close();
}

await browser.close();
console.log(failures.length ? `smoke: помилок ${failures.length}` : 'smoke: усе гаразд');
process.exit(failures.length ? 1 : 0);
