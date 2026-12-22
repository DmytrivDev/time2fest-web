/**
 * «Свято завершено» (рішення власника 2026-12-22): після кінця свята рядки «свято триває» (паспорт) змінюються на «свято
 * завершено». Кінець свята - одна функція для всього сайту, `celebrationEndAt` (остання північ + `CELEBRATION_TAIL`, 2 год),
 * та сама, що в сторінки підтримки («Свято скінчилось»). Час - лише з годинника сайту (`useNow`), не `Date.now()`.
 */
import { getData } from '@/lib/data/load';
import { useNow, useTimeReady } from '@/lib/time/TimeProvider';
import { celebrationEndAt, type Ms, type ZonesLike } from '@time2fest/rules/time';

/** Свято скінчилось (`now` пізніше за `celebrationEndAt`, межа ще належить святу). Невідомий час (`0`) чи немає поясів - ні. */
export function isFestOver(now: Ms, data: ZonesLike): boolean {
  return now > 0 && data.zones.length > 0 && now > celebrationEndAt(data);
}

/** `isFestOver` за годинником сайту; до готовності часу (сервер, гідратація) - `false`. */
export function useFestOver(): boolean {
  const ready = useTimeReady();
  const now = useNow({ granularity: 'minute' });
  return ready && isFestOver(now, getData());
}

/**
 * Початок свята - перша північ сезону (Кірітіматі), рішення 2026-12-22: святковий стан сайту вмикається раніше (00:00 UTC
 * 31 грудня), але «свято триває», «зараз», «наживо» - лише з першої півночі; до неї - «попереду», «далі».
 */
export function festStartAt(data: ZonesLike): Ms {
  let first = Infinity;
  for (const z of data.zones) if (z.midnightMs < first) first = z.midnightMs;
  return first;
}

/** Свято вже йде: настала перша північ сезону. Невідомий час (`0`) чи немає поясів - ні. */
export function isFestRunning(now: Ms, data: ZonesLike): boolean {
  return now > 0 && data.zones.length > 0 && now >= festStartAt(data);
}
