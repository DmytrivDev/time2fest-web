/**
 * SPEC-25 W39 · AC-7: on every [А2] page of every locale, each same-origin link stays in the page's language (prefix; English
 * has none) except the language switchers (`a[hreflang]`, the "other languages" links of the legal pages), and each target
 * exists (HEAD 200 against the served build).
 */
import { expect, test } from '../fixtures/youtube-stub';
import { LOCALES, PAGES, at, type L } from './_lib';

const PREFIXED = /^\/(uk|es|fr)(\/|$)/;
const checked = new Map<string, number>();

function inLanguage(path: string, l: L): boolean {
  if (/^\/(api|_next)\//.test(path)) return true;
  if (l === 'en') return !PREFIXED.test(path);
  return path === `/${l}` || path.startsWith(`/${l}/`);
}

for (const l of LOCALES) {
  test.describe(`links in ${l}`, () => {
    test.describe.configure({ timeout: 120_000 });
    for (const p of PAGES) {
      test(`${at(l, p)}`, async ({ page, request, baseURL, ytStub }) => {
        void ytStub;
        await page.goto(at(l, p));
        await expect(page.locator('main').first()).toBeVisible();
        await page.waitForTimeout(800);
        const origin = new URL(baseURL as string).origin;
        const hrefs = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLAnchorElement>('a[href]:not([hreflang])')].map((a) => a.getAttribute('href') ?? ''),
        );
        const wrong: string[] = [];
        const missing: string[] = [];
        for (const raw of new Set(hrefs)) {
          if (!raw || raw.startsWith('#') || /^(mailto|tel|javascript|data|blob):/i.test(raw)) continue;
          const url = new URL(raw, `${origin}${at(l, p)}`);
          if (url.origin !== origin) continue;
          if (!inLanguage(url.pathname, l)) wrong.push(raw);
          if (/^\/api\//.test(url.pathname)) continue;
          const key = url.pathname;
          if (!checked.has(key)) {
            const res = await request.head(`${origin}${key}`);
            checked.set(key, res.status());
          }
          if (checked.get(key) !== 200) missing.push(`${raw} -> ${checked.get(key)}`);
        }
        expect(wrong, `links out of the ${l} address scheme on ${at(l, p)}`).toEqual([]);
        expect(missing, `links to a missing target on ${at(l, p)}`).toEqual([]);
      });
    }
  });
}
