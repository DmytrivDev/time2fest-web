// Тло карток «поділитись» штампом і кімнатою: нічне небо з феєрверками (затверджено власником 2026-12-27).
// Малює `fire-bg.html` (кожна іскра - траєкторія з опором повітря й вагою, хвости складаються світлом) у браузері Playwright і
// зберігає `public/share/fire-story.webp` (1080×1920) і `fire-square.webp` (1080×1080). Випадковість - із сталим зерном.
// Запуск (з `web/`): node scripts/share/fire-bg.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.join(import.meta.dirname, '..', '..');
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(pathToFileURL(path.join(import.meta.dirname, 'fire-bg.html')).href);
for (const ratio of ['story', 'square']) {
  const url = await page.evaluate((r) => {
    window.S[r]();
    // Нижча якість дає на темному небі видимі сходинки.
    return document.getElementById('c').toDataURL('image/webp', 0.94);
  }, ratio);
  const file = path.join(root, 'public', 'share', `fire-${ratio}.webp`);
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
  console.log(path.relative(root, file), fs.statSync(file).size);
}
await browser.close();
