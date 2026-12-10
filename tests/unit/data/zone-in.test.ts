/**
 * SPEC-24 [А4]: заголовок неголовної сторінки поясу — «Новий рік у <місті>». Кожна така сторінка (не регіон США) має форму
 * «у …» 4 мовами в `data/prelaunch/zone-in.json`, і зайвих ключів немає.
 */
import { describe, expect, it } from 'vitest';
import zoneIn from '@/data/prelaunch/zone-in.json';
import { countryPageModels } from '../../../scripts/prelaunch/zone-pages.mjs';

type Page = { main: boolean; regionId?: string; cityIds: string[] };
const LOCALES = ['uk', 'en', 'es', 'fr'] as const;
const forms = (zoneIn as { cities: Record<string, Record<string, string>> }).cities;
const leads = (countryPageModels() as { multi: boolean; pages: Page[] }[])
  .filter((c) => c.multi)
  .flatMap((c) => c.pages.filter((p) => !p.main && !p.regionId).map((p) => p.cityIds[0]!));

describe('zone-in.json', () => {
  it('has a 4-locale form for every non-main zone page', () => {
    for (const id of leads) for (const l of LOCALES) expect(forms[id]?.[l]?.trim(), `${id}.${l}`).toBeTruthy();
  });
  it('has no keys without a zone page', () => {
    expect(Object.keys(forms).filter((k) => !leads.includes(k))).toEqual([]);
  });
});
