/**
 * «Країни» з `?zone=<id поясу>` (посилання «та ще N ›» з головної, «Усі країни поясу ›» зі сторінки країни): пояс
 * розгорнуто, а його рядок стоїть під шапкою — і на телефоні з дотиком (isMobile + hasTouch), і на десктопі.
 * Регресія 2026-12-15: на телефоні сторінка лишалась угорі (плавна прокрутка `scroll-behavior: smooth` не доходила).
 */
import type { Page } from '@playwright/test';
import { devices } from '@playwright/test';
import { expect, test } from '../fixtures/youtube-stub';
import { LOCALES, at } from './_lib';

const ZONE = 'utc+0200';
const l = LOCALES.includes('uk') ? 'uk' : LOCALES[0]!;

/** Рядок поясу: верх відносно вікна, чи розгорнутий, і нижній край липкої шапки. */
const probe = (page: Page) =>
  page.evaluate((zone) => {
    const body = [...document.querySelectorAll('[id]')].find((e) => e.id.endsWith(`-${zone}`));
    const li = body?.closest('li');
    let header = 0;
    for (const el of document.elementsFromPoint(Math.round(innerWidth / 2), 1)) {
      for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
        const pos = getComputedStyle(n).position;
        if (pos === 'sticky' || pos === 'fixed') {
          header = Math.max(header, n.getBoundingClientRect().bottom);
          break;
        }
      }
    }
    return {
      top: li ? Math.round(li.getBoundingClientRect().top) : null,
      expanded: li?.querySelector('[aria-expanded]')?.getAttribute('aria-expanded') ?? null,
      header: Math.round(header),
      scrollY: Math.round(scrollY),
    };
  }, ZONE);

async function expectRowUnderHeader(page: Page) {
  await page.goto(at(l, `/countries/?zone=${encodeURIComponent(ZONE)}`));
  await expect.poll(async () => (await probe(page)).expanded, { timeout: 20_000 }).toBe('true');
  // Рядок — щойно під шапкою (не під нею і не далеко внизу), і сторінку справді прокручено.
  await expect
    .poll(
      async () => {
        const p = await probe(page);
        return p.top !== null && p.scrollY > 300 && p.top >= p.header && p.top <= p.header + 24;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
}

test.describe('phone with touch', () => {
  const { userAgent } = devices['Pixel 5'];
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, userAgent, deviceScaleFactor: 2 });
  test(`${l}: /countries/?zone= puts the zone row under the header`, async ({ page, ytStub }) => {
    void ytStub;
    await expectRowUnderHeader(page);
  });
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test(`${l}: /countries/?zone= puts the zone row under the header`, async ({ page, ytStub }) => {
    void ytStub;
    await expectRowUnderHeader(page);
  });
});
