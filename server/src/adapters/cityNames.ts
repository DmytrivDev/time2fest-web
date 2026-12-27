/** Names of the catalog cities in en/es/fr: `data/prelaunch/names/<locale>.json` of the image (the site's own names), read once. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const byLocale = new Map<string, Readonly<Record<string, string>>>();

function read(locale: string): Readonly<Record<string, string>> {
  const file = `../data/prelaunch/names/${locale}.json`;
  for (const at of [path.resolve(/* turbopackIgnore: true */ process.cwd(), file), path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..', file)]) {
    try {
      return (JSON.parse(fs.readFileSync(at, 'utf8')) as { cities?: Record<string, string> }).cities ?? {};
    } catch {
      // the next place
    }
  }
  return {};
}

/** `undefined` for Ukrainian (the catalog has it), an unknown city or a missing file: the caller shows the country alone. */
export function siteCityName(locale: 'en' | 'es' | 'fr', cityId: string): string | undefined {
  let names = byLocale.get(locale);
  if (names === undefined) byLocale.set(locale, (names = read(locale)));
  return names[cityId] || undefined;
}
