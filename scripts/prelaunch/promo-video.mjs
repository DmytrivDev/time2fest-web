// Ролик «Що таке Time2Fest» на передстартовий сайт: одна мова за запуск.
//   node scripts/prelaunch/promo-video.mjs <мова> <файл ролика з відеосесії> [--poster <секунда>] [--dry-run]
//   приклад: node scripts/prelaunch/promo-video.mjs uk ../video/out/f8/film-uk-v8.mp4 --poster 15
//
// Без втрати якості (рішення власника 2026-12-07): ролик НЕ перекодовується. ffmpeg лише ріже його на сегменти HLS
// (`-c copy`: відео й звук байт у байт як у відеосесії) — бо Worker Static Assets приймають файл не більше 25 МіБ,
// а цілий ролик ≈ 60 МБ. Сегменти ріжуться по ключових кадрах (у рендерах Remotion — до 8,3 с, ≈ 2–4 МБ на сегмент).
// Safari й iOS грають HLS самі; решта браузерів — через hls.js, який сторінка підвантажує лише біля цієї секції.
//
// Що робить:
//   1. content/prelaunch/media/what/<назва>/index.m3u8 + init.mp4 + seg-000.m4s… (fMP4; `.ts` не годиться — це
//      розширення TypeScript для tsc/eslint/збірки; на сайті — /media/what/<назва>/…);
//      назва — від вихідного файла: `film-uk-v8.mp4` → `what-uk-v8`. Нова версія ролика = нова назва: `/media/*`
//      кешується на добу, тож стара адреса показувала б людям старий ролик.
//   2. Постер — кадр секунди `--poster` (типово 15: «Time2Fest: Новий рік від першого до останнього»), WebP 1920 px.
//   3. Записує `video:what:<мова>` у data/prelaunch/media.json і видаляє попередню версію цієї мови.
//   Якщо будь-який сегмент ≥ 25 МіБ — падає й нічого не міняє.
// Далі — звичайний шлях передстартового сайту: збірка, перевірка, коміт, деплой (docs/site/prelaunch-home.md).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MEDIA_JSON = path.join(ROOT, 'data', 'prelaunch', 'media.json');
const DIR = path.join(ROOT, 'content', 'prelaunch', 'media', 'what');
const LOCALES = ['en', 'uk', 'es', 'fr'];
const LIMIT = 25 * 1024 * 1024;

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const [locale, srcArg] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--poster');
const dry = args.includes('--dry-run');
const posterAt = Number(flag('--poster') ?? 15);
if (!LOCALES.includes(locale) || !srcArg) {
  console.error('promo-video: node scripts/prelaunch/promo-video.mjs <en|uk|es|fr> <ролик.mp4> [--poster <с>] [--dry-run]');
  process.exit(1);
}
const src = path.resolve(srcArg);
if (!fs.existsSync(src)) {
  console.error(`promo-video: немає файла ${src}`);
  process.exit(1);
}

const run = (cmd, a, cwd) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', cwd });
  if (r.status !== 0) {
    console.error(`promo-video: ${cmd} впав\n${r.stderr}`);
    process.exit(1);
  }
  return r.stdout;
};

const codecs = run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', src]).split(/[\s,]+/).filter(Boolean);
if (!codecs.includes('h264') || !codecs.includes('aac')) {
  console.error(`promo-video: потрібен H.264 + AAC (браузери грають лише їх у HLS), а тут: ${codecs.join(', ')}`);
  process.exit(1);
}
const base = path.basename(src, path.extname(src)).replace(/^film-/, '').replace(new RegExp(`^${locale}-?`), '');
const name = `what-${locale}${base ? `-${base}` : ''}`;
const posterName = `${name}-poster.webp`;
console.log(`promo-video: ${locale} · ${path.basename(src)} → content/prelaunch/media/what/${name}/index.m3u8`);
if (dry) process.exit(0);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-promo-'));
const tmpDir = path.join(tmp, name);
fs.mkdirSync(tmpDir);
run('ffmpeg', [
  '-y', '-v', 'error', '-i', src,
  '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy',
  '-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod',
  '-hls_segment_type', 'fmp4', '-hls_fmp4_init_filename', 'init.mp4',
  '-hls_segment_filename', 'seg-%03d.m4s',
  'index.m3u8',
], tmpDir); // з теки виходу: init.mp4 ffmpeg кладе в поточну теку
const segs = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.m4s'));
const sizes = segs.map((f) => fs.statSync(path.join(tmpDir, f)).size);
const max = Math.max(...sizes);
if (max >= LIMIT) {
  console.error(`promo-video: сегмент ${(max / 1048576).toFixed(1)} МіБ ≥ 25 МіБ — Worker не прийме; нічого не змінено`);
  process.exit(1);
}
run('ffmpeg', ['-y', '-v', 'error', '-ss', String(posterAt), '-i', src, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '90', path.join(tmp, posterName)]);

fs.mkdirSync(DIR, { recursive: true });
// Попередні файли цієї мови (будь-яка версія, і теки HLS, і старі mp4) — геть; нові — на місце.
for (const f of fs.readdirSync(DIR))
  if (f === `what-${locale}` || f.startsWith(`what-${locale}-`) || f.startsWith(`what-${locale}.`))
    fs.rmSync(path.join(DIR, f), { recursive: true, force: true });
fs.cpSync(tmpDir, path.join(DIR, name), { recursive: true });
fs.copyFileSync(path.join(tmp, posterName), path.join(DIR, posterName));
fs.rmSync(tmp, { recursive: true, force: true });

const raw = fs.readFileSync(MEDIA_JSON, 'utf8');
const crlf = raw.includes('\r\n');
const json = JSON.parse(raw);
json.items[`video:what:${locale}`] = {
  kind: 'video',
  src: `/media/what/${name}/index.m3u8`,
  poster: `/media/what/${posterName}`,
  source: path.basename(src),
};
let out = `${JSON.stringify(json, null, 2)}\n`;
if (crlf) out = out.replace(/\n/g, '\r\n');
fs.writeFileSync(MEDIA_JSON, out);
const total = sizes.reduce((a, b) => a + b, 0);
console.log(
  `promo-video: ${segs.length} сегм., разом ${(total / 1048576).toFixed(1)} МіБ, найбільший ${(max / 1048576).toFixed(1)} МіБ; постер — ${posterAt} с; media.json → video:what:${locale}`,
);
