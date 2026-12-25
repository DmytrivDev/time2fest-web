/** The cities outside the catalog (SPEC-21b): `data/cities-world.json` of the image, read once at the first use. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCities, type Cities } from '../domain/live/cities';
import type { Alarm } from '../ports';

const FILE = '../data/cities-world.json';
let cities: Cities | null | undefined;

/** Without the file every stream is its event's own city's, and the log says so once. */
export function worldCities(alarm?: Alarm): Cities | undefined {
  if (cities === undefined) {
    cities = null;
    // The server runs in `server/`; the bundled code has no path of its own to rely on.
    for (const file of [path.resolve(/* turbopackIgnore: true */ process.cwd(), FILE), path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..', FILE)]) {
      try {
        cities = createCities(JSON.parse(fs.readFileSync(file, 'utf8')));
        break;
      } catch {
        // the next place
      }
    }
    if (!cities) alarm?.raise({ level: 'log', source: 'live', code: 'cities_missing' });
  }
  return cities ?? undefined;
}
