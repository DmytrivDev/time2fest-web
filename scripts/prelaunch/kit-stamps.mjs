// Штампи наборів країн (затверджені печатки з піктограмою) → сайт (правки власника 2026-12-27, пункти 8-9).
// Усі печатки наборів мають одну будову: кільця, «НОВИЙ РІК 2027» по дузі, напис знизу й піктограма. Кільця й тексти малює
// `components/stamp/KitStamp.tsx` шрифтом сторінки (у SVG набору вшито ≈ 50 КБ шрифту на мову), а тут з кожного набору беремо
// лише своє: піктограму — у `content/prelaunch/scenes/<ключ>-stamp.svg` (збірка кладе в `/scenes/`, `scripts/scene-files.mjs`)
// і написи 4 мовами з підігнаним розміром — у `content/prelaunch/scenes/stamps.json` (ключ — як в `index.json`).
// Перезапуск після зміни набору: `node scripts/prelaunch/kit-stamps.mjs`. Тека панелі — `T2F_DASHBOARD` (типово `../dashboard`).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..', '..');
const dashboard = path.resolve(process.env.T2F_DASHBOARD ?? path.join(root, '..', 'dashboard'));
const kitsDir = path.join(dashboard, 'data', 'country-kits');
const scenesDir = path.join(root, 'content', 'prelaunch', 'scenes');
const LANGS = ['uk', 'en', 'es', 'fr'];
/** Колір печатки — `--color-highlight`: піктограма приходить картинкою, `currentColor` туди не доходить. */
const INK = '#FCE286';

const kits = JSON.parse(fs.readFileSync(path.join(dashboard, 'data', 'country-kits.json'), 'utf8'));
const keys = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(scenesDir, 'index.json'), 'utf8')).scenes));

/** `BR/utc-4/stamp.png` → `BR@utc-0400`; головний пояс — під ключем країни (як `keyOfPath` у `scene-raster.mjs`). */
function keyOfPath(p) {
  const parts = p.split('/');
  if (parts.length === 2) return parts[0];
  const m = /^utc([+-])(\d{1,4})$/.exec(parts[1]);
  const zone = m && `utc${m[1]}${m[2].length <= 2 ? `${m[2].padStart(2, '0')}00` : m[2].padStart(4, '0')}`;
  const full = [parts[0], zone, ...parts.slice(2, -1)].join('@');
  return keys.has(full) ? full : parts[0];
}

const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&#39;/g, '’');
const out = {};
const problems = [];
for (const kit of kits) {
  if ((!['approved', 'published'].includes(kit.status) && !kit.ordered) || !kit.stamp?.preview) continue;
  const key = keyOfPath(kit.stamp.preview);
  if (!keys.has(key) || out[key]) {
    problems.push(`${kit.stamp.preview} → ${key}: ${out[key] ? 'другий штамп на ключ' : 'немає ключа в index.json'}`);
    continue;
  }
  const dir = path.dirname(path.join(kitsDir, kit.stamp.preview));
  const caps = {};
  let icon;
  for (const lang of LANGS) {
    const svg = fs.readFileSync(path.join(dir, `stamp-${lang}.svg`), 'utf8');
    const low = [...svg.matchAll(/<text font-size="([\d.]+)"[^>]*letter-spacing="([\d.]+)"[^>]*data-arc="54"[^>]*><textPath[^>]*>([^<]+)</g)];
    const art = /<g transform="(translate\([^)]+\) scale\([^)]+\))" stroke-width="([\d.]+)"><path d="([^"]+)"\/><\/g>/.exec(svg);
    if (low.length !== 1 || !art) {
      problems.push(`${key} ${lang}: незнайома будова печатки`);
      continue;
    }
    const [, size, spacing, text] = low[0];
    // Звичайний розмір — просто рядок; підігнаний під довгу назву — [напис, розмір, міжлітерний].
    caps[lang] = size === '10' && spacing === '1' ? unescape(text) : [unescape(text), Number(size), Number(spacing)];
    icon ??= art;
  }
  if (!icon) continue;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 130 130"><g transform="${icon[1]}" fill="none" stroke="${INK}" stroke-width="${icon[2]}" stroke-linecap="round" stroke-linejoin="round"><path d="${icon[3]}"/></g></svg>\n`;
  const file = `${key.replace(/@/g, '-')}-stamp.svg`;
  fs.writeFileSync(path.join(scenesDir, file), svg);
  out[key] = { v: crypto.createHash('sha1').update(svg).digest('hex').slice(0, 8), ...caps };
}

const missing = [...keys].filter((k) => !out[k]);
const lines = Object.keys(out).sort().map((k) => `    ${JSON.stringify(k)}: ${JSON.stringify(out[k])}`);
fs.writeFileSync(
  path.join(scenesDir, 'stamps.json'),
  `{\n  "_about": "Печатки наборів: ключ як в index.json → версія піктограми (<ключ>-stamp.svg) і нижній напис 4 мовами ([напис, розмір, міжлітерний], якщо підігнано). Генерує scripts/prelaunch/kit-stamps.mjs — руками не правити.",\n  "stamps": {\n${lines.join(',\n')}\n  }\n}\n`,
);
console.log(`kit-stamps: печаток ${lines.length}, без печатки ${missing.length}`);
for (const p of [...problems, ...missing.map((k) => `немає печатки: ${k}`)]) console.error(`kit-stamps: ${p}`);
if (problems.length || missing.length) process.exit(1);
