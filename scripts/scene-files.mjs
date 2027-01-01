// Які файли `content/prelaunch/scenes/` іде в статичну збірку (`/scenes/`): усі webp растру (`raster.json`) і SVG лише тих
// ключів `index.json`, що ще без растру; і піктограми печаток (`<ключ>-stamp.svg`, `stamps.json`). SVG з растром сайт не показує (`lib/prelaunch/kits.ts`), тож у збірку не йде.
import fs from 'node:fs';
import path from 'node:path';

/** Піктограми печаток наборів (`scripts/prelaunch/kit-stamps.mjs`). */
function stampFiles(scenesDir) {
  const file = path.join(scenesDir, 'stamps.json');
  if (!fs.existsSync(file)) return [];
  return Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).stamps).map((key) => `${key.replace(/@/g, '-')}-stamp.svg`);
}

export function sceneFilesToShip(scenesDir) {
  const read = (f) => (fs.existsSync(path.join(scenesDir, f)) ? JSON.parse(fs.readFileSync(path.join(scenesDir, f), 'utf8')).scenes : {});
  const index = read('index.json');
  const raster = read('raster.json');
  const files = new Set(stampFiles(scenesDir));
  // «Весь світ у 2027» (`components/player/WorldScene.tsx`): сцена не країни, у переліках її немає.
  files.add('world-2027.webp').add('world-2027-small.webp');
  for (const [key, entry] of Object.entries(index)) {
    const r = raster[key];
    if (r) {
      files.add(path.basename(r.src));
      files.add(path.basename(r.small));
    } else files.add(path.basename(typeof entry === 'string' ? entry : entry.src));
  }
  return [...files].filter((f) => fs.existsSync(path.join(scenesDir, f)));
}

/** Копіює сцени у `<out>/scenes/`; повертає кількість файлів. */
export function copyScenes(scenesDir, out) {
  fs.mkdirSync(path.join(out, 'scenes'), { recursive: true });
  const files = sceneFilesToShip(scenesDir);
  for (const f of files) fs.copyFileSync(path.join(scenesDir, f), path.join(out, 'scenes', f));
  return files.length;
}
