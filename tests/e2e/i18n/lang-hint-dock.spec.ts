/** Підказка мови на телефоні стоїть над згорнутим чатом і не накриває його кнопку (2026-12-23). */
import { expect, test } from '../fixtures/youtube-stub';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'uk-UA' });

test('a visitor with another browser language can open the chat while the hint is on screen', async ({ page, ytStub }) => {
  void ytStub;
  await page.goto('/');
  const cookies = page.locator('[data-cookie-banner]');
  const hint = page.locator('[data-lang-hint]');
  const dock = page.locator('[data-chat-dock] button').first();
  await expect(cookies.or(hint).first()).toBeVisible({ timeout: 20_000 });
  if (await cookies.count()) await cookies.getByRole('button', { name: 'Necessary only', exact: true }).click();
  await expect(hint).toBeVisible();
  await expect(async () => {
    const h = (await hint.boundingBox())!;
    expect(h.y + h.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);
  }).toPass({ timeout: 5000 });
  await dock.tap();
  await expect(page.locator('html[data-chat-dock-expanded]')).toHaveCount(1);
  await expect(hint).toBeHidden();
});
