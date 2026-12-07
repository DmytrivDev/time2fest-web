/**
 * Статичні дані області: файли `web/data/*.json` імпортуються під час збирання,
 * індекси будуються один раз (`buildDataset`). Форма та сама, що пізніше віддаватиме Payload.
 */
import { englishCountries, englishSchedule, englishStreams } from './demoLocale';
import countriesJson from '@/data/countries.json';
import scheduleJson from '@/data/schedule.json';
import streamsDemoJson from '@/data/streams.demo.json';
import streamsJson from '@/data/streams.json';
import { IS_DEMO_BUILD } from '@/lib/env';
import { buildDataset } from './build';
import type { CountriesFile, Dataset, ScheduleFile, StreamsFile } from './types';

export { buildDataset } from './build';

// Демо (2026-11-11): торішні записи свят, синхронізовані з північчю (`research_data/scripts/demo_streams_json.py`).
// Демо англійською (2026-12-07): назви, розповіді й назви трансляцій — англійські (`./demoLocale`).
export const data: Dataset = IS_DEMO_BUILD
  ? buildDataset(
      englishSchedule(scheduleJson as unknown as ScheduleFile),
      englishCountries(countriesJson as unknown as CountriesFile),
      englishStreams(streamsDemoJson as unknown as StreamsFile),
    )
  : buildDataset(scheduleJson as unknown as ScheduleFile, countriesJson as unknown as CountriesFile, streamsJson as unknown as StreamsFile);

export function getData(): Dataset {
  return data;
}
