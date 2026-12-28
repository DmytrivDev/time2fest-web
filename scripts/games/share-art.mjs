// Картинки ігор для «Поділитися» і прев'ю посилань: public/share/games/<гра>.jpg, 1200 × 630 - та сама картинка, що на «Іграх».
// Запуск, коли картинку гри змінено: node scripts/games/share-art.mjs [адреса сайту з /games/]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'https://time2fest.com';
const OUT = 'public/share/games';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 2 });
await page.goto(`${base}/games/`);
for (const game of ['scene', 'order', 'temperature', 'weather']) {
  await page.evaluate(async (g) => {
    document.getElementById('art')?.remove();
    const box = Object.assign(document.createElement('div'), { id: 'art' });
    box.style.cssText = 'position:fixed;inset:0 auto auto 0;width:600px;height:315px;z-index:99999;font-size:16px';
    const art = document.querySelector(`[data-art="${g}"]`).cloneNode(true);
    const img = art.querySelector('img');
    const full = img.srcset.split(',').pop().trim().split(' ')[0];
    img.removeAttribute('srcset');
    img.loading = 'eager';
    img.src = full;
    box.append(art);
    document.body.append(box);
    await img.decode();
    await Promise.all([...art.querySelectorAll('img')].map((i) => i.decode()));
  }, game);
  await page.screenshot({ path: `${OUT}/${game}.jpg`, type: 'jpeg', quality: 90, clip: { x: 0, y: 0, width: 600, height: 315 } });
}
await browser.close();
