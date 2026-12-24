'use client';

import { useEffect, useState } from 'react';
import { hostConfig } from '@/lib/site/hostConfig';
import { WEATHER_KINDS, WEATHER_MAX_AGE_S, type WeatherFile, type WeatherKind, type WeatherRow } from './kinds';

const URL_PATH = '/weather.json';
/** Збір закінчується близько :50, тож відкрита вкладка має нові дані до півночі. */
const REFRESH_MS = 10 * 60_000;

let file: WeatherFile | null = null;
let loadedAt = 0;
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Адреса, з якою відкрили сайт: країна з кількома поясами одразу переходить на сторінку міста, уже без параметра. */
const OPENED_WITH = typeof window === 'undefined' ? '' : window.location.search;

/** Перегляд ефектів, лише на тестовому сайті: `?weather=heavy-snow`. Тримається до перезавантаження сторінки. */
function trial(): WeatherKind | undefined {
  if (hostConfig().hostClass !== 'rehearsal') return undefined;
  const v = new URLSearchParams(OPENED_WITH).get('weather');
  return WEATHER_KINDS.find((k) => k === v);
}

function load(): Promise<void> {
  pending ??= fetch(URL_PATH)
    .then((r) => (r.ok ? (r.json() as Promise<WeatherFile>) : null))
    .then((f) => {
      if (f?.v !== 1 || !f.places) return;
      const kind = trial();
      file = kind ? { v: 1, places: Object.fromEntries(Object.entries(f.places).map(([k, [temp, , at]]) => [k, [temp, kind, at]])) } : f;
    })
    .catch(() => undefined)
    .finally(() => {
      loadedAt = Date.now();
      pending = null;
      listeners.forEach((l) => l());
    });
  return pending;
}

/** Погода місця (`weatherKey`); `null` - ще немає, немає зовсім чи застаріла. Один запит на сторінку, далі раз на 10 хв. */
export function useWeather(key: string | undefined): WeatherRow | null {
  // Коли востаннє звіряли з годинником: рендер часу не читає.
  const [checkedAt, setCheckedAt] = useState(0);
  useEffect(() => {
    // Файл віддає лише Worker сайту: локальні збірки й тести його не питають.
    if (!key || hostConfig().hostClass === null) return;
    const update = () => setCheckedAt(Date.now());
    const check = () => {
      if (file) update();
      if (document.visibilityState === 'visible' && Date.now() - loadedAt >= REFRESH_MS) void load();
    };
    listeners.add(update);
    check();
    const timer = setInterval(check, 60_000);
    return () => {
      listeners.delete(update);
      clearInterval(timer);
    };
  }, [key]);
  // Свій ключ є лише в неголовних міст поясу; решта - за країною й поясом.
  const row = key && file ? (file.places[key] ?? file.places[key.split('#')[0]!]) : undefined;
  // Справжній час, не «час сайту»: репетиція свята зсуває годинник, а погода - завжди теперішня.
  return row && checkedAt > 0 && checkedAt / 1000 - row[2] < WEATHER_MAX_AGE_S ? row : null;
}

const US_ZONES = /^(?:America\/(?:New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Menominee|Indiana\/.+|Kentucky\/.+|North_Dakota\/.+)|Pacific\/Honolulu|US\/.+)$/;

/** °F - глядачам із США (за поясом пристрою), решті - °C. */
export function usesFahrenheit(): boolean {
  try {
    return US_ZONES.test(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return false;
  }
}

/** «−3°», «28°»: без «−0». */
export function formatTemp(tempC: number, fahrenheit: boolean): string {
  const n = Math.round(fahrenheit ? tempC * 1.8 + 32 : tempC);
  return `${n < 0 ? '\u2212' : ''}${Math.abs(n)}°${fahrenheit ? 'F' : 'C'}`;
}
