// Мапа на телефоні (пакет 5.4): справжній дотик (CDP) на 390 × 844 зі сповільненням CPU у 4 рази.
// 1) тап по поясу — чи відкривається вікно під мапою й чи прокручується сторінка до нього;
// 2) щипок і рух двома пальцями — кадри за секунду й найдовший кадр.
// Запуск: node scripts/prelaunch/map-perf.mjs <адреса головної або /countries/> [--cpu 4]
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'https://time2fest.com/';
const ci = process.argv.indexOf('--cpu');
const cpu = ci > 0 ? Number(process.argv[ci + 1]) : 4;
// --fresh: підказка жестів не знята (перший візит) — тап має пройти крізь неї.
const fresh = process.argv.includes('--fresh');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true });
if (!fresh) await ctx.addInitScript(() => {
  try {
    localStorage.setItem('t2f:map-wheel-hint', '1');
    document.cookie = 't2f_map_hint=1; path=/';
  } catch {
    // сховище недоступне — підказка просто покажеться
  }
});
const page = await ctx.newPage();
await page.goto(url, { waitUntil: 'networkidle' });
const cdp = await ctx.newCDPSession(page);
await page.locator('#map, [data-zone-map]').first().scrollIntoViewIfNeeded();
await page.waitForSelector('[data-zone-map-scroll]', { timeout: 20000 });
const box0 = page.locator('[data-zone-map-scroll]');
await box0.evaluate((el) => el.scrollIntoView({ block: 'start' }));
await page.evaluate(() => window.scrollBy(0, -80));
await page.waitForTimeout(4000); // підказка жестів, якщо є
// Зняти підказку жестів, якщо ще висить.
const g = page.locator('[data-map-gesture]');
if (!fresh && (await g.count())) await g.first().click({ force: true }).catch(() => {});
await page.waitForTimeout(500);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });

const b = await box0.boundingBox();
const touch = (type, points) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

// 1) Тап по поясу (Європа, приблизно UTC+1).
const scrollBefore = await page.evaluate(() => window.scrollY);
const tx = b.x + b.width * 0.53;
const ty = b.y + b.height * 0.3;
await touch('touchStart', [[tx, ty]]);
await touch('touchEnd', []);
await page.waitForTimeout(2500);
const tap = await page.evaluate(() => {
  const panel = [...document.querySelectorAll('[role="region"][aria-label], section[aria-label]')].find((x) => /^(Time zone|Country|Часовий пояс|Країна|Пояс)/i.test(x.getAttribute('aria-label') ?? ''));
  const r = panel?.getBoundingClientRect();
  return { opened: Boolean(panel), label: panel?.getAttribute('aria-label') ?? null, top: r ? Math.round(r.top) : null, scrollY: window.scrollY };
});
console.log(JSON.stringify({ fresh, hintShown: await g.count(), tap: { ...tap, scrolled: tap.scrollY - scrollBefore } }));

// Назад до мапи.
await box0.evaluate((el) => el.scrollIntoView({ block: 'center' }));
await page.waitForTimeout(800);
const c = await box0.boundingBox();
const cx = c.x + c.width / 2;
const cy = c.y + c.height / 2;

// 2) Щипок і рух: 90 кроків по 16 мс; кадри рахує requestAnimationFrame.
await page.evaluate(() => {
  window.__frames = [];
  let last = performance.now();
  const loop = (t) => {
    window.__frames.push(t - last);
    last = t;
    if (window.__frames.length < 100000) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});
const t0 = Date.now();
await touch('touchStart', [[cx - 20, cy], [cx + 20, cy]]);
for (let i = 1; i <= 45; i++) {
  const d = 20 + i * 2.2;
  await touch('touchMove', [[cx - d, cy], [cx + d, cy]]);
  await page.waitForTimeout(16);
}
for (let i = 1; i <= 45; i++) {
  const d = 119;
  const dx = i * 2;
  await touch('touchMove', [[cx - d + dx, cy + i], [cx + d + dx, cy + i]]);
  await page.waitForTimeout(16);
}
await touch('touchEnd', []);
const ms = Date.now() - t0;
await page.waitForTimeout(300);
const frames = await page.evaluate(() => window.__frames.splice(1));
const busy = frames.filter((f) => f > 0);
const total = busy.reduce((a, f) => a + f, 0);
const sorted = [...busy].sort((a, b) => a - b);
const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
const long = busy.filter((f) => f > 50).length;
const view = await page.evaluate(() => document.querySelector('[data-zone-map-scroll] svg')?.getAttribute('viewBox'));
console.log(
  JSON.stringify({
    url,
    cpu,
    gestureMs: ms,
    frames: busy.length,
    fps: Math.round((busy.length / total) * 1000 * 10) / 10,
    p95FrameMs: Math.round(p95),
    maxFrameMs: Math.round(sorted.at(-1) ?? 0),
    framesOver50ms: long,
    viewBox: view,
  }),
);
await browser.close();
