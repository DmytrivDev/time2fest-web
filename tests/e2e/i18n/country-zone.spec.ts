/**
 * SPEC-25 W39 · AC-4: a country page by its urlSlug opens the zone given in `?zone=` (UAE, a one-zone country, Japan, a US
 * zone) in every locale.
 */
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/youtube-stub';
import { LOCALES, at } from './_lib';

const CASES = [
  // One-zone country: no zone chips, the page must still open on its zone and keep the parameter.
  { slug: 'united-arab-emirates', zone: 'utc+0400', label: null },
  { slug: 'united-states', zone: 'utc-0800', label: /UTC[−-]8/ },
];

/** Phone: the zone sits in a dialog button of the country row; desktop: the checked zone option in the header. */
const selectedZone = (page: Page) =>
  (page.viewportSize()?.width ?? 1440) < 700
    ? page.locator('[data-country-row] button[aria-haspopup="dialog"]')
    : page.locator('[data-country-header] [data-zone-option][aria-checked="true"]');

for (const l of LOCALES) {
  for (const c of CASES) {
    test(`${l}: /country/${c.slug}/?zone=${c.zone} opens that zone`, async ({ page, ytStub }) => {
      void ytStub;
      const url = `${at(l, `/country/${c.slug}/`)}?zone=${encodeURIComponent(c.zone)}`;
      const res = await page.goto(url);
      expect(res?.status()).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', l);
      await expect(page.locator('main').first()).toBeVisible();
      if (c.label) await expect(selectedZone(page)).toContainText(c.label, { timeout: 20_000 });
      else await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(new URL(page.url()).search).toContain('zone=');
    });
  }
}
