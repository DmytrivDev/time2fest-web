/**
 * Коли на місці відео — сцена відліку, а коли трансляція (святковий стан; демо й передстарт — як було).
 *
 * Рішення власника 2026-12-28: сам сайт показує сцену, доки не настав час саме цієї трансляції (`STREAM_LEADS_MS`): справжнє
 * святкування — за 60 хвилин до півночі місця, звичайний телеефір — за 30, вебкамера — за 10 і лише коли нічого кращого немає.
 * Краща трансляція, що з'явилась пізніше, сама замінює гіршу. Шість головних місць (`lib/live/headline`) не чекають: їхнє
 * святкування показуємо, щойно воно пішло. Так у всіх місцях, де вибирає сайт: головна, сторінка країни, режим вечірки, місце,
 * додане в кімнату. Що людина обрала сама (трансляцію чи сцену), те й показуємо: таке позначає ланцюжок
 * (`PlayerChainInput.explicit` / `scene`), і ця межа його не стосується.
 *
 * Власник 2026-12-31: у місць найближчої півночі ці межі не діють - будь-яка трансляція, що вже йде (святкування, телеканал,
 * вебкамера), стає на місце сцени одразу (`isNextMidnight`). Межі лишаються для місць, чия північ пізніше.
 *
 * Доба (`WAITING_SCREEN_MS`) — інше: «Почнеться о 00:51» без дати однозначне лише в останню добу, і ТВ раніше не пропонує
 * перемкнути на вебкамеру.
 */
import { getStreamChains } from '@/lib/api/hooks/live';
import { patchedData } from '@/lib/api/hooks/site';
import { STREAM_LEADS_MS } from '@time2fest/rules/schedule';
import { getData } from '@/lib/data/load';
import type { Ms, StreamChain, StreamSource } from '@/lib/data/types';
import { firstPlayableSource, isPlayable } from '@/lib/engine/sourceStatus';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { celebrates, HEADLINE_EVENTS } from '@/lib/live/headline';
import { sourceTier } from '@/lib/live/sourceRank';
import { broadcastInfo, type BroadcastStatus } from '@/lib/prelaunch/broadcastStatus';

/** Від скількох мс до початку трансляції замість екрана «Почнеться о …» — сцена відліку. */
export const WAITING_SCREEN_MS = 24 * 3_600_000;

/** До `at` (початок трансляції чи північ) доба й більше; `now` ≤ 0 — час ще невідомий (гідратація): ні. */
export function farAhead(at: Ms | null | undefined, now: Ms, full: boolean = FULL_SITE_BUILD): boolean {
  return full && typeof at === 'number' && Number.isFinite(at) && now > 0 && at - now >= WAITING_SCREEN_MS;
}

/** Чи `at` - найближча північ свята (її зараз чекають головна й режим вечірки). */
function isNextMidnight(at: Ms, now: Ms): boolean {
  if (at <= now) return false;
  return !patchedData().eventsBySlot.some((s) => s.midnightMs > now && s.midnightMs < at && s.events.some((e) => e.isMainCelebration));
}

/** Чи настав час цієї трансляції: `left` — скільки до півночі місця (після півночі — від'ємне). */
function isOpen(eventId: string, s: StreamSource, left: Ms, now: Ms): boolean {
  if (left <= STREAM_LEADS_MS.webcam) return true;
  if (isPlayable(s, now) && isNextMidnight(now + left, now)) return true;
  // Святкування справді йде: у головному місці — одразу, деінде — за 60 хв. Те, що лише мало початись, — як телеефір.
  if (celebrates(s, now)) return HEADLINE_EVENTS.has(eventId) || left <= STREAM_LEADS_MS.celebration;
  return sourceTier(s) !== 'webcam' && left <= STREAM_LEADS_MS.tv;
}

/** Скільки до півночі події; `null` — межа не діє (демо, час невідомий, події немає). */
function leftTo(eventId: string | null | undefined, now: Ms, full: boolean): Ms | null {
  const midnight = full && eventId && now > 0 ? patchedData().eventsById.get(eventId)?.midnightMs : undefined;
  return midnight === undefined ? null : midnight - now;
}

/** Джерела події, чий час ще не настав: сайт сам їх не вмикає (людина може). Порядок і номери режиму вечірки не важать. */
export function closedSourceIds(eventId: string | null | undefined, now: Ms, full: boolean = FULL_SITE_BUILD): string[] {
  const left = leftTo(eventId, now, full);
  if (left === null || left <= STREAM_LEADS_MS.webcam) return [];
  return (getStreamChains().get(eventId!)?.sources ?? []).filter((s) => !isOpen(eventId!, s, left, now)).map((s) => s.id);
}

/**
 * Сайт сам відео ще не вмикає, на місці плеєра сцена відліку. `sourceId` — питання про одну трансляцію: чи не зарано саме для
 * неї. Без нього — про місце: зарано для всього, що там уже йде.
 */
export function sceneAheadOfEvent(eventId: string | null | undefined, now: Ms, full: boolean = FULL_SITE_BUILD, sourceId?: string): boolean {
  const left = leftTo(eventId, now, full);
  if (left === null || left <= STREAM_LEADS_MS.webcam) return false;
  const sources = getStreamChains().get(eventId!)?.sources ?? [];
  if (sourceId) {
    const own = sources.find((s) => s.id === sourceId);
    return own ? !isOpen(eventId!, own, left, now) : left > STREAM_LEADS_MS.tv;
  }
  const running = sources.filter((s) => isPlayable(s, now));
  if (running.some((s) => isOpen(eventId!, s, left, now))) return false;
  return left > STREAM_LEADS_MS.tv || running.length > 0;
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

/** Підпис сцени: статус місця до першої півночі або `held` — трансляція вже є, але її час на екрані ще не настав. */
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
