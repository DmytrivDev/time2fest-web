// Сцени наборів країн (SVG) у статичну збірку: `content/prelaunch/scenes/*.svg` → `<out>/scenes/`.
// Демо: листівка «Поділитися кімнатою» (`components/room/hooks/useRoomPostcard.ts`) бере сцени з `/scenes/`, а копіювала їх
// лише передстартова збірка — на демо був 404 (2026-12-07). Використання: `node scripts/copy_scenes.mjs out-demo`.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(root, process.argv[2] ?? 'out-demo');
const src = path.join(root, 'content', 'prelaunch', 'scenes');
if (!fs.existsSync(out)) throw new Error(`copy_scenes: немає теки ${out}`);
fs.mkdirSync(path.join(out, 'scenes'), { recursive: true });
let n = 0;
for (const f of fs.readdirSync(src)) {
  if (!/\.(svg|webp)$/.test(f)) continue;
  fs.copyFileSync(path.join(src, f), path.join(out, 'scenes', f));
  n += 1;
}
console.log(`copy_scenes: ${n} SVG → ${path.relative(root, path.join(out, 'scenes'))}`);
