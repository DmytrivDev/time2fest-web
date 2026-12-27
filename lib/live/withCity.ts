/**
 * Назва трансляції - місто й місце, а не канал (власник, 27.12.2026: «Париж · Franceinfo» - це назва каналу»). Сервер
 * віддає телеканали й камери, додані ним самим, з назвою каналу. Тут кожна така назва стає «Місто · місце»: місце, якщо
 * воно відоме (`CELEBRATION_PLACES`; для головного святкування - місце цього міста), інакше - що там
 * показують («Париж · Новорічний ефір», «Берлін · Вебкамера 2»). Далі `streamTitle` перекладає. Ланцюжок без змін
 * повертається тим самим об’єктом.
 */
import { CELEBRATION_PLACES } from '@time2fest/rules/pages';
import type { Dataset, StreamChain, StreamSource } from '@/lib/data/types';
import { STREAM_TITLE_LABELS } from '@/lib/live/streamTitle';

const SEPARATOR = ' · ';
const KNOWN = new Set(Object.values(CELEBRATION_PLACES).map((p) => p.uk));
const LABELS = STREAM_TITLE_LABELS.uk;

/** Хвіст назви: відоме місце лишається, назва каналу - ні. `null` - назва вже добра. */
function tailOf(s: StreamSource, cityId: string | undefined): string | null {
  const parts = s.title.uk.split(SEPARATOR);
  const tail = parts.slice(1).join(SEPARATOR);
  if (parts.length > 1 && (s.kind !== 'tv' || KNOWN.has(tail))) return null;
  if (parts.length === 1 && KNOWN.has(s.title.uk)) return s.title.uk;
  return (s.kind === 'main' && !s.city && cityId ? CELEBRATION_PLACES[cityId]?.uk : undefined) ?? LABELS[s.kind];
}

export function withCity(chain: StreamChain, data: Pick<Dataset, 'eventsById' | 'citiesById'>): StreamChain {
  const cityId = data.eventsById.get(chain.eventId)?.cityId;
  const eventCity = data.citiesById.get(cityId ?? '')?.name.uk;
  const seen = new Map<string, number>();
  let changed = false;
  const sources = chain.sources.map((s) => {
    if (s.title.uk === '') return s;
    const city = s.city?.name.uk ?? (s.title.uk.includes(SEPARATOR) ? s.title.uk.split(SEPARATOR)[0] : eventCity);
    const tail = tailOf(s, cityId);
    if (!city || tail === null) return s;
    const name = `${city}${SEPARATOR}${tail}`;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    changed = true;
    return { ...s, title: { ...s.title, uk: n > 1 && !KNOWN.has(tail) ? `${name} ${n}` : name } };
  });
  return changed ? { ...chain, sources } : chain;
}
