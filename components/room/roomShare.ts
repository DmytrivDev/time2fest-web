/**
 * Чисті помічники кімнати перегляду: посилання «Поділитися кімнатою» (`?w=`), ланцюг джерел події, назва й прапор
 * вікна за даними. Без React; виокремлено з `RoomLive.tsx` (WP-F).
 */
import { SITE_HOST } from '@/lib/config/site';
import type { Dataset, GuestRoomWindow } from '@/lib/data/types';
import type { PlayerChainInput } from '@/lib/player/PlayerProvider';
import { posOf } from '@/stores/room';
import { FULL_SITE_BUILD, withBasePath } from '@/lib/i18n/basePath';
import { isSceneId, sceneEventId } from '@/lib/live/sceneId';
import { streamTitleOf } from '@/lib/live/streamTitle';

/**
 * Ланцюжок події для вікна кімнати: обрана трансляція як є (без заглушки головного святкування, як у `countryChainInput`).
 * Вікно-місце (`auto`) до півночі понад 30 хв показує сцену, обрана людиною трансляція грає одразу.
 */
export function roomChainInput(data: Dataset, eventId: string, preferredSourceId?: string, auto = false): PlayerChainInput {
  if (isSceneId(preferredSourceId)) return { eventId, sources: [], scene: true };
  const sources = data.chainsByEventId.get(eventId)?.sources ?? [];
  if (!preferredSourceId) return { eventId, sources };
  return { eventId, sources, preferredSourceId, ...(FULL_SITE_BUILD && !auto ? { explicit: true } : {}) };
}

export function sourceTitle(data: Dataset, w: Pick<GuestRoomWindow, 'eventId' | 'sourceId'>): string {
  const src = data.chainsByEventId.get(w.eventId)?.sources.find((x) => x.id === w.sourceId);
  if (src) return streamTitleOf(src);
  const ev = data.eventsById.get(w.eventId);
  return ev ? (data.citiesById.get(ev.cityId)?.name.uk ?? '') : '';
}

export function flagOf(data: Dataset, eventId: string): string {
  const ev = data.eventsById.get(eventId);
  const c = ev ? data.countriesByIso.get(ev.countryIso) : undefined;
  return c?.flagCode ?? ev?.countryIso.toLowerCase() ?? '';
}

/**
 * Посилання «Поділитися кімнатою»: `?w=` — джерела за місцями сітки (0 — верхнє ліве … 3 — нижнє праве), порожнє місце —
 * порожній елемент: `?w=a,,,b` — вікна на місцях 1 і 4. Друг бачить трансляції на тих самих місцях.
 * Сцена — її id (`scene:<eventId>`), вікно-місце — `~` після id (`GuestRoomWindow.auto`).
 */
const AUTO = '~';

export function roomShareUrl(windows: readonly GuestRoomWindow[], origin = typeof window !== 'undefined' ? window.location.origin : `https://${SITE_HOST}`): string {
  const byPos: string[] = [];
  windows.forEach((w, i) => {
    byPos[posOf(w, i)] = encodeURIComponent(w.sourceId) + (w.auto ? AUTO : '');
  });
  return `${origin}${withBasePath('/room/')}?w=${Array.from(byPos, (x) => x ?? '').join(',')}`;
}

/** `?w=` → вікна з місцями сітки; невідомі джерела й повтори пропускаємо, місця інших вікон не зсуваються. */
export function parseRoomShare(raw: string, data: Pick<Dataset, 'chainsByEventId'> & Partial<Pick<Dataset, 'eventsById'>>): GuestRoomWindow[] {
  const list: GuestRoomWindow[] = [];
  raw.split(',').forEach((part, pos) => {
    if (!part || pos > 3) return;
    const auto = part.endsWith(AUTO);
    const id = decodeURIComponent(auto ? part.slice(0, -AUTO.length) : part);
    if (list.some((w) => w.sourceId === id)) return;
    const scene = sceneEventId(id);
    if (scene) {
      if (data.eventsById?.has(scene)) list.push({ slot: list.length, sourceId: id, eventId: scene, pos });
      return;
    }
    for (const [eventId, chain] of data.chainsByEventId) {
      if (chain.sources.some((x) => x.id === id)) {
        list.push({ slot: list.length, sourceId: id, eventId, pos, ...(auto ? { auto: true as const } : {}) });
        return;
      }
    }
  });
  return list;
}
