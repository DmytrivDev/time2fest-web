/**
 * SPEC-25 W39 · AC-10, AC-11, EC-7, EC-13: the language switcher on the assembled int build. The menu pills and the cabinet
 * setting lead to the same page in the other language with the same query and anchor; the choice is remembered in
 * `localStorage['t2f:lang']`; a browser in another language does not redirect `/`.
 */
import { expect, test } from '../fixtures/youtube-stub';
import { makeSignedInAccount, uniqEmail } from '../fixtures/cardSignIn';
import { SERVER, SKIP_REASON } from '../fixtures/serverClock';
import { LOCALES, MENU_BUTTON, PILL, at, prefix, type L } from './_lib';

const ZONE_PAGE = '/country/australia/perth/?e=evt_perth_2027';

async function openMenu(page: import('@playwright/test').Page) {
  await page.locator(MENU_BUTTON).click();
  await expect(page.getByRole('dialog').first()).toBeVisible();
}

/** Switch from `from` to `to` on `path` (+ query/hash) through the menu pills; returns the landing URL. */
async function switchViaMenu(page: import('@playwright/test').Page, from: L, to: L, path: string) {
  await page.goto(at(from, path));
  await expect(page.locator('main').first()).toBeVisible();
  await openMenu(page);
  await Promise.all([
    page.waitForURL((u) => u.pathname + u.search + u.hash === at(to, path), { timeout: 30_000 }),
    page.locator('[data-menu-body]').getByRole('link', { name: PILL[to] }).click(),
  ]);
  await expect(page.locator('html')).toHaveAttribute('lang', to);
  expect(await page.evaluate(() => localStorage.getItem('t2f:lang'))).toBe(to);
}

const pairs: [L, L][] = LOCALES.flatMap((a) => LOCALES.filter((b) => b !== a).map((b): [L, L] => [a, b]));

test.describe('menu pills keep the page, the query and remember the choice', () => {
  for (const [from, to] of pairs) {
    test(`${from} -> ${to}: zone page with ?e=`, async ({ page, ytStub }) => {
      void ytStub;
      await switchViaMenu(page, from, to, ZONE_PAGE);
    });
  }
  for (const [from, to] of pairs.slice(0, 2)) {
    test(`${from} -> ${to}: plain page keeps no stray query`, async ({ page, ytStub }) => {
      void ytStub;
      await switchViaMenu(page, from, to, '/countries/');
    });
  }
});

test.describe('cabinet language setting keeps the #settings anchor', () => {
  const fromL = LOCALES.find((l) => l === 'uk') ?? LOCALES[0];
  const toL = LOCALES.find((l) => l !== fromL);
  test(`${fromL} -> ${toL}: /account/#settings`, async ({ page, request, baseURL, ytStub }) => {
    void ytStub;
    test.skip(!fromL || !toL, 'needs two built locales');
    test.skip(!SERVER, SKIP_REASON);
    // The int build's auth is the server's: an account made through the test doors (cookie on the site origin).
    await makeSignedInAccount(page, request, new URL(baseURL as string).origin, uniqEmail('lang'), 'Olena');
    await page.goto(at(fromL!, '/account/#settings'));
    const seg = page.locator('#settings').getByRole('radio', { name: PILL[toL!] });
    await expect(seg).toBeVisible({ timeout: 20_000 });
    await Promise.all([
      page.waitForURL((u) => u.pathname + u.hash === at(toL!, '/account/#settings'), { timeout: 30_000 }),
      seg.click(),
    ]);
    expect(await page.evaluate(() => localStorage.getItem('t2f:lang'))).toBe(toL);
  });
});

test.describe('no automatic redirect by the browser language (AC-11, EC-13)', () => {
  test('es-ES browser on / stays on /', async ({ browser, baseURL }) => {
    test.skip(!LOCALES.includes('en'), 'English root is not in this build');
    const ctx = await browser.newContext({ locale: 'es-ES', baseURL });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.waitForTimeout(1500);
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await ctx.close();
  });
  test('a remembered other language does not move the next visit', async ({ browser, baseURL }) => {
    const l = LOCALES.find((x) => x !== 'en');
    test.skip(!l, 'needs a prefixed locale');
    const ctx = await browser.newContext({ locale: 'fr-FR', baseURL });
    const page = await ctx.newPage();
    await page.goto(at(l!, '/'));
    await page.evaluate(() => localStorage.setItem('t2f:lang', 'es'));
    await page.goto(at(l!, '/countries/'));
    await page.waitForTimeout(1500);
    expect(new URL(page.url()).pathname).toBe(`${prefix(l!)}/countries/`);
    await ctx.close();
  });
});
