/**
 * Місто поясу гостя мовою сторінки (правка власника 2026-12-18): «за твоїм часом (Київ)», «Північ о 12:00 · Київ» —
 * не латиницею, якщо є переклад. Перевіряємо всі пояси IANA для uk, es, fr.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import type { Dataset } from '@/lib/data/types';
import { viewerCityLabel, zoneCatalogCity } from '@/lib/i18n/zoneCity';

type Cities = Pick<Dataset, 'citiesById'>;
const names = (l: string) => JSON.parse(readFileSync(join(process.cwd(), `data/prelaunch/names/${l}.json`), 'utf8')).cities as Record<string, string>;
/** Каталог мовою `l`: ті самі міста, назви — з `data/prelaunch/names/<мова>.json` (як збирає сайт). */
const catalog = (dict: Record<string, string>): Cities => ({
  citiesById: new Map(getData().cities.map((c) => [c.id, { ...c, name: { uk: dict[c.id] ?? c.name.uk } }])),
});
const UK: Cities = { citiesById: getData().citiesById };
const BY_LOCALE: Record<string, Cities> = { uk: UK, en: catalog(names('en')), es: catalog(names('es')), fr: catalog(names('fr')) };
const ZONES = [...(Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone'), 'Europe/Kiev', 'Asia/Saigon', 'Asia/Calcutta'];

describe('viewer city label', () => {
  it('Kyiv in the language of the page', () => {
    expect(viewerCityLabel('Europe/Kyiv', UK)).toBe('Київ');
    expect(viewerCityLabel('Europe/Kiev', UK)).toBe('Київ');
    expect(viewerCityLabel('Europe/London', UK)).toBe(getData().citiesById.get('london')!.name.uk);
    expect(viewerCityLabel('America/New_York', BY_LOCALE.es)).toBe(names('es')['new-york']);
  });

  it('uk, es and fr never show the English name of a city that has a translation', () => {
    const wrong: string[] = [];
    let translated = 0;
    for (const zone of ZONES) {
      const en = zoneCatalogCity(zone, BY_LOCALE.en!);
      if (!en) continue;
      for (const l of ['uk', 'es', 'fr']) {
        const local = zoneCatalogCity(zone, BY_LOCALE[l]!);
        const label = viewerCityLabel(zone, BY_LOCALE[l]!);
        if (local && local !== en) {
          translated += 1;
          if (label !== local) wrong.push(`${l} ${zone}: «${label}», expected «${local}»`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(translated).toBeGreaterThan(20);
  });

  it('a zone with no city in the catalogue keeps the IANA name (no empty label)', () => {
    expect(viewerCityLabel('America/Argentina/Ushuaia', UK)).toBe('Ushuaia');
  });
});
