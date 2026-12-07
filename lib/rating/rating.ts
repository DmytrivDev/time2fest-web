/**
 * «Рейтинг святкувань» (рішення власника 2026-11-07, концепція `rating-concept-2026-11-07.md`, дошки `Desk-Rating-New`
 * v2): один рейтинг — за зірками; у ньому головні святкування (`isRateable`), північ яких уже минула.
 *
 * Місце визначає зважена оцінка: `W = (v·R + m·P) / (v + m)`, де R — середня оцінка святкування, v — кількість
 * оцінок, P = min(R, C), C — середня середніх святкувань з оцінками, m — адаптивна довіра (половина медіани кількості
 * оцінок, від 1 до 200). Мало оцінок — рядок показує майже власну середню; оцінка нижче середньої не підтягується;
 * вища за середню стягується до C, тож мала подія не обганяє ту, що має сотні оцінок, на вдалій середній.
 *
 * Тут лише чиста частина: формула, ряди з агрегатів сервера (`buildRatingState`), порядковий числівник. Агрегати
 * («оцінки світу») дає сервіс `rating` (`lib/api/contracts/rating.ts`); у прототипі їх імітує `lib/api/sim/rating.ts`.
 * Оцінювання закривається через 12 год після останнього Нового року (адмінка).
 */
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import type { RatingAggregate } from '@/lib/api/contracts/rating';
import type { Dataset, Ms, Stars } from '@/lib/data/types';
import { isRateable } from '@/lib/passport/passport';
import { countryHref } from '@/lib/live/countryHref';
import { isRatingClosed, isRatingOpenFor, ratingCloseAt } from '@time2fest/rules/time';

// Формула й «довіра» m (200) — у спільних правилах: сайт і сервер рахують однаково.
export { RATING_ALPHA, RATING_TRUST_MAX, RATING_TRUST_MIN, trustOf, weightedScore as weighted } from '@time2fest/rules/rating';

export interface RatingRow {
  eventId: string;
  city: string;
  countryIso: string;
  flagCode: string;
  href: string;
  /** Середня оцінка R і кількість оцінок v (разом з оцінкою людини). */
  mean: number;
  votes: number;
  /** Зважена оцінка W — за нею місце. */
  score: number;
  place: number;
  /** Оцінка людини; `undefined` — не оцінювала. */
  mine?: Stars;
}

export interface RatingAhead {
  eventId: string;
  city: string;
  flagCode: string;
  midnightMs: Ms;
}

export interface RatingState {
  rows: RatingRow[];
  ahead: RatingAhead[];
  totalVotes: number;
  closeAt: Ms;
  closed: boolean;
}

/** Порядковий числівник для «6-те місце»: 1-ше, 2-ге, 3-тє, 7-ме, 40-ве, 11-те… */
export function ukOrdinal(n: number): string {
  // Демо англійською (2026-12-07): 1st, 2nd, 3rd, 11th…
  if (SITE_LOCALE === 'en') return `${n}${[11, 12, 13].includes(n % 100) ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
  const two = n % 100;
  const one = n % 10;
  if (two >= 10 && two < 20) return `${n}-те`;
  if (one === 0) return two === 40 ? `${n}-ве` : `${n}-те`;
  return `${n}-${['', 'ше', 'ге', 'тє', 'те', 'те', 'те', 'ме', 'ме', 'те'][one]}`;
}

/** Що дає сервіс рейтингу для побудови рядів (`RatingBoard` без часу закриття). */
export interface RatingAggregates {
  rows: readonly RatingAggregate[];
  totalVotes: number;
  mine: Readonly<Record<string, Stars>>;
}

/**
 * Ряди рейтингу з агрегатів сервера й каталогу: назви, прапори, посилання — з каталогу; місце, середню й зважену оцінку
 * дає сервер. `ahead` («ще попереду») і `closed` залежать лише від часу сайту `now`.
 */
export function buildRatingState(data: Dataset, now: Ms, agg: RatingAggregates): RatingState {
  const rows: RatingRow[] = [...agg.rows]
    // Святкування без жодного голосу (OQ-2) — у кінці списку, без місця; решта — за місцем сервера.
    .sort((a, b) => Number(a.votes === 0) - Number(b.votes === 0) || a.place - b.place)
    .map((r) => {
      const e = data.eventsById.get(r.eventId);
      const country = e ? data.countriesByIso.get(e.countryIso) : undefined;
      const own = agg.mine[r.eventId];
      return {
        eventId: r.eventId,
        city: e ? (data.citiesById.get(e.cityId)?.name.uk ?? e.id) : r.eventId,
        countryIso: e?.countryIso ?? '',
        flagCode: country?.flagCode ?? e?.countryIso ?? '',
        href: country && e ? countryHref(country, { eventId: e.id }) : '/',
        mean: r.mean,
        votes: r.votes,
        score: r.score,
        place: r.place,
        ...(own ? { mine: own } : {}),
      };
    });
  const ahead = data.events
    .filter((e) => isRateable(data, e.id) && !isRatingOpenFor(now, e.midnightMs))
    .sort((a, b) => a.midnightMs - b.midnightMs)
    .map((e) => ({
      eventId: e.id,
      city: data.citiesById.get(e.cityId)?.name.uk ?? e.id,
      flagCode: data.countriesByIso.get(e.countryIso)?.flagCode ?? e.countryIso,
      midnightMs: e.midnightMs,
    }));
  const closeAt = ratingCloseAt(data);
  return { rows, ahead, totalVotes: agg.totalVotes, closeAt, closed: isRatingClosed(now, data) };
}
