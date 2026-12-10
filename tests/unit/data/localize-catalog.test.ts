import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  localizeChatScript,
  localizeCountries,
  localizeSchedule,
  localizeStreams,
  type LocaleSources,
} from '@/lib/data/demoLocale';
import type { ChatScriptFile, CountriesFile, ScheduleFile, StreamsFile } from '@/lib/data/types';

const read = <T>(rel: string): T => JSON.parse(readFileSync(resolve(process.cwd(), rel), 'utf8')) as T;
const sources = (l: 'en' | 'es' | 'fr') =>
  ({
    names: read(`data/prelaunch/names/${l}.json`),
    stories: read(`data/prelaunch/content/${l}.json`),
    demo: read(`data/demo/${l}.json`),
  }) as unknown as LocaleSources;

const schedule = read<ScheduleFile>('data/schedule.json');
const countries = read<CountriesFile>('data/countries.json');
const streamsDemo = read<StreamsFile>('data/streams.demo.json');
const chat = read<ChatScriptFile>('data/chat-script.json');

/** Знімок попередньої англійської реалізації (`englishSchedule/Countries/Streams/ChatScript` до SPEC-25 W23), дослівно. */
function legacyEnglish(src: LocaleSources) {
  const NAMES = src.names;
  const STORIES = src.stories;
  const DEMO = src.demo;
  const landmark = (uk: string) => DEMO.landmarks[uk] ?? NAMES.places[uk] ?? uk;
  return {
    schedule: (file: ScheduleFile): ScheduleFile => ({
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
    }),
    countries: (file: CountriesFile): CountriesFile => ({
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
                  iconId: t.iconId ?? c.howTo.traditions.find((x) => x.id === t.id)?.iconId ?? 'fireworks',
                })),
              }
            : { ...c.howTo, text: '', traditions: [] },
        };
      }),
    }),
    streams: (file: StreamsFile): StreamsFile => ({
      ...file,
      chains: file.chains.map((ch) => ({
        ...ch,
        sources: ch.sources.map((s) => ({ ...s, title: { uk: DEMO.streams[s.title.uk] ?? s.title.uk } })),
      })),
    }),
    chat: <T>(script: T): T => {
      const walk = (v: unknown): unknown => {
        if (typeof v === 'string') return DEMO.chat[v] ?? v;
        if (Array.isArray(v)) return v.map(walk);
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
        return v;
      };
      return walk(script) as T;
    },
  };
}

describe('демо (en) дослівно як до узагальнення', () => {
  const en = sources('en');
  const old = legacyEnglish(en);
  it('розклад', () => expect(localizeSchedule(schedule, en)).toEqual(old.schedule(schedule)));
  it('країни й розповіді', () => expect(localizeCountries(countries, en)).toEqual(old.countries(countries)));
  it('демо-трансляції', () => expect(localizeStreams(streamsDemo, en)).toEqual(old.streams(streamsDemo)));
  it('сценарій чату', () => expect(localizeChatScript(chat, en.demo.chat)).toEqual(old.chat(chat)));
});

describe('localize на es і fr (SPEC-25 AC-30, AC-32)', () => {
  const es = sources('es');
  const fr = sources('fr');
  const countryName = (f: CountriesFile, iso: string) => f.countries.find((c) => c.iso === iso)?.name.uk;
  const cityName = (f: ScheduleFile, id: string) =>
    f.zones.flatMap((z) => z.countries.flatMap((c) => c.cities)).find((ci) => ci.id === id)?.name.uk;

  it('es: Japón, Tokio', () => {
    expect(countryName(localizeCountries(countries, es), 'JP')).toBe('Japón');
    expect(cityName(localizeSchedule(schedule, es), 'tokyo')).toBe('Tokio');
  });

  it('fr: Londres', () => {
    expect(cityName(localizeSchedule(schedule, fr), 'london')).toBe('Londres');
  });

  it('es: розповідь «Як святкують» мовою es', () => {
    const jp = localizeCountries(countries, es).countries.find((c) => c.iso === 'JP')!;
    expect(jp.howTo.text).toBe(es.stories.JP!.text);
    expect(jp.howTo.text).not.toBe('');
  });

  it('сценарій чату: рядки зі словника es підставлено', () => {
    const out = JSON.stringify(localizeChatScript(chat, es.demo.chat));
    const sample = Object.entries(es.demo.chat).find(([uk, own]) => uk !== own && JSON.stringify(chat).includes(JSON.stringify(uk)));
    expect(sample).toBeDefined();
    expect(out).toContain(JSON.stringify(sample![1]));
    expect(out).not.toContain(JSON.stringify(sample![0]));
  });
});

describe('SITE_SOURCES і CHAT_SCRIPT за мовою збірки', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('uk: словників немає, сценарій чату — оригінал', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_LOCALE', '');
    vi.resetModules();
    expect((await import('@/lib/data/localeSources')).SITE_SOURCES).toBeNull();
    expect((await import('@/lib/chat-sim/script')).CHAT_SCRIPT).toEqual(chat);
  });

  it('es: словники es, сценарій чату іспанською', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_LOCALE', 'es');
    vi.resetModules();
    const sources = (await import('@/lib/data/localeSources')).SITE_SOURCES;
    expect(sources?.names.countries.JP).toBe('Japón');
    const script = (await import('@/lib/chat-sim/script')).CHAT_SCRIPT;
    expect(script).toEqual(localizeChatScript(chat, sources!.demo.chat));
    expect(script).not.toEqual(chat);
  });

  it('es: каталог збірки (getData) іспанською', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_LOCALE', 'es');
    vi.resetModules();
    const { getData } = await import('@/lib/data/load');
    expect(getData().countriesByIso.get('JP')?.name.uk).toBe('Japón');
    expect(getData().citiesById.get('tokyo')?.name.uk).toBe('Tokio');
  });
});
