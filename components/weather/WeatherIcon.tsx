import type { ReactNode } from 'react';
import type { WeatherKind } from '@/lib/weather/kinds';
import s from './weather.module.css';

const CLOUD = <path d="M7.2 15.5a3.7 3.7 0 0 1-.3-7.4 5.2 5.2 0 0 1 10-.6 4 4 0 0 1 .4 8z" />;
const SMALL_CLOUD = <path d="M9 19.5a3.2 3.2 0 0 1-.2-6.4 4.5 4.5 0 0 1 8.6-.5 3.5 3.5 0 0 1 .4 6.9z" />;
const flake = (x: number, y: number) => <path key={`${x}`} d={`M${x} ${y - 1.7}v3.4M${x - 1.5} ${y - 0.85}l3 1.7M${x + 1.5} ${y - 0.85}l-3 1.7`} strokeWidth={1.3} />;

/** Ті самі штрихи, що в набору іконок сайту (24 × 24, 1.8): хмари білі, сонце, місяць і блискавка - жовті, опади - блакитні. */
const ART: Record<WeatherKind, ReactNode> = {
  sun: (
    <g className={s.gold}>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4" />
    </g>
  ),
  night: <path className={s.gold} d="M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2z" />,
  partly: (
    <>
      <path className={s.gold} d="M5.6 11.6a4 4 0 1 1 6.6-4M8.4 1.8v1.4M2 8.2h1.4M3.9 3.7l1 1M12.9 3.7l-1 1" />
      {SMALL_CLOUD}
    </>
  ),
  'partly-night': (
    <>
      <path className={s.gold} d="M5.3 12.3A5 5 0 0 1 7.6 3a5.2 5.2 0 0 0 4.6 5.2" />
      {SMALL_CLOUD}
    </>
  ),
  cloud: <path d="M7.2 18a4.2 4.2 0 0 1-.3-8.4 5.9 5.9 0 0 1 11.3-.7 4.6 4.6 0 0 1 .5 9.1z" />,
  fog: (
    <>
      <path d="M6 12.4a3.6 3.6 0 0 1 .9-6.6 5.2 5.2 0 0 1 10 .4 3.6 3.6 0 0 1 1.6 6.2" />
      <path d="M4 16h16M6.5 19.6h11" />
    </>
  ),
  rain: (
    <>
      {CLOUD}
      <path className={s.wet} d="M9.2 18.6l-.9 2.2M14.8 18.6l-.9 2.2" />
    </>
  ),
  'heavy-rain': (
    <>
      {CLOUD}
      <path className={s.wet} d="M7.8 18.2l-1.5 3.6M12.2 18.2l-1.5 3.6M16.6 18.2l-1.5 3.6" />
    </>
  ),
  thunder: (
    <>
      {CLOUD}
      <path className={s.gold} d="M12.8 12.6l-2.6 4.2h3.4l-2.2 4.4" />
    </>
  ),
  sleet: (
    <>
      {CLOUD}
      <path className={s.wet} d="M8.8 18.4l-1 2.6" />
      <g className={s.wet}>{flake(15, 20)}</g>
    </>
  ),
  snow: (
    <>
      {CLOUD}
      <g className={s.wet}>{[flake(8.6, 20), flake(15.2, 20)]}</g>
    </>
  ),
  'heavy-snow': (
    <>
      <path d="M7.2 13.2a3.6 3.6 0 0 1-.3-7.2 5.2 5.2 0 0 1 10-.6 3.9 3.9 0 0 1 .4 7.8z" />
      <g className={s.wet}>{[flake(6.8, 17), flake(12, 17), flake(17.2, 17), flake(9.4, 21.4), flake(14.6, 21.4)]}</g>
    </>
  ),
};

export function WeatherIcon({ kind, className }: { kind: WeatherKind; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className}>
      {ART[kind]}
    </svg>
  );
}
