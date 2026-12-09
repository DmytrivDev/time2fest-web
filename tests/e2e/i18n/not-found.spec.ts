/**
 * SPEC-25 W39 · AC-9: an unknown address shows the 404 page in the language of its prefix (en without a prefix).
 * The per-locale 404 is served by `server/scripts/serve-int.mjs` (W12); the page keeps the prefix in `<html lang>`.
 */
import { expect, test } from '../fixtures/youtube-stub';
import { HTML_LANG, LOCALES, at } from './_lib';

for (const l of LOCALES) {
  test(`${l}: unknown address -> 404 in ${l}`, async ({ page, ytStub }) => {
    void ytStub;
    const res = await page.goto(at(l, '/nema/'));
    expect(res?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', HTML_LANG[l]);
    await expect(page.locator('main').first()).toBeVisible();
  });
}

test('the 404 pages differ by language (titles and headings are not shared)', async ({ page, ytStub }) => {
  void ytStub;
  test.skip(LOCALES.length < 2, 'needs two locales');
  const seen = new Map<string, string>();
  for (const l of LOCALES) {
    await page.goto(at(l, '/nema/'));
    const h = (await page.locator('h1').first().innerText()).trim();
    expect(h, `h1 of ${l}`).not.toBe('');
    expect(seen.get(h), `${l} and ${seen.get(h)} show the same 404 heading`).toBeUndefined();
    seen.set(h, l);
  }
});
