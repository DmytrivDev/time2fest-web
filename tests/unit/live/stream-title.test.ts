import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LocaleSources } from '@/lib/data/demoLocale';
import type { ScheduleFile } from '@/lib/data/types';
import { CELEBRATION_PLACES } from '@time2fest/rules/pages';
import { buildStreamTitleDict, localStreamTitle, STREAM_KIND_LABELS, STREAM_TITLE_LABELS, streamTitleOf } from '@/lib/live/streamTitle';
import { getData } from '@/lib/data/load';
import { withCity } from '@/lib/live/withCity';
import type { StreamChain } from '@/lib/data/types';
import type { Locale } from '@/i18n/locales';

const read = <T>(rel: string): T => JSON.parse(readFileSync(resolve(process.cwd(), rel), 'utf8')) as T;
const schedule = read<ScheduleFile>('data/schedule.json');
const sources = (l: 'en' | 'es' | 'fr') =>
  ({
    names: read(`data/prelaunch/names/${l}.json`),
    stories: {},
    demo: read(`data/demo/${l}.json`),
  }) as unknown as LocaleSources;

const dictOf = (l: 'en' | 'es' | 'fr') => buildStreamTitleDict(schedule, sources(l), STREAM_KIND_LABELS[l]);
const src = (uk: string, kind: 'main' | 'webcam' | 'tv' = 'webcam') => ({ title: { uk }, kind });

describe('localStreamTitle (SPEC-25 AC-31, EC-6)', () => {
  it('uk: назва з даних без змін', () => {
    expect(localStreamTitle(src('Лондон · Еббі-Роуд'), 'uk', dictOf('fr'))).toBe('Лондон · Еббі-Роуд');
  });

  it('fr: місто й пам’ятка перекладені (пам’ятка зі словника)', () => {
    const dict = dictOf('fr');
    dict.landmarks['Еббі-Роуд'] = 'Abbey Road';
    expect(localStreamTitle(src('Лондон · Еббі-Роуд'), 'fr', dict)).toBe('Londres · Abbey Road');
  });

  it('fr: пам’ятки без перекладу немає — місто й назва виду, ніколи українська', () => {
    const t = localStreamTitle(src('Лондон · Невідома камера'), 'fr', dictOf('fr'));
    expect(t).toBe(`Londres · ${STREAM_KIND_LABELS.fr.webcam}`);
    expect(t).not.toMatch(/[\u0400-\u04FF]/);
  });

  it('es: пам’ятка з назв демо-трансляцій і з names.places', () => {
    expect(localStreamTitle(src('Париж · Ейфелева вежа', 'main'), 'es', dictOf('es'))).toMatch(/^París · \S/);
    expect(localStreamTitle(src('Париж · Ейфелева вежа', 'main'), 'es', dictOf('es'))).not.toMatch(/[\u0400-\u04FF]/);
  });

  it('назва без пам’ятки: лише місто → місто · вид; невідоме місто → лише вид', () => {
    expect(localStreamTitle(src('Лондон', 'tv'), 'es', dictOf('es'))).toBe(`Londres · ${STREAM_KIND_LABELS.es.tv}`);
    expect(localStreamTitle(src('Невідоме · Щось', 'main'), 'en', dictOf('en'))).toBe(STREAM_KIND_LABELS.en.main);
  });

  it('власна назва латинкою лишається, тож дві камери міста не звуться однаково', () => {
    for (const l of ['en', 'es', 'fr'] as const) {
      expect(localStreamTitle(src('Нью-Йорк · ABC News Live', 'tv'), l, dictOf(l))).toMatch(/ · ABC News Live$/);
      expect(localStreamTitle(src('EarthCam'), l, dictOf(l))).toBe('EarthCam');
    }
  });

  it('місто поза розкладом (`city` від сервера) — назва мовою сторінки, а не лише вид', () => {
    const s = { ...src('Вальпараїсо · Невідома назва', 'main'), city: { key: 'cl:valparaiso', name: { uk: 'Вальпараїсо', en: 'Valparaiso', es: 'Valparaíso', fr: 'Valparaiso' } } };
    expect(localStreamTitle(s, 'es', dictOf('es'))).toBe(`Valparaíso · ${STREAM_KIND_LABELS.es.main}`);
    expect(localStreamTitle(s, 'uk', dictOf('en'))).toBe('Вальпараїсо · Невідома назва');
  });

  it('камера іншого міста в даних запасу зветься своїм містом усіма чотирма мовами', () => {
    type Row = { title: { uk: string }; kind: 'webcam' | 'tv'; city?: { key: string; name: Record<Locale, string> } };
    const world = read<{ chains: { eventId: string; sources: Row[] }[] }>('data/streams-world.json');
    const dallas = world.chains.find((c) => c.eventId === 'evt_dallas_2027')!.sources;
    expect(dallas.map((s) => localStreamTitle(s, 'en', dictOf('en')))).toEqual(['Houston · Skyline from Upper Kirby', 'Houston · Skyline over Buffalo Bayou']);
    const foreign = world.chains.flatMap((c) => c.sources).filter((s) => s.city);
    expect(foreign.length).toBeGreaterThan(30);
    for (const s of foreign) {
      expect(localStreamTitle(s, 'uk', dictOf('en')).split(' · ')[0]).toBe(s.city!.name.uk);
      for (const l of ['en', 'es', 'fr'] as const) expect(localStreamTitle(s, l, dictOf(l)).split(' · ')[0]).toBe(s.city!.name[l]);
    }
  });

  it('результат — текст (розмітка не інтерпретується)', () => {
    const dict = dictOf('en');
    dict.landmarks['<img onerror=x>'] = '<b>x</b>';
    expect(localStreamTitle(src('Лондон · <img onerror=x>'), 'en', dict)).toBe('London · <b>x</b>');
  });

  it('streamTitleOf у збірці uk віддає title.uk', () => {
    expect(streamTitleOf(src('Лондон · Еббі-Роуд'))).toBe('Лондон · Еббі-Роуд');
  });
});

describe('STREAM_KIND_LABELS = liveCards.eventCard.type у словниках', () => {
  for (const l of ['uk', 'en', 'es', 'fr'] as Locale[]) {
    it(l, () => {
      const type = read<{ liveCards: { eventCard: { type: Record<string, string> } } }>(`messages/${l}.json`).liveCards.eventCard.type;
      expect(STREAM_KIND_LABELS[l]).toEqual({ main: type.main, webcam: type.webcam, tv: type.tv });
    });
  }
});

describe('withCity: трансляції, які сервер додав сам (SPEC-21b)', () => {
  const chainOf = (uk: string, city?: unknown) => ({ eventId: 'evt_new-york_2027', sources: [{ ...src(uk), city }] }) as unknown as StreamChain;

  const named = (eventId: string, rows: [string, 'main' | 'webcam' | 'tv', unknown?][]) =>
    withCity({ eventId, sources: rows.map(([uk, kind, city]) => ({ ...src(uk, kind), city })) } as unknown as StreamChain, getData()).sources;

  it('замість назви каналу - місце або що там показують, усіма мовами; кілька таких у місті - з номером', () => {
    const paris = named('evt_paris_2027', [['Париж · Franceinfo', 'tv'], ['BFMTV', 'tv'], ['Єлисейські Поля', 'tv'], ['Ville de Paris', 'main'], ['Париж · Нотр-Дам і Сена', 'webcam'], ['EarthCam', 'webcam']]);
    expect(paris.map((s) => s.title.uk)).toEqual(['Париж · Новорічний ефір', 'Париж · Новорічний ефір 2', 'Париж · Єлисейські Поля', 'Париж · Єлисейські Поля', 'Париж · Нотр-Дам і Сена', 'Париж · Вебкамера']);
    expect(paris.map((s) => localStreamTitle(s, 'fr', { ...dictOf('fr'), kinds: STREAM_TITLE_LABELS.fr }))).toEqual(['Paris · Émission du Nouvel An', 'Paris · Émission du Nouvel An 2', 'Paris · Champs-Élysées', 'Paris · Champs-Élysées', 'Paris · Notre-Dame et la Seine', 'Paris · Webcam']);
  });

  it('місто поза розкладом лишається своїм містом', () => {
    const city = { key: 'fr:marseille', name: { uk: 'Марсель', en: 'Marseille', es: 'Marsella', fr: 'Marseille' } };
    const [s] = named('evt_paris_2027', [['Марсель · Maritima TV', 'tv', city]]);
    expect(s!.title.uk).toBe('Марсель · Новорічний ефір');
    expect(localStreamTitle(s!, 'es', { ...dictOf('es'), kinds: STREAM_TITLE_LABELS.es })).toBe('Marsella · Emisión de Año Nuevo');
  });

  it('кожне місце з даних має переклад трьома мовами', () => {
    const files = ['data/streams.json', 'data/streams-world.json'].flatMap((f) => read<{ chains: { sources: { kind: string; title: { uk: string } }[] }[] }>(f).chains.flatMap((c) => c.sources));
    const tails = [...files.filter((s) => s.kind !== 'tv').map((s) => s.title.uk.split(' · ')[1]!), ...Object.values(CELEBRATION_PLACES).map((p) => p.uk)];
    for (const l of ['en', 'es', 'fr'] as const) expect(tails.filter((t) => !dictOf(l).landmarks[t] || /[\u0400-\u04FF]/.test(dictOf(l).landmarks[t]!)), l).toEqual([]);
  });

  it('назва з містом і невідома подія - без змін, той самий об’єкт', () => {
    for (const chain of [chainOf('Нью-Йорк · Таймс-сквер'), { ...chainOf('EarthCam'), eventId: 'evt_none' }]) expect(withCity(chain, getData())).toBe(chain);
  });
});
