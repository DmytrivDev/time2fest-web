/**
 * SPEC-25 W39 · AC-29, EC-14: no button, pill, tab or label whose text runs out of its box, on every [А2] page of every
 * locale at 375 and 1440 px. A finding is a control, label or badge whose text boxes reach more than 1 px outside the element's own box
 * (ellipsis-truncated text and text inside an inner scroller or `overflow: hidden` element are skipped; visually hidden `sr-only` text is skipped). Findings are real defects: the spec fails and prints them.
 */
import { expect, test } from '../fixtures/youtube-stub';
import { LOCALES, PAGES, at } from './_lib';

const WIDTHS = [375, 1440] as const;
// Controls, plus short labels and badges (leaf elements only: a wrapper's own width is not a text problem).
const CONTROLS = '[data-menu-body] a[hreflang], button, [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="menuitem"], [role="option"], a[class*="pill" i], a[class*="btn" i], a[class*="button" i], a[class*="tab" i], a[class*="chip" i], [class*="chip" i], [class*="pill" i], label';
const LEAVES = '[class*="badge" i], [class*="label" i], [class*="tag" i]';

interface Finding {
  tag: string;
  text: string;
  cls: string;
  box: number;
  textWidth: number;
}

for (const l of LOCALES) {
  test.describe(`overflow in ${l}`, () => {
    test.describe.configure({ timeout: 120_000 });
    for (const w of WIDTHS) {
      for (const p of PAGES) {
        test(`${w}px ${at(l, p)}`, async ({ page, ytStub }) => {
          void ytStub;
          await page.setViewportSize({ width: w, height: w === 375 ? 812 : 900 });
          await page.goto(at(l, p));
          await expect(page.locator('main').first()).toBeVisible();
          await page.waitForTimeout(1200);
          // The frame is still there after the page came alive (2026-12-24: the header was in the file and vanished in the browser).
          if (!p.startsWith('/tv/')) {
            await expect(page.locator('header').first(), `header on ${at(l, p)}`).toBeVisible();
            await expect(page.locator('footer').first(), `footer on ${at(l, p)}`).toBeAttached();
          }
          if (p === '/pass/') await expect(page.locator('[data-block="pass-buy"]').getByRole('button').first(), 'pass form').toBeVisible();
          // The page itself is never wider than the screen: a phone then zooms out and the fixed cookie banner slides off it (2026-12-23).
          expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width on ${at(l, p)} at ${w}px`).toBeLessThanOrEqual(w + 1);
          const findings = await page.evaluate(
            ({ controls, leaves }) => {
              const out: Finding[] = [];
              // A scroller or a deliberate clip (overflow hidden/clip on an inner element, e.g. a fading one-line city name) is that element's own business.
              const scrolls = (n: Element) => ['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(n).overflowX);
              const seen = new Set<Element>();
              const candidates = [...document.querySelectorAll<HTMLElement>(controls), ...[...document.querySelectorAll<HTMLElement>(leaves)].filter((e) => e.children.length === 0)];
              for (const el of candidates) {
                if (seen.has(el)) continue;
                seen.add(el);
                const r = el.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) continue;
                const cs = getComputedStyle(el);
                if (cs.visibility === 'hidden' || cs.display === 'none' || cs.textOverflow === 'ellipsis') continue;
                if (el.closest('[aria-hidden="true"], iframe, svg, .sr-only, [class*="sr-only"]')) continue;
                // Text outside the box: the union of the element's text boxes against its own box (text inside a scroller is skipped).
                const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                let left = Infinity;
                let right = -Infinity;
                for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                  if (!(n.textContent ?? '').trim()) continue;
                  // Not judged: text inside an inner scroller or clip, visually hidden text, deliberately ellipsized text.
                  let skip = false;
                  for (let p = n.parentElement; p; p = p.parentElement) {
                    if (p.classList.contains('sr-only') || p.getAttribute('aria-hidden') === 'true') skip = true;
                    if (p !== el && (scrolls(p) || getComputedStyle(p).textOverflow === 'ellipsis')) skip = true;
                    if (p === el) break;
                  }
                  if (skip) continue;
                  const range = document.createRange();
                  range.selectNodeContents(n);
                  for (const q of range.getClientRects()) {
                    if (q.width === 0) continue;
                    left = Math.min(left, q.left);
                    right = Math.max(right, q.right);
                  }
                }
                if (right === -Infinity) continue;
                if (right > r.right + 1 || left < r.left - 1) {
                  out.push({ tag: el.tagName.toLowerCase(), text: (el.textContent ?? '').trim().slice(0, 60), cls: String(el.className).slice(0, 60), box: Math.round(r.width), textWidth: Math.round(right - left) } as Finding);
                }
              }
              return out;
            },
            { controls: CONTROLS, leaves: LEAVES },
          );
          const unique = [...new Map(findings.map((f) => [`${f.tag}|${f.text}`, f])).values()];
          expect(unique, `text outside its box on ${at(l, p)} at ${w}px`).toEqual([]);
        });
      }
    }
  });
}

