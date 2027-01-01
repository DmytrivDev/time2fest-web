import type { Dataset, Ms } from '@/lib/data/types';

/** Скільки після останньої півночі ще стоїть сцена останнього місця (салют і «2027»), перш ніж її змінить «Весь світ у 2027». */
export const WORLD_ARRIVED_AFTER = 5 * 60_000;

/** Мить, з якої весь світ уже в новому році (власник 2027-01-01): остання північ сезону + 5 хв. */
export function worldArrivedAt(data: Pick<Dataset, 'events'>): Ms {
  return data.events.reduce((m, e) => Math.max(m, e.midnightMs), 0) + WORLD_ARRIVED_AFTER;
}

/** Остання північ уже минула. Поки час невідомий (`now` = 0, статичний HTML) — ні. */
export function worldArrived(now: Ms, data: Pick<Dataset, 'events'>): boolean {
  return now > 0 && data.events.length > 0 && now >= worldArrivedAt(data);
}

/**
 * Скрипт статичного HTML: після останньої півночі заповнювачі «Зараз в ефірі» й «Зараз і далі» (`data-fest-rows`) сховано ще
 * до JS, тож сторінка не стрибає. Час браузера тут лише для вигляду заповнювачів; самі блоки вирішує час сайту.
 */
export function worldArrivedScript(data: Pick<Dataset, 'events'>): string {
  return `if(Date.now()>=${worldArrivedAt(data)}){const s=document.createElement("style");s.textContent="[data-fest-rows]{display:none}";document.head.appendChild(s)}`;
}
