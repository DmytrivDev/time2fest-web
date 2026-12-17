// Які файли `content/prelaunch/scenes/` іде в статичну збірку (`/scenes/`): усі webp растру (`raster.json`) і SVG лише тих
// ключів `index.json`, що ще без растру. SVG з растром сайт не показує (`lib/prelaunch/kits.ts`), тож у збірку не йде.
import fs from 'node:fs';
import path from 'node:path';

export function sceneFilesToShip(scenesDir) {
  const read = (f) => (fs.existsSync(path.join(scenesDir, f)) ? JSON.parse(fs.readFileSync(path.join(scenesDir, f), 'utf8')).scenes : {});
  const index = read('index.json');
  const raster = read('raster.json');
  const files = new Set();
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
