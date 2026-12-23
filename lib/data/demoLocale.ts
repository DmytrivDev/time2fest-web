/**
 * Дані сайту мовою сторінки (SPEC-25 AC-30…AC-32; демо англійською — рішення власника 2026-12-07, `lib/i18n/siteLocale.ts`):
 * каталог перекладається ще до побудови набору, тож наявний код далі читає `name.uk` і нічого не знає про мову — так само,
 * як передстартовий сайт (`localizeDataset` у `lib/prelaunch/site.ts`).
 * - країни, міста, пам’ятки — `data/prelaunch/names/<мова>.json` (ті самі назви, що на time2fest.com);
 * - «Як святкують» — розповіді `data/prelaunch/content/<мова>.json`; країна без розповіді — без тексту (не українська заглушка);
 * - пам’ятки, назви демо-трансляцій і сценарій чату — `data/demo/<мова>.json`.
 * Функції чисті й беруть словники аргументом (`LocaleSources`); який саме набір потрапляє в пакет, вирішує
 * `./localeSources` (лише мова збірки). Українська збірка цим не користується.
 */
import type { CountriesFile, ScheduleFile, StreamsFile } from './types';

export type Story = {
  text: string;
  traditions: { id: string; title: string; text: string; iconId?: string }[];
};

export type LocaleNames = {
  countries: Record<string, string>;
  cities: Record<string, string>;
  places: Record<string, string>;
};

export type DemoDict = {
  landmarks: Record<string, string>;
  streams: Record<string, string>;
  chat: Record<string, string>;
};

export type LocaleSources = { names: LocaleNames; stories: Record<string, Story>; demo: DemoDict };

const landmarkOf = (src: LocaleSources, uk: string) => src.demo.landmarks[uk] ?? src.names.places[uk] ?? uk;

export function localizeSchedule(file: ScheduleFile, src: LocaleSources): ScheduleFile {
  return {
    ...file,
    zones: file.zones.map((z) => ({
      ...z,
      countries: z.countries.map((c) => ({
        ...c,
        cities: c.cities.map((ci) => ({
          ...ci,
          name: { uk: src.names.cities[ci.id] ?? ci.name.uk },
          ...(ci.landmark ? { landmark: { uk: landmarkOf(src, ci.landmark.uk) } } : {}),
        })),
      })),
    })),
  };
}

type CatalogCountry = CountriesFile['countries'][number];

/** «Як святкують» з розповіді набору (як `localizeDataset` передстарту); розповіді немає — без тексту й карток. */
function storyHowTo(c: CatalogCountry, story: Story | undefined): CatalogCountry['howTo'] {
  return story
    ? {
        ...c.howTo,
        text: story.text,
        traditions: story.traditions.map((t) => ({
          ...t,
          iconId: t.iconId ?? c.howTo.traditions.find((x) => x.id === t.id)?.iconId ?? 'fireworks',
        })),
      }
    : { ...c.howTo, text: '', traditions: [] };
}

export function localizeCountries(file: CountriesFile, src: LocaleSources): CountriesFile {
  return {
    ...file,
    countries: file.countries.map((c) => ({
      ...c,
      name: { uk: src.names.countries[c.iso] ?? c.name.uk },
      howTo: storyHowTo(c, src.stories[c.iso]),
    })),
  };
}

/**
 * Лише «Як святкують» з розповідей набору, назви — як у каталозі: українська повна збірка (SPEC-22b паритет) бере ті самі
 * тексти, що time2fest.com (`data/prelaunch/content/uk.json`), а не старі з `data/countries.json`.
 */
export function localizeHowTo(file: CountriesFile, stories: Record<string, Story>): CountriesFile {
  return {
    ...file,
    countries: file.countries.map((c) => ({ ...c, howTo: storyHowTo(c, stories[c.iso]) })),
  };
}

/** Назви демо-трансляцій цілком (ключ — українська назва з `streams.demo.json`). Робочі назви — через `lib/live/streamTitle`. */
export function localizeStreams(file: StreamsFile, src: LocaleSources): StreamsFile {
  return {
    ...file,
    chains: file.chains.map((ch) => ({
      ...ch,
      sources: ch.sources.map((s) => ({
        ...s,
        title: { uk: src.demo.streams[s.title.uk] ?? s.title.uk },
      })),
    })),
  };
}

/** Ніки й фрази сценарію чату: кожен рядок, що є в словнику, — мовою сторінки. */
export function localizeChatScript<T>(script: T, chat: Record<string, string>): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return chat[v] ?? v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(script) as T;
}
