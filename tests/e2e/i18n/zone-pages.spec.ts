/**
 * SPEC-24 W26 · AC-13, AC-28, AC-30, AC-34: a country with several zones is one page per zone. Zone tabs are links
 * (`data-zone-option`, `aria-current="page"`), the language switch keeps the page, the base address falls back to a zone
 * page (full site: client redirect; prelaunch: `_redirects`, so this part needs the assembled int build), the US holds
 * 15 regions in one row grouped by zone with a separator, new city events are on the map, China is one zone.
 * Runs in the `i18n` project (assembled int build, `i18n-e2e` job).
 */
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/youtube-stub';
import { LOCALES, MENU_BUTTON, PILL, at, type L } from './_lib';

const AU = '/country/australia/';
const US = '/country/united-states/';
const TABS = '[data-country-header] [data-zone-links]';
const TAB = `${TABS} [data-zone-option]`;
/** The locale used by the single-locale checks (Ukrainian when built, like the other i18n specs). */
const L0: L = LOCALES.includes('uk') ? 'uk' : LOCALES[0]!;
/** The zone pages of the US in tab order (SPEC-24 А3: by midnight, the main region first inside a zone). */
const US_PAGES = [
  'new-york', 'new-england', 'capital-region', 'southeast', 'great-lakes',
  'chicago', 'texas', 'deep-south', 'great-plains',
  'rocky-mountains', 'desert-southwest',
  'california-nevada', 'pacific-northwest',
  'alaska', 'hawaii',
];

const pathOf = (page: Page) => new URL(page.url()).pathname;

/**
 * Головна: прокрутити до мапи поясів і дочекатися точок міст. Геометрія мапи вантажиться, лише коли мапа наближається до
 * екрана (`useGeometry`, SC-001); на святковій головній повного сайту (SPEC-22b) мапа стоїть серед блоків time2fest.com,
 * далеко під першим екраном, тож без прокрутки точок немає. Прокрутка — у повторі: блоки головної приходять окремим шматком.
 */
async function openHomeMap(page: Page) {
  await page.goto(at(L0, '/'));
  await expect(async () => {
    await page.locator('[data-zone-map]').scrollIntoViewIfNeeded({ timeout: 5000 });
    await expect(page.locator('[data-zone-map] [data-city]').first()).toBeAttached({ timeout: 3000 });
  }).toPass({ timeout: 25_000 });
}

test.describe('tabs are links', () => {
  for (const l of LOCALES) {
    test(`${l}: Australia tabs are <a> links, aria-current marks the page, a click opens that zone`, async ({ page, ytStub }) => {
      void ytStub;
      await page.goto(at(l, `${AU}perth/`));
      const tabs = page.locator(TAB);
      await expect(tabs).toHaveCount(6, { timeout: 20_000 });
      // every tab is a link to a page of the country, none is a radio any more
      for (const el of await tabs.all()) {
        expect(await el.evaluate((n) => n.tagName)).toBe('A');
        await expect(el).toHaveAttribute('href', new RegExp(`${at(l, AU)}[a-z-]+/$`));
        await expect(el).not.toHaveAttribute('role', 'radio');
      }
      await expect(page.locator(`${TAB}[aria-current="page"]`)).toHaveCount(1);
      await expect(page.locator(`${TAB}[data-zone-option="utc+0800"]`)).toHaveAttribute('aria-current', 'page');
      const sydney = page.locator(`${TAB}[data-zone-option="utc+1100"]`);
      await expect(sydney).toHaveAttribute('href', at(l, `${AU}sydney/`));
      await sydney.click();
      await page.waitForURL((u) => u.pathname === at(l, `${AU}sydney/`), { timeout: 30_000 });
      await expect(page.locator(`${TAB}[data-zone-option="utc+1100"]`)).toHaveAttribute('aria-current', 'page');
      await expect(page.locator(`${TAB}[aria-current="page"]`)).toHaveCount(1);
    });
  }
});

test.describe('language switch keeps the zone page', () => {
  const from = L0;
  const to = LOCALES.find((l) => l !== from);
  test(`${from} -> ${to}: /country/australia/perth/`, async ({ page, ytStub }) => {
    void ytStub;
    test.skip(!to, 'needs two built locales');
    const path = `${AU}perth/`;
    await page.goto(at(from, path));
    await expect(page.locator('main').first()).toBeVisible();
    await page.locator(MENU_BUTTON).click();
    await expect(page.getByRole('dialog').first()).toBeVisible();
    await Promise.all([
      page.waitForURL((u) => u.pathname === at(to!, path), { timeout: 30_000 }),
      page.locator('[data-menu-body]').getByRole('link', { name: PILL[to!] }).click(),
    ]);
    await expect(page.locator('html')).toHaveAttribute('lang', to!);
    await expect(page.locator(`${TAB}[data-zone-option="utc+0800"]`)).toHaveAttribute('aria-current', 'page', { timeout: 20_000 });
  });
});

test.describe('base address falls back to a zone page (full site, client redirect; CI int build)', () => {
  const CASES: { name: string; from: string; to: string }[] = [
    { name: 'no query -> the main page', from: AU, to: `${AU}sydney/` },
    { name: '?zone= -> the first page of that zone', from: `${AU}?zone=${encodeURIComponent('utc+0800')}`, to: `${AU}perth/` },
    { name: 'US ?zone= -> the first page of that zone', from: `${US}?zone=${encodeURIComponent('utc-0800')}`, to: `${US}california-nevada/` },
    { name: '?e= -> the page of that event, ?e= kept', from: `${AU}?e=evt_perth_2027`, to: `${AU}perth/?e=evt_perth_2027` },
    { name: 'an event of another country -> the main page', from: `${US}?e=evt_perth_2027`, to: `${US}new-york/` },
    { name: 'an unknown zone -> the main page', from: `${US}?zone=utc%2B0300`, to: `${US}new-york/` },
  ];
  for (const c of CASES) {
    test(`${L0}: ${c.name}`, async ({ page, ytStub }) => {
      void ytStub;
      await page.goto(at(L0, c.from));
      await page.waitForURL((u) => u.pathname + u.search === at(L0, c.to), { timeout: 30_000 });
      await expect(page.locator('html')).toHaveAttribute('lang', L0);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });
  }
});

test.describe('United States: 15 regions, one row, grouped by zone', () => {
  test(`${L0}: 15 tabs in page order, one zone label per group, a single row`, async ({ page, ytStub }) => {
    void ytStub;
    await page.goto(at(L0, `${US}texas/`));
    const tabs = page.locator(TAB);
    await expect(tabs).toHaveCount(15, { timeout: 20_000 });
    const hrefs = await tabs.evaluateAll((els) => els.map((e) => new URL((e as HTMLAnchorElement).href).pathname));
    expect(hrefs).toEqual(US_PAGES.map((p) => at(L0, `${US}${p}/`)));
    // The first page of each zone keeps the zone id, the other regions are `<zone>@<region>`.
    const ids = await tabs.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.zoneOption));
    expect(ids[0]).toBe('utc-0500');
    expect(ids[1]).toBe('utc-0500@new-england');
    expect(ids.filter((i) => !i!.includes('@'))).toHaveLength(6);
    await expect(page.locator(`${TAB}[aria-current="page"]`)).toHaveCount(1);
    await expect(page.locator(`${TAB}[data-zone-option="utc-0600@texas"]`)).toHaveAttribute('aria-current', 'page');
    // The separators: one per zone (UTC−5 … UTC−10), carrying the zone label, in the row itself.
    const groups = page.locator(`${TABS} [data-zone-group]`);
    await expect(groups).toHaveCount(6);
    await expect(groups.first()).toHaveText(/UTC[−-]5/);
    // One row: all tabs and separators sit on the same line.
    const tops = await page.locator(`${TAB}, ${TABS} [data-zone-group]`).evaluateAll((els) => els.map((e) => Math.round((e as HTMLElement).getBoundingClientRect().top)));
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);
  });

  test(`${L0}: the tab block is as tall as Australia's at 1440 (same component, no second row)`, async ({ page, ytStub }) => {
    void ytStub;
    const h = async (path: string) => {
      await page.goto(at(L0, path));
      await expect(page.locator(TAB).first()).toBeVisible({ timeout: 20_000 });
      return (await page.locator(TABS).boundingBox())!.height;
    };
    const au = await h(`${AU}perth/`);
    const us = await h(`${US}texas/`);
    expect(au).toBeGreaterThan(0);
    expect(Math.abs(us - au)).toBeLessThanOrEqual(0.5);
  });

  test.describe('phone 375', () => {
    test.use({ viewport: { width: 375, height: 812 } });
    test(`${L0}: the country row is as tall as Australia's, nothing overflows, the sheet lists the same groups`, async ({ page, ytStub }) => {
      void ytStub;
      const h = async (path: string) => {
        await page.goto(at(L0, path));
        const row = page.locator('[data-country-row]').first();
        await expect(row).toBeVisible({ timeout: 20_000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
        return (await row.boundingBox())!.height;
      };
      const au = await h(`${AU}perth/`);
      const us = await h(`${US}texas/`);
      expect(Math.abs(us - au)).toBeLessThanOrEqual(0.5);
      const sheet = page.locator('[data-zone-links]'); // the phone has no header tabs: the only list is the sheet's
      // The button works once the page is hydrated: click until the sheet is open.
      await expect(async () => {
        if (!(await sheet.count())) await page.locator('[data-country-row] button[aria-haspopup="dialog"]').click();
        await expect(sheet).toHaveCount(1, { timeout: 2000 });
      }).toPass({ timeout: 20_000 });
      await expect(sheet.locator('[data-zone-option]')).toHaveCount(15);
      await expect(sheet.locator('[data-zone-group]')).toHaveCount(6);
      await expect(sheet.locator('[data-zone-option][aria-current="page"]')).toHaveCount(1);
    });
  });
});

test.describe('new city events and China', () => {
  test(`${L0}: the new US city is on the map and its region page opens on its tab`, async ({ page, ytStub }) => {
    void ytStub;
    await openHomeMap(page);
    // New US region cities are dots without a name label (AC-30, В15: «нові точки на мапі — без підписів»).
    for (const city of ['nashville', 'dallas']) {
      await expect(page.locator(`[data-zone-map] [data-city="${city}"]`)).toHaveAttribute('aria-label', /\S/);
      await expect(page.locator(`[data-zone-map] [data-city-name="${city}"]`)).toHaveCount(0);
    }
    await page.goto(at(L0, `${US}deep-south/?e=evt_nashville_2027`));
    await expect(page.locator(`${TAB}[data-zone-option="utc-0600@deep-south"]`)).toHaveAttribute('aria-current', 'page', { timeout: 20_000 });
  });

  test(`${L0}: China is one zone: a plain page, no tabs, no Urumqi`, async ({ page, ytStub, request }) => {
    void ytStub;
    const res = await page.goto(at(L0, '/country/china/'));
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(pathOf(page)).toBe(at(L0, '/country/china/'));
    await expect(page.locator('[data-country-header] [data-zone-option]')).toHaveCount(0);
    expect((await request.get(at(L0, '/country/china/urumqi/'))).status()).toBe(404);
    // Міста Китаю — не точки мапи (`MAP_CITY_IDS`); Урумчі немає ні точкою, ні в даних.
    await openHomeMap(page);
    await expect(page.locator('[data-zone-map] [data-city="urumqi"]')).toHaveCount(0);
  });
});
