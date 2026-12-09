/**
 * Передстарт, дрібниці перед Creem: згода на cookies. Плашка з наявного `CookieBanner` — «Налаштувати», «Лише необхідні»,
 * «Прийняти»; у «Налаштуваннях» «Необхідні» (завжди) і «Аналітика» (Plerdy, 2026-12-09, вимкнена); вибір пам’ятається
 * після перезавантаження; «Налаштування cookies» у підвалі відкриває вікно будь-коли; підказка мови чекає, поки плашку
 * не закриють. Збірка й сервер — як у `prelaunch-account.spec.ts`.
 */
import { expect, test } from '@playwright/test';
import { runAxe } from '../fixtures/axe';
import { SERVER, SKIP_REASON } from '../fixtures/serverClock';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
test.describe.configure({ timeout: 120_000 });
test.skip(!SERVER, SKIP_REASON);

const banner = (page: import('@playwright/test').Page) => page.locator('[data-cookie-banner]');
const stored = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (JSON.parse(localStorage.getItem('t2f:guest:v1') ?? '{}') as { state?: { consent?: Record<string, boolean> } }).state?.consent ?? null);

test('cookies: плашка, «Налаштувати» з аналітикою вимкненою, вибір пам’ятається, «Налаштування cookies» у підвалі', async ({ page }) => {
  await page.goto('/uk/');
  await expect(banner(page)).toBeVisible();
  await expect(banner(page)).toContainText('Необхідні — завжди: вхід (зокрема через Google), пристрій, мова й налаштування. Аналітику Plerdy (кліки, прокрутка, записи сеансів) вмикаємо лише з твоєї згоди. Реклами немає.');
  await expect(page.locator('[data-lang-hint]')).toHaveCount(0);
  const axe = await runAxe(page);
  expect(axe.map((x) => x.id)).toEqual([]);

  await banner(page).getByRole('button', { name: 'Налаштувати' }).click();
  await expect(banner(page)).toHaveCount(0);
  const win = page.locator('[data-window="O-COOKIES"]');
  await expect(win).toBeVisible();
  await expect(win.locator('[data-category]')).toHaveCount(2);
  await expect(win.locator('[data-category="necessary"]').getByRole('switch')).toBeDisabled();
  await expect(win.locator('[data-category="necessary"]').getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  await expect(win.locator('[data-category="analytics"]').getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  await win.getByRole('button', { name: 'Зберегти вибір' }).click();
  await expect(win).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
  expect(await stored(page)).toMatchObject({ answered: true, analytics: false, marketing: false, facebookVideo: false });

  await page.reload();
  await expect(page.locator('footer')).toBeVisible();
  await expect(banner(page)).toHaveCount(0);

  await page.locator('footer').getByRole('button', { name: 'Налаштування cookies' }).click();
  await expect(page.locator('[data-window="O-COOKIES"]')).toBeVisible();
});

test('cookies: «Прийняти» вмикає аналітику, × — лише необхідні; плашка кожною мовою', async ({ page }) => {
  await page.goto('/uk/pricing/');
  await banner(page).getByRole('button', { name: 'Прийняти' }).click();
  await expect(banner(page)).toHaveCount(0);
  expect(await stored(page)).toMatchObject({ answered: true, analytics: true, marketing: false, facebookVideo: false });

  const texts: Record<string, string> = {
    en: 'Necessary ones are always on',
    es: 'Las necesarias siempre',
    fr: 'Les nécessaires sont toujours actifs',
  };
  for (const [loc, text] of Object.entries(texts)) {
    await page.evaluate(() => localStorage.removeItem('t2f:guest:v1'));
    await page.goto(loc === 'en' ? '/' : `/${loc}/`); // домен: англійська — без префікса
    await expect(banner(page)).toContainText(text);
    await banner(page).locator('button[aria-label]').last().click(); // ×
    await expect(banner(page)).toHaveCount(0);
    expect(await stored(page)).toMatchObject({ answered: true, analytics: false, facebookVideo: false });
  }
});
