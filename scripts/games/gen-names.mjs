// Назви країн і міст усіма мовами для пошуку в грі «Вгадай сцену» → content/games/search-names.json.
// Запуск: node scripts/games/gen-names.mjs (свіжість перевіряє tests/unit/games/data.test.ts).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
export const NAMES_FILE = 'content/games/search-names.json';

/** `countries` і `cities`: код → назви [en, uk, es, fr] без повторів. */
export function searchNames() {
  const [en, es, fr] = ['en', 'es', 'fr'].map((l) => read(`data/prelaunch/names/${l}.json`));
  const all = (group, id, uk) => [...new Set([en[group][id], uk, es[group][id], fr[group][id]].filter(Boolean))];
  const countries = Object.fromEntries(read('data/countries.json').countries.map((c) => [c.iso, all('countries', c.iso, c.name.uk)]));
  const cities = {};
  for (const z of read('data/schedule.json').zones) for (const c of z.countries) for (const t of c.cities) cities[t.id] = all('cities', t.id, t.name.uk);
  return { countries, cities };
}

const rows = (o) => Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
export const render = ({ countries, cities }) => `{\n "countries": {\n${rows(countries)}\n },\n "cities": {\n${rows(cities)}\n }\n}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(NAMES_FILE, render(searchNames()));
