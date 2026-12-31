/**
 * «Зараз в ефірі» (рішення власника 2026-12-29): усе, що справді йде зараз, по всьому світу - головні святкування, телеканали,
 * вебкамери; окремо - сцени відліку місць, чия північ попереду. У межах виду - найближча північ перша, далі за популярністю.
 * Чисті функції, «зараз» - аргументом.
 */
import type { Dataset, Ms, ScheduledEvent } from '@/lib/data/types';
import { streamRows, type StreamRowData } from './countryData';
import { sceneRow } from './sceneRows';
import { sourceTier } from './sourceRank';

export type OnAirKind = 'main' | 'tv' | 'webcam';
export type OnAirTab = 'all' | OnAirKind | 'scenes';
export type OnAirRow = StreamRowData & { onAirKind: OnAirKind };

export const ON_AIR_KINDS: readonly OnAirKind[] = ['main', 'tv', 'webcam'];

const byNearest = (a: ScheduledEvent, b: ScheduledEvent) => a.midnightMs - b.midnightMs || b.popularity - a.popularity || (a.id < b.id ? -1 : 1);

/** `airEventId` - подія ефіру: її головна трансляція стоїть першою (велике вікно стіни). */
export function onAirRows(data: Dataset, now: Ms, airEventId?: string | null): OnAirRow[] {
  const seen = new Set<string>();
  const rows: OnAirRow[] = [];
  for (const row of streamRows(data, [...data.events].sort(byNearest), now)) {
    if (row.status !== 'live') continue;
    const src = data.chainsByEventId.get(row.eventId)?.sources.find((s) => s.id === row.id);
    if (!src) continue;
    // Одне відео може стояти запасним у кількох місць - у списку воно одне.
    const video = src.videoId ? `${src.platform}:${src.videoId}` : src.id;
    if (seen.has(video)) continue;
    seen.add(video);
    const tier = sourceTier(src);
    rows.push({ ...row, onAirKind: tier === 'celebration' ? 'main' : tier });
  }
  const air = (r: OnAirRow) => Number(r.onAirKind === 'main' && r.eventId === airEventId);
  return ON_AIR_KINDS.flatMap((kind) => rows.filter((r) => r.onAirKind === kind).sort((a, b) => air(b) - air(a)));
}

/** Відомі міста, які стоять на першому екрані стіни, поки їхній Новий рік попереду (власник 2026-12-30: Нью-Йорк і Європа). */
export const WALL_CITIES: readonly string[] = ['new-york', 'london', 'paris', 'berlin', 'madrid'];

/**
 * Вебкамери стіни, які вибрав власник (2026-12-30), замість телеканалів з новинами: перші 12 - вікна головного екрана, далі
 * запасні, якщо котрась не в ефірі чи її північ уже минула (пів години після неї місце виходить зі списку ефіру). id джерел - ті самі, що в базі.
 */
export const WALL_PICKS: readonly string[] = [
  'src_sydney_1', // гавань - велике вікно
  'src_auckland_2', // Скай-Тауер
  'src_world_C3hW1VrwmNc', // Сеул, площа вокзалу
  'src_hong-kong_2027_tn07-5zWlug',
  'src_world_z_fY1pj1VBw', // Тайбей 101
  'src_world_N8ud1NZX50w', // Куала-Лумпур, вежі Петронас (власник 2026-12-31)
  'src_paris_1',
  'src_world_EEM7a3mHMR4', // Ватикан
  'src_world_Gd9d4q6WvUY', // Амстердам
  'src_dublin_1', // Темпл-Бар
  'src_rio-de-janeiro_2', // Копакабана
  'src_new-york_1', // Таймс-сквер
  'src_world_i_zHnBgVPeQ', // Лас-Вегас
  'src_world_HKVZx5EdnIs', // Егер
  'src_world_WC3CkcTYCYY', // Клуж-Напока
  'src_world_-Huu1iNTpfk', // Краньска-Гора
  'src_world_QIt1FaDMnQc', // Люцерн
  'src_world_gXm3PGF4z0s', // Рим
  'src_world_FKu3uOfk3qY', // Ушуая
  'src_world_-Qi7IXhSScA', // Кейптаун
];

/**
 * Порядок стіни на головній: справжні святкування першими, далі вибрані вебкамери (`WALL_PICKS`), далі по черзі відоме місто й найближча північ - щоб перший екран
 * не був однією частиною світу. Нічого не губить: решта рядків іде далі у своєму порядку.
 */
export function wallOrder(data: Dataset, rows: readonly OnAirRow[], now: Ms): OnAirRow[] {
  const main = rows.filter((r) => r.onAirKind === 'main');
  const picks = WALL_PICKS.flatMap((id) => rows.find((r) => r.id === id && r.onAirKind !== 'main') ?? []);
  const others = rows.filter((r) => r.onAirKind !== 'main' && !picks.includes(r));
  const cityOf = (r: OnAirRow) => data.eventsById.get(r.eventId)?.cityId;
  const known = WALL_CITIES.flatMap((city) => {
    if (main.some((r) => cityOf(r) === city)) return [];
    return others.find((r) => r.midnightMs > now && cityOf(r) === city && !r.ownCity) ?? others.find((r) => r.midnightMs > now && cityOf(r) === city) ?? [];
  });
  const rest = others.filter((r) => !known.includes(r));
  // Спершу місця, де північ попереду; де вона вже минула - у кінці, найсвіжіші першими.
  const near = [...rest.filter((r) => r.midnightMs > now), ...rest.filter((r) => r.midnightMs <= now).sort((a, b) => b.midnightMs - a.midnightMs)];
  // Без святкування велике вікно - найближча північ, далі чергування.
  const out = main.length || picks.length ? [...main, ...picks] : near[0] && near[0].midnightMs > now ? near.splice(0, 1) : [];
  while (known.length || near.length) out.push(...known.splice(0, 1), ...near.splice(0, 1));
  return out;
}

/** Сцени відліку всіх місць, де Новий рік ще попереду. */
export function onAirScenes(data: Dataset, now: Ms): StreamRowData[] {
  return data.events
    .filter((e) => e.midnightMs > now)
    .sort(byNearest)
    .map((e) => sceneRow(data, e));
}
