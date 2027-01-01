/**
 * Чисті помічники сторінки країни (S-COUNTRY): місце ефіру з події, ланцюжок події для плеєра, «наступна подія» після
 * півночі, пояс для вибору в шапці, пояс/подія з адреси (`?e=` / `?zone=` / `?s=`). Без React; виокремлено з
 * `CountryLive.tsx` (WP-F).
 */
import type { CountryZoneOption } from '@/components/country/CountryHeader';
import type { Dataset, Ms, ScheduledEvent } from '@/lib/data/types';
import { airSlots, pickSlotEvent } from '@/lib/engine/currentAirEvent';
import { isReducedMotionNow } from '@/lib/a11y/reducedMotion';
import { countryEventsInZone, countryStreamRows } from '@/lib/live/countryData';
import type { CountryPageModel } from '@/lib/pages/countryPages';
import { countryHref, type AirPlace } from '@/lib/player/BroadcastController';
import type { PlayerChainInput } from '@/lib/player/PlayerProvider';
import { utcLabel } from '@/lib/map/model';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { headlineSource } from '@/lib/live/headline';
import { isSceneId, sceneEventId } from '@/lib/live/sceneId';

export function placeOf(data: Dataset, event: ScheduledEvent | undefined | null): AirPlace | null {
  if (!event) return null;
  const country = data.countriesByIso.get(event.countryIso);
  return {
    event,
    city: data.citiesById.get(event.cityId),
    country,
    href: country ? countryHref(country, { eventId: event.id }) : null,
  };
}

/**
 * Ланцюжок події для плеєра. Без обраної людиною трансляції — головне святкування (`kind: 'main'`), якщо воно є: ще не
 * почалось — на місці відео заглушка «Очікуйте трансляцію» (правка власника 2026-11-11), а не перша-ліпша вебкамера; і коли
 * час початку невідомий чи вже минув (2026-11-13). Обрана людиною трансляція, що «очікується» без часу початку, — теж заглушка.
 */
export function countryChainInput(data: Dataset, eventId: string, preferredSourceId?: string, now: Ms = 0): PlayerChainInput {
  if (isSceneId(preferredSourceId)) return { eventId, sources: [], scene: true };
  const sources = data.chainsByEventId.get(eventId)?.sources ?? [];
  // Обране людиною грає одразу, а не за 30 хв до півночі (`lib/player/sceneAhead`).
  const explicit = preferredSourceId && FULL_SITE_BUILD ? { explicit: true } : {};
  const live = headlineSource(eventId, data.chainsByEventId.get(eventId), now)?.id;
  const preferred = preferredSourceId ?? live ?? sources.find((s) => s.kind === 'main')?.id;
  if (!preferred) return { eventId, sources };
  const wait = !preferredSourceId || sources.find((s) => s.id === preferred)?.status === 'expected';
  return { eventId, sources, preferredSourceId: preferred, ...(wait ? { waitForPreferred: true } : {}), ...explicit };
}

/** Угору до плеєра (вибір трансляції в списку під ним). */
export function scrollToPlayer() {
  window.scrollTo({ top: 0, behavior: isReducedMotionNow() ? 'auto' : 'smooth' });
}

/** Наступна подія розкладу після півночі `event` (для «· далі: …» у пульті): подія наступного слота ефіру; вона вже минула - `null`. */
export function nextAfter(data: Dataset, event: ScheduledEvent, now: Ms): ScheduledEvent | null {
  const slot = airSlots(data).find((s) => s.midnightMs > event.midnightMs);
  return slot && slot.midnightMs > now
    ? (pickSlotEvent(now, slot.events, data.countriesByIso, data.chainsByEventId, slot.faceId)?.event ?? null)
    : null;
}

/** Події сторінки (пояс, у США — регіон): події країни в поясі лише з міст сторінки; головна — перша. */
export function pageEvents(data: Dataset, iso: string, page: Pick<CountryPageModel, 'zoneId' | 'cityIds'>): ScheduledEvent[] {
  return countryEventsInZone(data, iso, page.zoneId).filter((e) => page.cityIds.includes(e.cityId));
}

/**
 * «Коли північ за моїм часом?» у питаннях сторінки країни (рішення 2026-12-22): до півночі поясу сторінки — `a`
 * («настане»), від неї — `aPast` («настала»). Північ — події сторінки (сторінка поясу чи головний пояс основи), не першого
 * поясу країни; невідомий час (`0`) — `a`.
 */
export function faqWhenKey(midnightMs: Ms | undefined, now: Ms): 'a' | 'aPast' {
  return midnightMs !== undefined && now > 0 && now >= midnightMs ? 'aPast' : 'a';
}

/** `data-zone-option` вкладки: пояс; регіон США, що не головний у поясі, — `<пояс>@<регіон>`. */
export function pageOptionId(page: Pick<CountryPageModel, 'zoneId' | 'zoneMain' | 'regionId' | 'slug'>): string {
  return page.zoneMain ? page.zoneId : `${page.zoneId}@${page.regionId ?? page.slug ?? ''}`;
}

/**
 * Вкладка сторінки поясу/регіону для шапки (SPEC-24): назва (регіон чи головне місто поясу), «UTC−5», північ, скільки
 * трансляцій на сторінці, адреса сторінки; `grouped` — США: між групами поясів розділювач з «UTC−5».
 */
export function pageOption(
  data: Dataset,
  iso: string,
  page: CountryPageModel,
  title: string,
  now: Ms,
  streamsNote: (n: number) => string,
  grouped: boolean,
): CountryZoneOption | null {
  const zone = data.zonesById.get(page.zoneId);
  if (!zone) return null;
  const utc = utcLabel(zone.offsetMinutes);
  const n = countryStreamRows(data, iso, zone.id, now).filter((r) => page.cityIds.includes(data.eventsById.get(r.eventId)?.cityId ?? '')).length;
  return {
    id: pageOptionId(page),
    utc,
    city: title,
    midnightMs: zone.midnightMs,
    note: streamsNote(n),
    href: page.path,
    ...(grouped ? { group: utc } : {}),
  };
}

/** `?s=scene:<eventId>` — сцена відліку саме цієї події (повний сайт). */
export function isScene(s: string | null | undefined, eventId: string): boolean {
  return FULL_SITE_BUILD && sceneEventId(s) === eventId;
}

/** Що відкрити на сторінці країни з адреси (`?e=` подія / `?zone=` пояс, `countryHref`): пояс і, можливо, подія. */
export interface CountryFocus {
  zoneId: string;
  eventId: string | null;
  /** Обрана трансляція події (`?s=`). */
  sourceId?: string | null;
}

export function countryFocusFrom(
  data: Dataset,
  iso: string,
  zoneIds: readonly string[],
  e: string | null,
  zone: string | null,
  s: string | null = null,
): CountryFocus | null {
  const ev = e ? data.eventsById.get(e) : undefined;
  if (ev && ev.countryIso === iso && zoneIds.includes(ev.zoneId)) {
    const src = s ? data.chainsByEventId.get(ev.id)?.sources.find((x) => x.id === s) : undefined;
    const sourceId = isScene(s, ev.id) ? s! : src?.id;
    return { zoneId: ev.zoneId, eventId: ev.id, ...(sourceId ? { sourceId } : {}) };
  }
  if (zone && zoneIds.includes(zone)) return { zoneId: zone, eventId: null };
  return null;
}
