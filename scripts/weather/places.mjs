// Місця для погоди на сценах: data/schedule.json → workers/edge/src/weatherPlaces.json. Запуск: node scripts/weather/places.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** `країна@пояс` - головне місто; неголовні міста поясу - `країна@пояс#місто`. Значення - [широта, довгота]. */
export function weatherPlaces(schedule) {
  const out = {};
  for (const z of schedule.zones) {
    for (const c of z.countries) {
      const main = c.cities.find((x) => x.isCountryMain) ?? c.cities[0];
      for (const city of c.cities) {
        const { x, y } = city.mapPoint;
        const at = [Number((90 - y * 180).toFixed(2)), Number((x * 360 - 180).toFixed(2))];
        out[city === main ? `${c.iso}@${z.id}` : `${c.iso}@${z.id}#${city.id}`] = at;
      }
    }
  }
  return out;
}

export const PLACES_FILE = 'workers/edge/src/weatherPlaces.json';
export const render = (places) => `{\n${Object.entries(places).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const places = weatherPlaces(JSON.parse(readFileSync('data/schedule.json', 'utf8')));
  writeFileSync(PLACES_FILE, render(places));
  console.log(`${Object.keys(places).length} місць`);
}
