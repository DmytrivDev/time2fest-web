// Сцени наборів країн у статичну збірку: `content/prelaunch/scenes/` → `<out>/scenes/` (webp растру; SVG — лише без растру,
// `scripts/scene-files.mjs`).
// Демо: листівка «Поділитися кімнатою» (`components/room/hooks/useRoomPostcard.ts`) бере сцени з `/scenes/`, а копіювала їх
// лише передстартова збірка — на демо був 404 (2026-12-07). Використання: `node scripts/copy_scenes.mjs out-demo`.
import fs from 'node:fs';
import path from 'node:path';
import { copyScenes } from './scene-files.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(root, process.argv[2] ?? 'out-demo');
const src = path.join(root, 'content', 'prelaunch', 'scenes');
if (!fs.existsSync(out)) throw new Error(`copy_scenes: немає теки ${out}`);
const n = copyScenes(src, out);
console.log(`copy_scenes: ${n} файлів → ${path.relative(root, path.join(out, 'scenes'))}`);
