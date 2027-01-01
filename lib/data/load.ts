/**
 * Статичні дані області: файли `web/data/*.json` імпортуються під час збирання,
 * індекси будуються один раз (`buildDataset`). Форма та сама, що пізніше віддаватиме Payload.
 */
import { localizeCountries, localizeHowTo, localizeSchedule, localizeStreams } from './demoLocale';
import { SITE_SOURCES, SITE_UK_STORIES } from './localeSources';
import countriesJson from '@/data/countries.json';
import scheduleJson from '@/data/schedule.json';
import streamsDemoJson from '@/data/streams.demo.json';
import streamsJson from '@/data/streams.json';
import { IS_DEMO_BUILD } from '@/lib/env';
import { STREAMS_CLOSED, withoutLive } from '@/lib/live/streamsClosed';
import { buildDataset } from './build';
import type { CountriesFile, Dataset, ScheduleFile, StreamsFile } from './types';

export { buildDataset } from './build';

// Демо (2026-11-11): торішні записи свят, синхронізовані з північчю (`research_data/scripts/demo_streams_json.py`).
// Мова даних (SPEC-25 AC-30): демо — англійська (2026-12-07), повний сайт en/es/fr — своя мова (`./demoLocale`, `./localeSources`);
// українська збірка — дані як є. Назви трансляцій у робочих збірках перекладає `lib/live/streamTitle` під час показу.
const schedule = scheduleJson as unknown as ScheduleFile;
const countries = countriesJson as unknown as CountriesFile;
const allStreams = (IS_DEMO_BUILD ? streamsDemoJson : streamsJson) as unknown as StreamsFile;
const streams: StreamsFile = STREAMS_CLOSED ? { ...allStreams, chains: allStreams.chains.map(withoutLive) } : allStreams;

// Українська повна збірка (SPEC-22b паритет): «Як святкують» — з розповідей наборів, як на time2fest.com.
export const data: Dataset = SITE_SOURCES
  ? buildDataset(
      localizeSchedule(schedule, SITE_SOURCES),
      localizeCountries(countries, SITE_SOURCES),
      IS_DEMO_BUILD ? localizeStreams(streams, SITE_SOURCES) : streams,
    )
  : SITE_UK_STORIES
    ? buildDataset(schedule, localizeHowTo(countries, SITE_UK_STORIES), streams)
    : buildDataset(schedule, countries, streams);

export function getData(): Dataset {
  return data;
}
