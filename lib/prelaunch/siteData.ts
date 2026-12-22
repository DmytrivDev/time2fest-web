/** Мовні дані сторінки — збираються на сервері під час збирання й передаються клієнтським блокам пропом. */
import storiesEn from '@/data/prelaunch/content/en.json';
import storiesEs from '@/data/prelaunch/content/es.json';
import storiesFr from '@/data/prelaunch/content/fr.json';
import storiesUk from '@/data/prelaunch/content/uk.json';
import inCountryJson from '@/content/prelaunch/in-country.json';
import scenesJson from '@/content/prelaunch/scenes/index.json';
import mediaJson from '@/data/prelaunch/media.json';
import namesEn from '@/data/prelaunch/names/en.json';
import namesEs from '@/data/prelaunch/names/es.json';
import namesFr from '@/data/prelaunch/names/fr.json';
import { placeKey } from './site';
import type { Locale } from '@/i18n/locales';
import { SITE_LOCALES } from './env';
import { COUNTRY_PAGES_INDEXED } from './pages.mjs';
import type { CountryStory, SiteData, SiteNames } from './site';

type Stories = Record<string, CountryStory>;

/** Форма «у країні» 4 мовами (`content/prelaunch/in-country.json`) — заголовок і метатексти сторінки країни. */
const IN_COUNTRY = inCountryJson as unknown as Record<Locale, Record<string, string>>;

/**
 * Ключі `places` — український текст пам’ятки; у дані сторінки (і в її HTML) вони йдуть закодованими `placeKey`, щоб
 * en/es/fr не несли кирилиці (AC-24, SPEC-22b). Розкодовує `labelFor` (`lib/prelaunch/site.ts`).
 */
const encodedPlaces = (names: SiteNames): SiteNames => ({
  ...names,
  places: Object.fromEntries(Object.entries(names.places).map(([uk, v]) => [placeKey(uk), v])),
});

const NAMES: Record<Locale, SiteNames | null> = {
  uk: null,
  en: encodedPlaces({ ...(namesEn as SiteNames), countriesIn: IN_COUNTRY.en }),
  es: encodedPlaces({ ...(namesEs as SiteNames), countriesIn: IN_COUNTRY.es }),
  fr: encodedPlaces({ ...(namesFr as SiteNames), countriesIn: IN_COUNTRY.fr }),
};

/**
 * Розповіді про країни за мовами (тексти задачі C, `docs/site/prelaunch-content/countries/`).
 * Файл нової мови: `data/prelaunch/content/<мова>.json` + рядок тут.
 */
const STORIES: Record<Locale, Stories> = {
  uk: storiesUk as Stories,
  en: storiesEn as Stories,
  es: storiesEs as Stories,
  fr: storiesFr as Stories,
};

/**
 * Знак «розповідь є» замість самої розповіді в легкому наборі: повний текст показує лише сторінка країни, а решті
 * сторінок досить ознаки «описано» (`isDescribed`: непорожній текст).
 */
export const DESCRIBED_MARK = '·';

/**
 * Легка розповідь (2026-12-08): дані сторінки йдуть у браузер з кожною сторінкою й кожним переходом (пропом
 * `SiteProvider`), а повні тексти 270 країн важили ~740 КБ на сторінку — переходи на телефоні гальмували секундами.
 * Лишаємо те, що показують картки, мапа й режим вечірки (три традиції, набір), і знак «описано».
 */
function slimStory(s: CountryStory): CountryStory {
  return {
    text: s.text.trim() ? DESCRIBED_MARK : '',
    traditions: s.traditions,
    ...(s.kit ? { kit: s.kit } : {}),
  };
}

const SLIM: Partial<Record<Locale, Stories>> = {};
function slimStories(locale: Locale): Stories {
  return (SLIM[locale] ??= Object.fromEntries(Object.entries(STORIES[locale]).map(([k, v]) => [k, slimStory(v)])));
}

/**
 * Мовні дані сторінки. `fullIso` — сторінка країни: повні розповіді цієї країни (головний пояс `ISO` і пояси `ISO@…`),
 * решта — легкі. Без нього — усі легкі.
 */
export function siteData(locale: Locale, fullIso?: string): SiteData {
  const all = STORIES[locale];
  let stories = slimStories(locale);
  if (fullIso) {
    stories = { ...stories };
    for (const [k, v] of Object.entries(all)) if (k === fullIso || k.startsWith(`${fullIso}@`)) stories[k] = v;
  }
  // Українські форми «у країні» — лише українській сторінці: en/es/fr мають власні (`names.countriesIn`), а дані сторінки
  // йдуть у її HTML, де кирилиці бути не може (AC-24, SPEC-22b).
  return { locale, names: NAMES[locale], ...(locale === 'uk' ? { inCountryUk: IN_COUNTRY.uk } : {}), stories };
}

/** Країни з розповіддю цією мовою (ISO). */
export function describedIsos(locale: Locale): string[] {
  // Ключі `ISO@пояс` — тексти інших поясів країни; описаною країну робить розповідь головного поясу (`ISO`).
  return Object.keys(STORIES[locale]).filter((k) => !k.includes('@'));
}

/** Власні файли розповідей (без підстановки англійської замість іспанської й французької). */
const OWN_STORIES: Partial<Record<Locale, Stories>> = {
  uk: storiesUk as Stories,
  en: storiesEn as Stories,
  es: storiesEs as Stories,
  fr: storiesFr as Stories,
};

const SCENES = (scenesJson as { scenes: Record<string, unknown> }).scenes;
const MEDIA = (mediaJson as { items: Record<string, unknown> }).items;

/**
 * Одне правило «сторінку країни відкрити пошуковикам» (план, розділ 8; рішення власника 2026-11-21): опубліковано набір
 * головного поясу — власна розповідь із позначкою набору (`kit`) кожною мовою цієї збірки, сцена й фото країни.
 * Інакше сторінка країни — `noindex` і поза `sitemap` (усіма мовами однаково). Те саме правило — `openRoutes`
 * у `scripts/prelaunch/seo-files.mjs`.
 */
export function countryIndexable(
  iso: string,
  locales: readonly Locale[] = SITE_LOCALES,
  enabled: boolean = COUNTRY_PAGES_INDEXED,
): boolean {
  return unitIndexable(iso, locales, enabled);
}

/**
 * Те саме правило для одиниці наборів (SPEC-24 AC-16, рішення В14): `ISO`, `ISO@<пояс>` або `ISO@<пояс>@<регіон>` —
 * власна розповідь із позначкою набору кожною мовою збірки, сцена й фото одиниці. Сторінка без власного набору —
 * `noindex`, без hreflang, поза sitemap; основна сторінка країни бере одиницю `ISO` (успадковує індексацію країни).
 */
export function unitIndexable(
  unitKey: string,
  locales: readonly Locale[] = SITE_LOCALES,
  enabled: boolean = COUNTRY_PAGES_INDEXED,
): boolean {
  return (
    enabled &&
    locales.every((l) => Boolean((OWN_STORIES[l]?.[unitKey] as { kit?: string } | undefined)?.kit)) &&
    Boolean(SCENES[unitKey]) &&
    Boolean(MEDIA[`country:${unitKey}`])
  );
}
