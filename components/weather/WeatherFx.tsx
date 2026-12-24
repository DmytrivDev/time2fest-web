'use client';

import { useEffect, useRef } from 'react';
import { useReducedMotion } from '@/lib/a11y/reducedMotion';
import { runWeatherFx, weatherFx } from '@/lib/weather/fx';
import { usePlaceWeather, type WeatherPlace } from './SceneWeather';

/**
 * Ефект погоди місця (власник 2026-12-25): стоїть одразу після ілюстрації сцени, під текстом. Немає даних, ясно чи людина
 * просила менше руху - нічого. Поверх відео не буває: сцена й відео ніколи не показуються разом.
 */
export function WeatherFx({ place }: { place: WeatherPlace | undefined }) {
  const kind = usePlaceWeather(place)?.[1];
  const reduced = useReducedMotion();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const on = Boolean(kind && !reduced && weatherFx(kind));
  useEffect(() => {
    if (on && kind && ref.current) return runWeatherFx(ref.current, kind);
  }, [on, kind]);
  return on ? <canvas ref={ref} aria-hidden="true" data-weather-fx={kind} className="pointer-events-none absolute inset-0 size-full" /> : null;
}
