/** The events of `data/schedule.json` as the live air knows them, with their country (SPEC-21b tests). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LiveEvent } from '../../src/domain/live/moment';

interface Schedule {
  zones: { id: string; countries: { iso: string; cities: { events: { id: string; midnightUtc: string; isMainCelebration?: boolean }[] }[] }[] }[];
}

export function scheduleEvents(): LiveEvent[] {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data/schedule.json');
  return (JSON.parse(fs.readFileSync(file, 'utf8')) as Schedule).zones.flatMap((z) =>
    z.countries.flatMap((c) =>
      c.cities.flatMap((ci) =>
        ci.events.map((e) => ({ eventId: e.id, zoneId: z.id, moment: Date.parse(e.midnightUtc), nonMidnight: false, hidden: false, country: c.iso, main: e.isMainCelebration === true })),
      ),
    ),
  );
}
