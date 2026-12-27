'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { PREFEST } from '@/lib/site/status';
import { weatherKey, type WeatherRow } from '@/lib/weather/kinds';
import { formatTemp, usesFahrenheit, useWeather } from '@/lib/weather/useWeather';
import { WeatherIcon } from './WeatherIcon';
import s from './weather.module.css';

const SITE = PREFEST || FULL_SITE_BUILD;

export interface WeatherPlace {
  iso: string;
  zoneId: string;
  cityId?: string;
}

/** Погода місця; демо - завжди `null`. */
export function usePlaceWeather(place: WeatherPlace | undefined): WeatherRow | null {
  return useWeather(SITE && place ? weatherKey(place.iso, place.zoneId, place.cityId) : undefined);
}

/**
 * Погода місця зараз - на сцені відліку, ніколи поверх відео (правила YouTube). `scene` - кут сцени поруч із «на весь екран»,
 * `corner` - той самий кут без цієї кнопки, `tv` - режим вечірки (лише значок і температура). На картках «Зараз і далі» погоди
 * немає (власник 2026-12-24). Демо цього не має.
 */
export function SceneWeather({ place, look = 'scene', besideSound = false }: { place: WeatherPlace | undefined; look?: 'scene' | 'corner' | 'tv'; /** Між погодою і «на весь екран» стоїть кнопка звуку сцени. */ besideSound?: boolean }) {
  const t = useTranslations('weather');
  const row = usePlaceWeather(place);
  if (!row) return null;
  const [tempC, kind] = row;
  const temp = formatTemp(tempC, usesFahrenheit());
  return (
    <span className={cn(s.chip, s[look], besideSound && s.besideSound)} data-scene-weather={kind}>
      <span className="sr-only">{t('label', { kind: t(`kind.${kind}`), temp })}</span>
      <WeatherIcon kind={kind} className={s.icon} />
      <span aria-hidden="true" className={s.temp}>
        {temp}
      </span>
      {look === 'tv' ? null : (
        <span aria-hidden="true" className={s.word}>
          {t(`kind.${kind}`)}
        </span>
      )}
    </span>
  );
}
