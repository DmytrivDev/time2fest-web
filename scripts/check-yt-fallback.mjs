// Перевірка запасного завантажувача YouTube на дзеркалі (2026-12-22): імітуємо смерть зашитої адреси www-widgetapi.js у
// нашій копії `/yt/iframe_api.js` і дивимось, що плеєр усе одно стартує через `/yt/iframe_api.live.js` (Worker), а
// браузер не ходить на youtube.com/iframe_api і не отримує cookies YouTube від завантажувача.
//
// Запуск (після деплою, з web/):
//   node scripts/check-yt-fallback.mjs [адреса сторінки з плеєром] [--mode=dead-hash|primary-error] [--headed]
// За замовчуванням: https://rehearsal.time2fest.com/ і --mode=dead-hash.
//   dead-hash     — копія віддається з хешем `deadbeef` (так виглядає справжня поломка: файл є, ready не настає 8 с);
//   primary-error — сама копія відповідає 404 (гілка onerror, запасний шлях одразу).
// Дзеркало за Cloudflare Access: задай змінні CF_ACCESS_CLIENT_ID і CF_ACCESS_CLIENT_SECRET (сервісний токен) — вони
// додаються лише до запитів на хост сторінки, не на youtube.com.
// Звук вимкнено (--mute-audio). Код виходу 0 — усе добре, 1 — провал (причини в консолі).
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const pageUrl = args.find((a) => !a.startsWith('--')) ?? 'https://rehearsal.time2fest.com/';
const mode = (args.find((a) => a.startsWith('--mode=')) ?? '--mode=dead-hash').slice(7);
const headed = args.includes('--headed');
const origin = new URL(pageUrl).origin;
const access =
  process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET
    ? { 'CF-Access-Client-Id': process.env.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': process.env.CF_ACCESS_CLIENT_SECRET }
    : {};

const browser = await chromium.launch({ headless: !headed, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext();
const seen = { liveStatus: null, liveSource: null, ytIframeApi: 0, deadWidget: 0, loaderCookies: [] };

await context.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  if (url.hostname === 'www.youtube.com' && url.pathname === '/iframe_api') seen.ytIframeApi++;
  if (url.pathname.includes('/s/player/deadbeef/')) {
    seen.deadWidget++;
    return route.fulfill({ status: 404, body: '' });
  }
  if (url.origin !== origin) return route.continue();
  const headers = { ...route.request().headers(), ...access };
  if (url.pathname === '/yt/iframe_api.js') {
    if (mode === 'primary-error') return route.fulfill({ status: 404, body: '' });
    const res = await route.fetch({ headers });
    const body = (await res.text()).replace(/\\\/s\\\/player\\\/[A-Za-z0-9_-]+\\\//, '\\/s\\/player\\/deadbeef\\/');
    return route.fulfill({ response: res, body });
  }
  return route.continue({ headers });
});

context.on('response', async (res) => {
  const url = new URL(res.url());
  if (url.origin === origin && url.pathname === '/yt/iframe_api.live.js') {
    seen.liveStatus = res.status();
    seen.liveSource = res.headers()['x-t2f-yt-loader'] ?? null;
    if (res.headers()['set-cookie']) seen.loaderCookies.push(`live.js: ${res.headers()['set-cookie']}`);
  }
  if (url.hostname === 'www.youtube.com' && url.pathname === '/iframe_api') {
    const sc = res.headers()['set-cookie'];
    if (sc) seen.loaderCookies.push(`youtube.com/iframe_api: ${sc}`);
  }
});

const page = await context.newPage();
const started = Date.now();
await page.goto(pageUrl, { waitUntil: 'domcontentloaded' });
let iframe = null;
try {
  iframe = await page.waitForSelector('iframe[src*="youtube-nocookie.com/embed/"]', { timeout: 40_000, state: 'attached' });
} catch {
  /* нижче — провал */
}
const ms = Date.now() - started;
await page.waitForTimeout(3_000);
const ytCookies = (await context.cookies()).filter((c) => /(^|\.)youtube\.com$/.test(c.domain.replace(/^\./, '')) && !c.domain.includes('nocookie'));
await browser.close();

const problems = [];
if (seen.liveStatus !== 200) problems.push(`/yt/iframe_api.live.js: статус ${seen.liveStatus ?? 'не запитувався'}`);
if (seen.ytIframeApi > 0) problems.push(`браузер ходив на youtube.com/iframe_api (${seen.ytIframeApi} раз)`);
if (seen.loaderCookies.length) problems.push(`Set-Cookie від завантажувача: ${seen.loaderCookies.join(' | ')}`);
if (!iframe) problems.push('iframe плеєра youtube-nocookie не з’явився за 40 с');
if (ytCookies.length) problems.push(`cookies youtube.com у браузері: ${ytCookies.map((c) => `${c.name}@${c.domain}`).join(', ')}`);
if (mode === 'dead-hash' && seen.deadWidget === 0) problems.push('мертвий www-widgetapi.js (deadbeef) не запитувався — імітація не спрацювала');

console.log(`режим: ${mode}; сторінка: ${pageUrl}`);
console.log(`live.js: ${seen.liveStatus} (${seen.liveSource}); плеєр за ${iframe ? `${ms} мс` : '—'}; запитів youtube.com/iframe_api: ${seen.ytIframeApi}`);
if (problems.length) {
  console.log('ПРОВАЛ:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log('OK: плеєр стартував через запасний завантажувач, cookies YouTube від завантажувача немає.');
