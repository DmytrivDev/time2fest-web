/**
 * Ігри не важать нічого для решти сайту: жодна сторінка поза `/games/` не бере файл із їхнім кодом чи стилями. Збирач зливає
 * малі файли стилів у спільні, тож видно це лише в готовій збірці (28.12.2026 так потрапили на всі сторінки стилі хаба).
 * Викликають `scripts/prelaunch/check.mjs` (стан «до свята») і `scripts/site/check.mjs` («свято»).
 */
/** Мітки: `--t2f-games` стоїть у стилях ігор (`components/games/games.css` → рядок у їхньому скрипті), ключ сховища й testid - у скриптах ігор. */
const MARK = /--t2f-games|t2f:games|games-(?:score|result|order|map|value|summary)\b/;
const ASSET = /_next\/static\/[^"'\\\s)]+?\.(?:js|css)/g;
const isGamePage = (rel) => /^(?:(?:uk|es|fr)\/)?games\//.test(rel);

/**
 * @param {string[]} files усі файли збірки (шляхи з `/`)
 * @param {(rel: string) => string} read
 * @returns {string[]} помилки
 */
export function gamesLeaks(files, read) {
  const own = new Set(files.filter((f) => /_next\/static\/.+\.(?:js|css)$/.test(f) && MARK.test(read(f))).map((f) => f.slice(f.indexOf('_next/'))));
  const pages = files.filter((f) => f.endsWith('.html') && !f.includes('_next/'));
  const leaks = new Map();
  let used = 0;
  for (const f of pages) {
    const hit = new Set((read(f).match(ASSET) ?? []).filter((a) => own.has(a)));
    if (isGamePage(f)) used += hit.size ? 1 : 0;
    else for (const a of hit) leaks.set(a, [...(leaks.get(a) ?? []), f]);
  }
  const errors = [...leaks].map(([a, on]) => `код або стилі ігор на інших сторінках: ${a} (${on.length} стор., напр. /${on[0]})`);
  // Мітки зникли - перевірка сліпа, а не зелена.
  if (pages.some(isGamePage) && !used) errors.push('сторінки ігор є, а файлів з мітками ігор немає: онови мітки в scripts/games/isolation.mjs');
  return errors;
}
