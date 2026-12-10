/**
 * SPEC-25 W39 · AC-4, SPEC-24 W25 · AC-28: a country page opens on its zone by its own address (UAE, a one-zone country;
 * a US zone page; Australia/Perth) in every locale. The zone is the page, not `?zone=` (the base address only redirects,
 * see `zone-pages.spec.ts`).
 */
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/youtube-stub';
import { LOCALES, at } from './_lib';

const CASES = [
  // One-zone country: no zone tabs, the page still opens on its zone.
  { path: '/country/united-arab-emirates/', label: null, zone: null },
  { path: '/country/united-states/california-nevada/', label: /UTC[−-]8/, zone: 'utc-0800' },
  { path: '/country/australia/perth/', label: /UTC\+8/, zone: 'utc+0800' },
];

/** Phone: the zone sits in a dialog button of the country row; desktop: the current zone tab in the header. */
const selectedZone = (page: Page) =>
  (page.viewportSize()?.width ?? 1440) < 700
    ? page.locator('[data-country-row] button[aria-haspopup="dialog"]')
    : page.locator('[data-country-header] [data-zone-option][aria-current="page"]');

for (const l of LOCALES) {
  for (const c of CASES) {
    test(`${l}: ${c.path} opens its zone`, async ({ page, ytStub }) => {
      void ytStub;
      const res = await page.goto(at(l, c.path));
      expect(res?.status()).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', l);
      await expect(page.locator('main').first()).toBeVisible();
      const phone = (page.viewportSize()?.width ?? 1440) < 700;
      // Desktop tabs: the current tab carries the zone id (the US tab label has no UTC text, the group label has it).
      if (c.zone && !phone) await expect(selectedZone(page)).toHaveAttribute('data-zone-option', c.zone, { timeout: 20_000 });
      else if (c.label) await expect(selectedZone(page)).toContainText(c.label, { timeout: 20_000 });
      else await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(at(l, c.path));
    });
  }
}
