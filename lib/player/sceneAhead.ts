/**
 * Коли на місці відео — сцена відліку, а коли трансляція (святковий стан; демо й передстарт — як було).
 *
 * Рішення власника 2026-12-25: сам сайт показує сцену, доки до півночі місця понад 30 хвилин (`STREAM_LEAD_MS`), навіть коли
 * трансляція вже йде; за 30 хвилин трансляція стає на місце сцени сама. Шість головних місць (`lib/live/headline`) не чекають:
 * їхнє святкування показуємо, щойно воно пішло; їхній запас (ТБ, вебкамери) — за 30 хвилин, як усюди. Так у всіх місцях, де вибирає сайт: головна, сторінка
 * країни, режим вечірки, місце, додане в кімнату. Що людина обрала сама (трансляцію чи сцену), те й показуємо: таке
 * позначає ланцюжок (`PlayerChainInput.explicit` / `scene`), і ця межа його не стосується.
 *
 * Доба (`WAITING_SCREEN_MS`) — інше: «Почнеться о 00:51» без дати однозначне лише в останню добу, і ТВ раніше не пропонує
 * перемкнути на вебкамеру.
 */
import { getStreamChains } from '@/lib/api/hooks/live';
import { patchedData } from '@/lib/api/hooks/site';
import { STREAM_LEAD_MS } from '@time2fest/rules/schedule';
import { getData } from '@/lib/data/load';
import type { Ms, StreamChain } from '@/lib/data/types';
import { firstPlayableSource } from '@/lib/engine/sourceStatus';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { headlineSource } from '@/lib/live/headline';
import { broadcastInfo, type BroadcastStatus } from '@/lib/prelaunch/broadcastStatus';

/** За скільки до півночі місця трансляція стає на місце сцени відліку. */
export { STREAM_LEAD_MS };

/** Від скількох мс до початку трансляції замість екрана «Почнеться о …» — сцена відліку. */
export const WAITING_SCREEN_MS = 24 * 3_600_000;

/** До `at` (початок трансляції чи північ) доба й більше; `now` ≤ 0 — час ще невідомий (гідратація): ні. */
export function farAhead(at: Ms | null | undefined, now: Ms, full: boolean = FULL_SITE_BUILD): boolean {
  return full && typeof at === 'number' && Number.isFinite(at) && now > 0 && at - now >= WAITING_SCREEN_MS;
}

/**
 * До півночі події (місця) понад 30 хв — сайт сам відео не вмикає, на місці плеєра сцена відліку. `sourceId` — що саме грав
 * би плеєр: головне місце не чекає лише зі своїм святкуванням, а не із запасом, на який плеєр відступив.
 */
export function sceneAheadOfEvent(eventId: string | null | undefined, now: Ms, full: boolean = FULL_SITE_BUILD, sourceId?: string): boolean {
  if (!full || !eventId || now <= 0) return false;
  const midnight = patchedData().eventsById.get(eventId)?.midnightMs;
  if (midnight === undefined || midnight - now <= STREAM_LEAD_MS) return false;
  const chain = getStreamChains().get(eventId);
  const played = sourceId ? chain?.sources.filter((s) => s.id === sourceId) : chain?.sources;
  return !headlineSource(eventId, { eventId, sources: played ?? [] }, now, full);
}

/** До півночі події доба й більше: перемкнути на її вебкамеру ще не пропонуємо. */
export function farAheadOfEvent(eventId: string | null | undefined, now: Ms, full: boolean = FULL_SITE_BUILD): boolean {
  return full && !!eventId && farAhead(patchedData().eventsById.get(eventId)?.midnightMs, now, full);
}

/** Перша північ сезону (Кірітіматі), мс epoch UTC; немає поясів - `Infinity`. */
export function firstMidnightMs(): Ms {
  return Math.min(...getData().zones.map((z) => z.midnightMs));
}

/**
 * Підпис сцени відліку плеєра до першої півночі сезону (рішення 2026-12-22): статус трансляції місця
 * (`lib/prelaunch/broadcastStatus`) - один для сцени без джерела (`countdown-scene`) і сцени, де джерело в даних ще
 * «очікується» (`expected-scene`, Токіо). `null` - підпис як був (після першої півночі, режим відліку, демо, невідомий час).
 * Вибір відео автопілотом від цього не залежить.
 */
export function preStartSceneStatus(
  kind: string,
  place: { countryIso: string; zoneId: string },
  now: Ms,
  opts: { countdownMode?: boolean; full?: boolean; firstMidnight?: Ms } = {},
): BroadcastStatus | null {
  const { countdownMode = false, full = FULL_SITE_BUILD, firstMidnight = firstMidnightMs() } = opts;
  if (!full || countdownMode || now <= 0 || now >= firstMidnight) return null;
  if (kind !== 'countdown-scene' && kind !== 'expected-scene') return null;
  return broadcastInfo(place.countryIso, place.zoneId).status;
}

/** Підпис сцени: статус місця до першої півночі або `held` — трансляція вже є, але з'явиться за 30 хв до півночі. */
export type SceneStatus = BroadcastStatus | 'held';

export function sceneStatusOf(
  kind: string,
  event: { id: string; countryIso: string; zoneId: string },
  chain: StreamChain | undefined,
  now: Ms,
  opts: { countdownMode?: boolean; full?: boolean } = {},
): SceneStatus | null {
  const full = opts.full ?? FULL_SITE_BUILD;
  const pre = preStartSceneStatus(kind, event, now, opts);
  if (!full || opts.countdownMode || (kind !== 'countdown-scene' && kind !== 'expected-scene')) return pre;
  // За добу й більше (вебкамера, що йде цілий рік) — статус місця, як і був.
  if (pre && farAheadOfEvent(event.id, now, full)) return pre;
  return sceneAheadOfEvent(event.id, now, full) && firstPlayableSource(chain, now) ? 'held' : pre;
}
