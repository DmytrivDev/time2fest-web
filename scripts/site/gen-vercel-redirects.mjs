// Демо (Vercel): 301 з основ країн з кількома поясами на основну сторінку (SPEC-24 AC-8, W14). Демо лишає каталожні slug
// (`urlSlugOf` при `IS_DEMO_BUILD`), тож адреса — `/country/<каталожний slug>/`. Запуск: `node scripts/site/gen-vercel-redirects.mjs`
// переписує у `vercel.json` усі правила основ (решту правил лишає); `--check` лише звіряє (код 1, якщо файл застарів).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { countryPageModels } from '../prelaunch/zone-pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

/** Правила основ для демо: `{ source, destination, permanent: true }`, із рискою й без. */
export function demoZoneRedirects() {
  const catalog = new Map(readJson('data/countries.json').countries.map((c) => [c.iso, c.slug]));
  const rules = [];
  for (const m of countryPageModels().filter((x) => x.multi)) {
    const slug = catalog.get(m.iso);
    if (!slug) continue;
    const to = m.pages.find((p) => p.main).path.replace(`/country/${m.urlSlug}/`, `/country/${slug}/`);
    for (const source of [`/country/${slug}`, `/country/${slug}/`]) rules.push({ source, destination: to, permanent: true });
  }
  return rules;
}

/** `vercel.json` з актуальними правилами основ (правила з `/country/<slug>` основ замінюються, решта — на місці). */
export function withZoneRedirects(json, zone = demoZoneRedirects()) {
  const sources = new Set(zone.map((r) => r.source));
  const keep = (json.redirects ?? []).filter((r) => !sources.has(r.source));
  return { ...json, redirects: [...keep, ...zone] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = path.join(root, 'vercel.json');
  const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
  const next = `${JSON.stringify(withZoneRedirects(cur), null, 2)}\n`;
  if (process.argv.includes('--check')) {
    const same = JSON.stringify(withZoneRedirects(cur)) === JSON.stringify(cur);
    if (!same) console.error('gen-vercel-redirects: vercel.json застарів — node scripts/site/gen-vercel-redirects.mjs');
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(file, next);
  console.log(`gen-vercel-redirects: ${demoZoneRedirects().length} правил основ у vercel.json`);
}
