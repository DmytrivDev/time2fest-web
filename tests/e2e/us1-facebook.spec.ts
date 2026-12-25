/**
 * Трансляція з Facebook (SPEC-21b): картка згоди → «Дозволити» → iframe на місці відео — головна, сторінка країни, вікна
 * кімнати, режим вечірки. До згоди — жодного запиту до facebook.com. Справжнє відтворення тут не перевіряється (заглушка).
 */
import type { Page } from '@playwright/test';
import { expectNothingOverPlayer, expectPlayerMinSize } from './fixtures/geometry';
import { FACEBOOK_IFRAME, installFacebookStub } from './fixtures/facebook-stub';
import { gotoAt } from './fixtures/time';
import { expect, test } from './fixtures/youtube-stub';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
test.describe.configure({ timeout: 90_000 });

const NOW = '2027-01-01T01:50:00+02:00';
const LONDON = ['src_london_1', 'src_london_2', 'src_london_3'];
const GB = '/uk/country/united-kingdom/';
const allow = (page: Page) => page.getByRole('button', { name: 'Дозволити', exact: true });
const frame = (page: Page) => page.locator(FACEBOOK_IFRAME);
/** Знімки для перегляду очима: `FB_SHOTS=<тека>`. */
const shot = async (page: Page, name: string) => {
  if (process.env.FB_SHOTS) await page.screenshot({ path: `${process.env.FB_SHOTS}/${name}-${page.viewportSize()!.width}.png` });
};

async function seedRoom(page: Page, sourceIds: string[]) {
  await page.addInitScript((ids) => {
    if (localStorage.getItem('t2f:guest:v1')) return;
    const windows = ids.map((sourceId, slot) => ({ slot, sourceId, eventId: 'evt_london_2027', pos: slot }));
    localStorage.setItem('t2f:guest:v1', JSON.stringify({ state: { v: 1, id: 'e2e-fb', nightId: '2026-27', room: { windows, soundSlot: 0 } }, version: 1 }));
  }, sourceIds);
}

test.describe('Facebook · телефон і десктоп', () => {
  test.beforeEach(({ page }, info) => {
    void page;
    test.skip(!['phone', 'desktop'].includes(info.project.name), 'телефон і десктоп');
  });

  for (const [name, path] of [['home', '/uk/'], ['country', GB]] as const) {
    test(`${name}: картка → «Дозволити» → iframe; звук — у самому відео`, async ({ page, ytStub }) => {
      const fb = await installFacebookStub(page, LONDON);
      await gotoAt(page, NOW, 0, path);
      await expect(allow(page)).toBeVisible();
      await expect(frame(page)).toHaveCount(0);
      await shot(page, `${name}-1-consent`);
      expect(fb.requests).toEqual([]);
      await allow(page).click();
      await expect(frame(page)).toHaveCount(1);
      await expect(page.frameLocator(FACEBOOK_IFRAME).getByText('Facebook (заглушка)')).toBeVisible();
      expect(fb.requests).toHaveLength(1);
      await expect(page.locator('[data-sound="unavailable"]').filter({ visible: true }).first()).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Звук вмикається в самому відео Facebook' }).first()).toBeVisible();
      await expectPlayerMinSize(page, FACEBOOK_IFRAME);
      await page.waitForTimeout(500);
      await shot(page, `${name}-2-player`);
      await expectNothingOverPlayer(page, { selector: FACEBOOK_IFRAME });
      expect((await ytStub.counters()).created).toBe(0);
    });
  }

  test('кімната: у вікні 2 картка → iframe; кнопки звуку в нього немає, YouTube поруч грає', async ({ page, ytStub }) => {
    const fb = await installFacebookStub(page, ['src_london_2']);
    await seedRoom(page, ['src_london_1', 'src_london_2']);
    await gotoAt(page, NOW, 0, '/uk/room/');
    await ytStub.waitForPlayer();
    const win = page.locator('[data-room-window="1"]');
    await win.scrollIntoViewIfNeeded();
    await expect(allow(page)).toBeVisible();
    await shot(page, 'room-1-consent');
    expect(fb.requests).toEqual([]);
    await allow(page).click();
    await expect(win.locator(FACEBOOK_IFRAME)).toBeVisible();
    await expectPlayerMinSize(page, FACEBOOK_IFRAME);
    await expect(win.getByRole('button', { name: /^Звук/ })).toHaveCount(0);
    await expect(page.locator('[data-room-window="0"]').getByRole('button', { name: /^Звук/ })).toHaveCount(1);
    await page.waitForTimeout(500);
    await shot(page, 'room-2-player');
    await expectNothingOverPlayer(page, { selector: FACEBOOK_IFRAME });
  });
});

test('режим вечірки: сам Facebook не питає; обрана людиною трансляція — картка → iframe, «Звук» неактивний', async ({ page }, info) => {
  test.skip(info.project.name !== 'tv', 'телевізор');
  const fb = await installFacebookStub(page, LONDON);
  await page.addInitScript(() => localStorage.setItem('t2f:tv', JSON.stringify({ state: { show: 'all', welcomed: true }, version: 1 })));
  await gotoAt(page, NOW, 0, '/uk/tv/');
  await expect(page.locator('[data-tv-root]')).toBeVisible();
  await expect(allow(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Змінити трансляцію' }).click();
  await page.locator('[data-tv-stream]').filter({ hasText: 'Еббі-Роуд' }).click();
  await expect(allow(page)).toBeVisible();
  await shot(page, 'party-1-consent');
  expect(fb.requests).toEqual([]);
  await allow(page).click();
  await expect(frame(page)).toHaveCount(1);
  await expect(page.locator('[data-action="sound"]')).toBeDisabled();
  await page.waitForTimeout(500);
  await shot(page, 'party-2-player');
  await expectNothingOverPlayer(page, { selector: FACEBOOK_IFRAME });
});
