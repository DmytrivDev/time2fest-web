/** Гірлянда з прапорами: блоки паса на головній (`PassJourney`, `PassOwned`) і свята року на «Моїх подарунках». */
import { Flag } from '@/components/primitives/Flag';
import type { Stamp } from '@/lib/data/types';
import { formatClock } from '@/lib/i18n/time';
import type { PassportStamp } from '@/lib/passport/passport';
import s from './PassShowcase.module.css';

/** Скільки прапорів на гірлянді: широкий блок - 5, телефон - 4 (зайвий має `data-wide`). */
export const MAX = 5;
const PHONE = 4;
/** Міста на гірлянді для тих, у кого штампів немає. */
export const SAMPLE: readonly Stamp[] = (
  [
    ['evt_rio-de-janeiro_2027', 'BR'],
    ['evt_buenos-aires_2027', 'AR'],
    ['evt_st-johns_2027', 'CA'],
    ['evt_new-york_2027', 'US'],
    ['evt_mexico-city_2027', 'MX'],
  ] as const
).map(([eventId, countryIso]) => ({ eventId, countryIso, cityName: '', illustrationId: '', grantedAt: 0, presenceSource: 'room' }));
/** Порожні дуги з кожного боку, щоб один-три прапори висіли посередині, а не на розтягнутому дроті. */
const SIDE: Record<number, number> = { 1: 2, 2: 1, 3: 1 };
/** Вогники на дузі: частка ширини й висота на кривій `M0 2Q50 54 100 2`. */
const LIGHTS = [0.1, 0.26, 0.42, 0.58, 0.74, 0.9].map((u) => ({ left: `${u * 100}%`, top: `${(2 * (1 - u) ** 2 + 108 * u * (1 - u) + 2 * u * u + 3).toFixed(1)}px` }));

export function Swag() {
  return (
    <>
      <svg className={s.wire} viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 2Q50 54 100 2" fill="none" stroke="#C79A52" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {LIGHTS.map((x) => (
        <i key={x.left} className={s.light} style={x} aria-hidden="true" />
      ))}
    </>
  );
}

export function Garland({ rows, label }: { rows: readonly PassportStamp[]; label: string }) {
  const side = SIDE[rows.length] ?? 0;
  // На телефоні лишаємо не більше чотирьох дуг: спершу зникають крайні порожні, далі найдавніший штамп.
  const empty = (from: 'l' | 'r') =>
    Array.from({ length: side }, (_, i) => (
      <li key={`${from}${i}`} className={s.stop} aria-hidden="true" data-wide={rows.length === 3 || (rows.length === 1 && i === (from === 'l' ? 0 : side - 1)) || undefined}>
        <Swag />
      </li>
    ));
  return (
    <ol className={s.garland} aria-label={label}>
      {empty('l')}
      {rows.map((r, i) => (
        <li key={r.eventId} className={s.stop} data-stop={r.countryIso} data-wide={i < rows.length - PHONE || undefined}>
          <Swag />
          <span className={s.ring} aria-hidden="true">
            <Flag code={r.flagCode} size="lg" decorative />
          </span>
          <span className={s.city}>{r.city}</span>
          <span className={s.time}>{formatClock(r.midnightMs)}</span>
        </li>
      ))}
      {empty('r')}
    </ol>
  );
}
