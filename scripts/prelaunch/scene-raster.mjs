// Растрові сцени наборів країн (Nano Banana 3, рішення власника 2026-12-17/18) → сайт.
// Бере затверджені `scene2` з панелі (`dashboard/data/country-kits.json`, `scene2.status: approved`), стискає кожну в webp
// (повна 1920 — `<stem>.webp`, мала 800 — `<stem>-sm.webp`; `<stem>` — як у SVG з `index.json`: `JP-wide`, `BR-utc-0400-wide`)
// і пише `content/prelaunch/scenes/raster.json`: ключ одиниці (як в `index.json`) → адреси й кольори верху неба й низу води.
// Сайт показує растр замість SVG для кожного ключа з `raster.json` (`lib/prelaunch/kits.ts`).
// Перезапуск після зміни сцени на панелі: `node scripts/prelaunch/scene-raster.mjs` — незмінені файли пропускаються (sha1 джерела).
// Покриття: кожен ключ `index.json` має мати растр; інакше код 1 і список відсутніх.
// Шлях до панелі: `T2F_DASHBOARD` (тека `dashboard/`), типово — `../dashboard` від кореня сайту.
// Інший checkout сайту (worktree публікації): `T2F_WEB_ROOT` — куди писати webp і raster.json (sharp — з цієї копії).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(process.env.T2F_WEB_ROOT ?? path.join(import.meta.dirname, '..', '..'));
const dashboard = path.resolve(process.env.T2F_DASHBOARD ?? path.join(import.meta.dirname, '..', '..', '..', 'dashboard'));
const kitsDir = path.join(dashboard, 'data', 'country-kits');
const scenesDir = path.join(root, 'content', 'prelaunch', 'scenes');
const outJson = path.join(scenesDir, 'raster.json');
// sharp — залежність next (ставиться разом із ним); окремо в package.json не додаємо.
const sharp = createRequire(createRequire(import.meta.url).resolve('next/package.json'))('sharp');

const FULL = { width: 1920, quality: 80 };
const SMALL = { width: 800, quality: 75 };

const kits = JSON.parse(fs.readFileSync(path.join(dashboard, 'data', 'country-kits.json'), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(scenesDir, 'index.json'), 'utf8')).scenes;
const prev = fs.existsSync(outJson) ? JSON.parse(fs.readFileSync(outJson, 'utf8')).scenes : {};

/** Тека поясу панелі (`utc-4`, `utc+930`, `utc+1345`) → пояс ключа сайту (`utc-0400`, `utc+0930`, `utc+1345`). */
export function zoneOfDir(dir) {
  const m = /^utc([+-])(\d{1,4})$/.exec(dir);
  if (!m) return null;
  const d = m[2].length <= 2 ? `${m[2].padStart(2, '0')}00` : m[2].padStart(4, '0');
  return `utc${m[1]}${d}`;
}

/**
 * Шлях сцени панелі → ключ `index.json`. `JP/scene-ai.jpg` → `JP`; `BR/utc-4/…` → `BR@utc-0400`;
 * `US/utc-5/new-england/…` → `US@utc-0500@new-england`. Головний пояс країни в `index.json` — під ключем країни (`NZ`, `US`).
 */
export function keyOfPath(p, keys) {
  const parts = p.split('/');
  const iso = parts[0];
  if (parts.length === 2) return iso;
  const zone = zoneOfDir(parts[1]);
  const full = [iso, zone, ...parts.slice(2, -1)].join('@');
  return keys.has(full) ? full : iso;
}

const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Середній колір смуги кадру (верх неба чи низ води) — тло вузької рамки над і під смугою сцени. */
async function bandColor(file, top, height) {
  // `stats()` рахує вхід конвеєра, а не результат `extract` — тому спершу вирізати смугу в буфер.
  const band = await sharp(file).extract({ left: 0, top, width: FULL.width, height }).toBuffer();
  const { channels } = await sharp(band).stats();
  return hex(channels[0].mean, channels[1].mean, channels[2].mean);
}

const keys = new Set(Object.keys(index));
const out = {};
const problems = [];
let written = 0;
for (const kit of kits) {
  const s2 = kit.scene2;
  // `ordered` — пряме доручення власника викласти сцену (дата й слова), доки він не натиснув «Готово» на панелі.
  if (!s2 || (s2.status !== 'approved' && !kit.ordered) || !s2.path) continue;
  const key = keyOfPath(s2.path, keys);
  const entry = index[key];
  if (!entry) {
    problems.push(`немає ключа в index.json: ${s2.path} → ${key}`);
    continue;
  }
  if (out[key]) {
    problems.push(`дві сцени на ключ ${key}: ${out[key].from} і ${s2.path}`);
    continue;
  }
  const src = path.join(kitsDir, s2.path);
  if (!fs.existsSync(src)) {
    problems.push(`немає файла ${s2.path}`);
    continue;
  }
  const svgSrc = typeof entry === 'string' ? entry : entry.src;
  const stem = path.basename(svgSrc).replace(/\.svg$/, '');
  const sha = crypto.createHash('sha1').update(fs.readFileSync(src)).digest('hex').slice(0, 12);
  const fullName = `${stem}.webp`;
  const smallName = `${stem}-sm.webp`;
  const fresh =
    prev[key]?.sha === sha &&
    fs.existsSync(path.join(scenesDir, fullName)) &&
    fs.existsSync(path.join(scenesDir, smallName));
  let { sky, water, width, height } = prev[key] ?? {};
  if (!fresh) {
    const img = sharp(src).resize({ width: FULL.width, withoutEnlargement: true });
    const full = await img.clone().webp({ quality: FULL.quality, effort: 6 }).toBuffer({ resolveWithObject: true });
    fs.writeFileSync(path.join(scenesDir, fullName), full.data);
    await sharp(src).resize({ width: SMALL.width }).webp({ quality: SMALL.quality, effort: 6 }).toFile(path.join(scenesDir, smallName));
    width = full.info.width;
    height = full.info.height;
    written += 1;
  }
  if (!fresh || !sky || !water) {
    const band = Math.max(4, Math.round(height * 0.03));
    const png = await sharp(src).resize({ width: FULL.width }).png().toBuffer();
    sky = await bandColor(png, 0, band);
    water = await bandColor(png, height - band, band);
  }
  out[key] = { src: `/scenes/${fullName}`, small: `/scenes/${smallName}`, width, height, sky, water, sha, from: s2.path };
}

const missing = [...keys].filter((k) => !out[k]);
const sorted = Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
fs.writeFileSync(
  outJson,
  `${JSON.stringify(
    {
      _about:
        'Растрові сцени (scene2 з панелі, Nano Banana 3): ключ як в index.json → webp 1920 (src) і 800 (small), кольори неба й води. Генерує scripts/prelaunch/scene-raster.mjs — руками не правити.',
      scenes: sorted,
    },
    null,
    2,
  )}\n`.replace(/\n/g, '\r\n'), // файли сайту — CRLF (як publish-apply)
);

// Файли webp, яких більше немає в raster.json (сцену прибрали чи перейменували ключ), — прибрати.
const live = new Set(Object.values(sorted).flatMap((e) => [path.basename(e.src), path.basename(e.small)]));
let removed = 0;
for (const f of fs.readdirSync(scenesDir))
  if (f.endsWith('.webp') && !live.has(f)) {
    fs.rmSync(path.join(scenesDir, f));
    removed += 1;
  }

const bytes = (re) =>
  fs
    .readdirSync(scenesDir)
    .filter((f) => re.test(f))
    .reduce((n, f) => n + fs.statSync(path.join(scenesDir, f)).size, 0);
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(
  `scene-raster: ключів у index.json ${keys.size}, з растром ${Object.keys(sorted).length}, відсутніх ${missing.length}; ` +
    `перезаписано ${written}, прибрано зайвих ${removed}`,
);
console.log(
  `scene-raster: webp 1920 — ${kb(bytes(/-wide\.webp$/))}, webp 800 — ${kb(bytes(/-sm\.webp$/))}, SVG (у збірку не йдуть, де є растр) — ${kb(bytes(/\.svg$/))}`,
);
for (const p of problems) console.error(`scene-raster: ${p}`);
if (missing.length) console.error(`scene-raster: без растру — ${missing.join(', ')}`);
if (missing.length || problems.length) process.exit(1);
