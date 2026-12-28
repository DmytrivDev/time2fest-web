/**
 * «Ігри» (`/games/`): кожну гру зіграно до результату на телефоні, англійською й українською. Погоду підставляє тест: файл
 * `/weather.json` віддає лише Worker сайту. Проєкт `i18n` (`playwright.http.config.ts`); локально - `T2F_E2E_BASE`.
 */
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { expect, test } from '../fixtures/youtube-stub';
import { cookiesAnswered } from '../fixtures/cookieConsent';
import { LOCALES, at } from './_lib';

const KEYS = [...new Set(readFileSync('workers/edge/src/weatherPlaces.json', 'utf8').match(/[A-Z]{2}@utc[^"]*/g))];
const KINDS = ['rain', 'snow', 'cloud', 'sun', 'thunder', 'heavy-snow'];
const mockWeather = (page: Page) =>
  page.route('**/weather.json', (r) => r.fulfill({ json: { v: 1, places: Object.fromEntries(KEYS.map((k, i) => [k, [i % 30, KINDS[i % KINDS.length], Date.now() / 1000 - 600]])) } }));

const phase = (page: Page) => page.locator('[data-game]').getAttribute('data-phase');
const main = (page: Page) => page.locator('[data-game] button[data-variant="coral"]');

/** Відкриває гру, ставить налаштування (рядок → значення за порядком) і починає. */
async function begin(page: Page, url: string, settings: [row: number, option: number][]) {
  await page.goto(url);
  // Сторінка оживає не одразу, а позначка `data-hydrated` є лише в передстартовій збірці: тиснемо, доки налаштування не відкриються.
  const change = page.locator('[data-game] button[aria-expanded]');
  await expect(async () => {
    if ((await change.getAttribute('aria-expanded')) !== 'true') await change.click();
    await expect(change).toHaveAttribute('aria-expanded', 'true', { timeout: 500 });
  }).toPass();
  // Тиснемо видимий підпис без `force`: панель відкривається плавно, і Playwright чекає, доки вона стане на місце.
  for (const [row, option] of settings) {
    const choice = page.locator('[data-game] fieldset').nth(row).locator('label').nth(option);
    await choice.click();
    await expect(choice.locator('input')).toBeChecked();
  }
  await main(page).click();
  await expect(page.locator('[data-phase="play"]')).toBeVisible();
}

/** Відповідає на всі питання; кожне закінчується кнопкою «Далі». */
async function playOut(page: Page, answer: () => Promise<void>): Promise<number> {
  let n = 0;
  while ((await phase(page)) === 'play') {
    await answer();
    await expect(page.locator('[data-testid="games-score"]')).toBeVisible();
    await main(page).click();
    n++;
  }
  await expect(page.getByTestId('games-result')).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'ширина сторінки').toBeLessThanOrEqual(376);
  return n;
}

for (const l of LOCALES.filter((x) => x === 'en' || x === 'uk')) {
  test.describe(`games in ${l}`, () => {
    test.use({ viewport: { width: 375, height: 812 } });
    test.describe.configure({ timeout: 90_000 });
    test.beforeEach(async ({ page, ytStub }) => {
      void ytStub;
      await cookiesAnswered(page);
      await mockWeather(page);
    });

    test('хаб веде до кожної гри', async ({ page }) => {
      await page.goto(at(l, '/games/'));
      const cards = page.locator('[data-game-card]');
      await expect(cards).toHaveCount(4);
      expect(await cards.evaluateAll((all) => all.map((a) => new URL((a as HTMLAnchorElement).href).pathname))).toEqual(['scene', 'new-year-order', 'temperature', 'weather'].map((g) => at(l, `/games/${g}/`)));
    });

    test('«Вгадай сцену»: 4 варіанти', async ({ page }) => {
      await begin(page, at(l, '/games/scene/'), [[1, 1]]);
      expect(await playOut(page, async () => {
        await expect(page.locator('button[data-unit]')).toHaveCount(4);
        await page.locator('button[data-unit]').first().click();
      })).toBe(8);
      await expect(page.getByTestId('games-more').locator('a')).toHaveCount(4);
      await expect(page.locator('[data-game] nav a')).toHaveAttribute('href', at(l, '/games/'));
      await page.locator('[data-action="game-share"]').click();
      const card = page.locator('[data-window="O-SHARE"]');
      await expect(card.locator('[data-row="preview"]')).toHaveAttribute('aria-busy', 'false');
      expect(decodeURIComponent((await card.locator('a[href*="wa.me"]').getAttribute('href'))!)).toContain(at(l, '/games/scene/'));
    });

    test('«Вгадай сцену»: введення - дві підказки звужують список, третя помилка показує відповідь', async ({ page }) => {
      await begin(page, at(l, '/games/scene/'), [[0, 1], [1, 1]]);
      const options = page.locator('[role="option"]');
      await expect.poll(() => options.count()).toBeGreaterThan(250);
      const field = page.getByRole('combobox');
      expect(await field.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
      // Назва будь-якою з 4 мов.
      await field.fill('Alemania');
      await expect(options.first()).toHaveAttribute('data-unit', 'DE');
      await field.fill('');
      let before = await options.count();
      const dontKnow = page.locator('[role="combobox"]').locator('xpath=../following-sibling::button[1]');
      for (let i = 0; i < 2; i++) {
        await dontKnow.click();
        await expect.poll(() => options.count()).toBeLessThan(before);
        before = await options.count();
        expect(before).toBeGreaterThan(0);
      }
      await dontKnow.click();
      await expect(options).toHaveCount(0);
      await expect(page.locator('[data-game] p[data-right="false"]')).toBeVisible();
    });

    test('«Розстав за Новим роком»: картка стає на місце, решта розсувається; ряд або список; гра до кінця', async ({ page }) => {
      await begin(page, at(l, '/games/new-year-order/'), [[1, 1]]);
      const cards = page.locator('[data-card]');
      const order = () => cards.evaluateAll((all) => all.map((c) => (c as HTMLElement).dataset.card));
      const [a, b, c, d] = await order();
      await cards.nth(0).click();
      await cards.nth(1).click();
      await expect.poll(order).toEqual([b, a, c, d]);
      await page.waitForTimeout(350);
      // Комп'ютер - один ряд, телефон - список згори вниз (власник 28.12.2026).
      const phone = (page.viewportSize()?.width ?? 0) < 768;
      expect(new Set(await cards.evaluateAll((all) => all.map((c) => Math.round(c.getBoundingClientRect().top)))).size, 'ряд або список').toBe(phone ? 4 : 1);
      const from = (await cards.nth(0).boundingBox())!;
      const to = (await cards.nth(3).boundingBox())!;
      await page.mouse.move(from.x + 40, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 5 });
      // Ще в повітрі: решта роз'їхалась і лишила вільне місце.
      await expect(cards.nth(3).locator('b')).toHaveText('3');
      await page.mouse.up();
      await expect.poll(order).toEqual([a, c, d, b]);
      expect(await playOut(page, () => main(page).click())).toBe(8);
    });

    test('«Вгадай температуру»: підказки й повзунок', async ({ page }) => {
      await begin(page, at(l, '/games/temperature/'), [[1, 1], [2, 0]]);
      await page.locator('[data-hint="first"]').click();
      await page.locator('[data-hint="map"]').click();
      await expect(page.getByTestId('games-map')).toBeVisible();
      await page.locator('input[type="range"]').fill('21');
      await expect(page.getByTestId('games-value')).toHaveText('21°C');
      expect(await playOut(page, () => main(page).click())).toBe(8);
    });

    test('«Вгадай погоду»: три відповіді, результат', async ({ page }) => {
      await begin(page, at(l, '/games/weather/'), [[0, 1]]);
      expect(await playOut(page, async () => {
        await expect(page.locator('[data-sky]')).toHaveCount(3);
        await page.locator('[data-sky="rain"]').click();
      })).toBe(8);
    });
  });
}

test('погоди немає - добре слово, а не порожня гра', async ({ page, ytStub }) => {
  void ytStub;
  const l = LOCALES[0]!;
  await page.route('**/weather.json', (r) => r.fulfill({ status: 503, body: '' }));
  await page.goto(at(l, '/games/weather/'));
  await expect(async () => {
    if ((await phase(page)) === 'welcome') await main(page).click();
    await expect(page.locator('[data-phase="unavailable"] h2')).toBeVisible({ timeout: 1000 });
  }).toPass();
});
