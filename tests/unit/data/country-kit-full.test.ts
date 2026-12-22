/**
 * SPEC-22b паритет: повний сайт показує той самий вміст країн, що time2fest.com — тексти «Як святкують» з наборів (і в uk),
 * розповідь поясу на сторінці поясу, фото набору з автором, іконки набору. Демо й передстарт — без змін.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { countryHowTo } from '@/components/country/CountryEvents';
import { countryKit } from '@/lib/data/countryKit';
import type { CountriesFile } from '@/lib/data/types';
import { countryPagesOf } from '@/lib/pages/countryPages';
import { kitIcon } from '@/lib/prelaunch/kits';

type Story = { text: string; traditions: { id: string; title: string; text: string; iconId?: string }[] };
const read = <T>(rel: string): T => JSON.parse(readFileSync(resolve(process.cwd(), rel), 'utf8')) as T;
const storiesUk = read<Record<string, Story>>('data/prelaunch/content/uk.json');
const storiesEn = read<Record<string, Story>>('data/prelaunch/content/en.json');
const media = read<{ items: Record<string, { src: string; author?: string; alt?: Record<string, string> }> }>(
  'data/prelaunch/media.json',
).items;
const catalog = read<CountriesFile>('data/countries.json');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('розповіді uk у повній збірці', () => {
  it('uk: «Як святкують» — з набору (Дзьоя-но-кане), назви — з каталогу', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_LOCALE', '');
    vi.stubEnv('NEXT_PUBLIC_PRELAUNCH', '');
    vi.stubEnv('NEXT_PUBLIC_DEMO', '');
    vi.resetModules();
    const { SITE_UK_STORIES, SITE_SOURCES } = await import('@/lib/data/localeSources');
    expect(SITE_SOURCES).toBeNull();
    expect(SITE_UK_STORIES).not.toBeNull();
    const jp = (await import('@/lib/data/load')).getData().countriesByIso.get('JP')!;
    const old = catalog.countries.find((c) => c.iso === 'JP')!;
    expect(jp.howTo.text).toBe(storiesUk.JP!.text);
    expect(jp.howTo.traditions.map((t) => t.title)).toEqual(storiesUk.JP!.traditions.map((t) => t.title));
    expect(jp.howTo.traditions.map((t) => t.title)).not.toContain('Дзя-но-кане');
    expect(jp.name.uk).toBe(old.name.uk);
    expect(jp.slug).toBe(old.slug);
  });

  it('демо, передстарт і en/es/fr — без українських розповідей', async () => {
    const cases: Record<string, string>[] = [
      { NEXT_PUBLIC_ENV: 'test', NEXT_PUBLIC_DEMO: '1' },
      { NEXT_PUBLIC_PRELAUNCH: '1' },
      { NEXT_PUBLIC_SITE_LOCALE: 'en' },
      { NEXT_PUBLIC_SITE_LOCALE: 'es' },
      { NEXT_PUBLIC_SITE_LOCALE: 'fr' },
    ];
    for (const env of cases) {
      vi.unstubAllEnvs();
      for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
      vi.resetModules();
      expect((await import('@/lib/data/localeSources')).SITE_UK_STORIES, JSON.stringify(env)).toBeNull();
    }
  });

  it('демо: каталог країн — англійські розповіді, як було', async () => {
    vi.stubEnv('NEXT_PUBLIC_ENV', 'test');
    vi.stubEnv('NEXT_PUBLIC_DEMO', '1');
    vi.resetModules();
    const jp = (await import('@/lib/data/load')).getData().countriesByIso.get('JP')!;
    expect(jp.howTo.text).toBe(storiesEn.JP!.text);
  });
});

describe('набір сторінки країни (countryKit)', async () => {
  const { getData } = await import('@/lib/data/load');
  const data = getData();
  const zoneKey = Object.keys(storiesUk).find((k) => {
    const iso = k.split('@')[0]!;
    const c = data.countriesByIso.get(iso);
    return k.includes('@') && c && countryPagesOf(data, c).some((p) => p.unitKey === k);
  })!;
  const iso = zoneKey.split('@')[0]!;
  const country = data.countriesByIso.get(iso)!;
  const pages = countryPagesOf(data, country);
  const zonePage = pages.find((p) => p.unitKey === zoneKey)!;
  const mainPage = pages.find((p) => p.main)!;

  it('сторінка поясу — власна розповідь поясу під назвою сторінки', () => {
    const kit = countryKit(iso, zonePage, 'uk', 'Місто', country.name.uk);
    expect(kit.zoneStory?.title).toBe('Місто');
    expect(kit.zoneStory?.text).toBe(storiesUk[zoneKey]!.text);
    expect(kit.zoneStory?.text).not.toBe(storiesUk[iso]!.text);
    expect(kit.zoneStory?.traditions.every((t) => Boolean(t.iconId))).toBe(true);
    const photo = media[`country:${zoneKey}`];
    if (photo) {
      expect(kit.photo?.src).toBe(photo.src);
      expect(kit.photo?.author).toBe(photo.author);
      expect(kit.photo?.alt).toBe(photo.alt?.uk);
    } else {
      expect(kit.photo).toBeUndefined();
    }
  });

  it('основна сторінка — без розповіді поясу, фото країни з підписом мовою сторінки', () => {
    const kit = countryKit(iso, mainPage, 'fr', 'x', country.name.uk);
    expect(kit.zoneStory).toBeUndefined();
    const photo = media[`country:${iso}`]!;
    expect(kit.photo).toMatchObject({ src: photo.src, author: photo.author, alt: photo.alt?.fr });
  });

  it('countryHowTo: розповідь поясу замінює текст країни; без набору — текст країни, без фото', () => {
    const kit = countryKit(iso, zonePage, 'uk', 'Місто', country.name.uk);
    const zone = countryHowTo(country, kit);
    expect(zone.name).toBe('Місто');
    expect(zone.text).toBe(storiesUk[zoneKey]!.text);
    expect(zone.gallery).toEqual(kit.photo ? [kit.photo] : []);
    const plain = countryHowTo(country, undefined);
    expect(plain).toEqual({
      name: country.name.uk,
      traditions: country.howTo.traditions,
      text: country.howTo.text,
      gallery: [],
    });
  });
});

describe('іконки традицій набору', () => {
  it('ті самі, що на передстарті (kitIcon), а не зірка', () => {
    expect(kitIcon('bell')).toBe('tradition-bell');
    expect(kitIcon('noodles')).toBe('tradition-noodles');
    for (const t of storiesUk.JP!.traditions) expect(kitIcon(t.iconId), t.iconId).toBeDefined();
  });
});
