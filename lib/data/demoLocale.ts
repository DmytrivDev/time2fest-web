/**
 * Демо англійською (рішення власника 2026-12-07, перевірка Creem; `lib/i18n/siteLocale.ts`): дані сайту свята
 * перекладаються ще до побудови набору, тож наявний код далі читає `name.uk` і нічого не знає про мову — так само,
 * як передстартовий сайт (`localizeDataset` у `lib/prelaunch/site.ts`).
 * - країни, міста, пам’ятки — `data/prelaunch/names/en.json` (ті самі назви, що на time2fest.com/en);
 * - «Як святкують» — розповіді `data/prelaunch/content/en.json`; країна без розповіді — без тексту (не українська заглушка);
 * - пам’ятки, назви демо-трансляцій і сценарій чату — `data/demo/en.json`.
 * Робоча й тестова збірки цим не користуються (`IS_DEMO_BUILD`).
 */
import namesEn from '@/data/prelaunch/names/en.json';
import storiesEn from '@/data/prelaunch/content/en.json';
import demoEn from '@/data/demo/en.json';
import type { CountriesFile, ScheduleFile, StreamsFile } from './types';

type Story = {
  text: string;
  traditions: { id: string; title: string; text: string; iconId?: string }[];
};

const NAMES = namesEn as unknown as {
  countries: Record<string, string>;
  cities: Record<string, string>;
  places: Record<string, string>;
};
const STORIES = storiesEn as unknown as Record<string, Story>;
const DEMO = demoEn as unknown as {
  landmarks: Record<string, string>;
  streams: Record<string, string>;
  chat: Record<string, string>;
};

const landmark = (uk: string) => DEMO.landmarks[uk] ?? NAMES.places[uk] ?? uk;

export function englishSchedule(file: ScheduleFile): ScheduleFile {
  return {
    ...file,
    zones: file.zones.map((z) => ({
      ...z,
      countries: z.countries.map((c) => ({
        ...c,
        cities: c.cities.map((ci) => ({
          ...ci,
          name: { uk: NAMES.cities[ci.id] ?? ci.name.uk },
          ...(ci.landmark ? { landmark: { uk: landmark(ci.landmark.uk) } } : {}),
        })),
      })),
    })),
  };
}

export function englishCountries(file: CountriesFile): CountriesFile {
  return {
    ...file,
    countries: file.countries.map((c) => {
      const story = STORIES[c.iso];
      return {
        ...c,
        name: { uk: NAMES.countries[c.iso] ?? c.name.uk },
        howTo: story
          ? {
              ...c.howTo,
              text: story.text,
              traditions: story.traditions.map((t) => ({
                ...t,
                iconId:
                  t.iconId ?? c.howTo.traditions.find((x) => x.id === t.id)?.iconId ?? 'fireworks',
              })),
            }
          : { ...c.howTo, text: '', traditions: [] },
      };
    }),
  };
}

export function englishStreams(file: StreamsFile): StreamsFile {
  return {
    ...file,
    chains: file.chains.map((ch) => ({
      ...ch,
      sources: ch.sources.map((s) => ({
        ...s,
        title: { uk: DEMO.streams[s.title.uk] ?? s.title.uk },
      })),
    })),
  };
}

/** Ніки й фрази сценарію чату: кожен рядок, що є в словнику, — англійською. */
export function englishChatScript<T>(script: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return DEMO.chat[v] ?? v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(script) as T;
}
