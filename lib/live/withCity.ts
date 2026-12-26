/**
 * Трансляція, яку сервер додав сам, приходить лише з назвою каналу («EarthCam»). Тут вона отримує місто своєї події
 * («Нью-Йорк · EarthCam»), як назви зі збірки: далі `streamTitle` перекладає місто. Назва з містом (« · ») і трансляція
 * з власним містом (`city`) не змінюються; без змін повертається той самий об’єкт.
 */
import type { Dataset, StreamChain } from '@/lib/data/types';

export function withCity(chain: StreamChain, data: Pick<Dataset, 'eventsById' | 'citiesById'>): StreamChain {
  const city = data.citiesById.get(data.eventsById.get(chain.eventId)?.cityId ?? '')?.name.uk;
  const bare = (s: StreamChain['sources'][number]) => !s.city && s.title.uk !== '' && !s.title.uk.includes(' · ');
  if (!city || !chain.sources.some(bare)) return chain;
  return { ...chain, sources: chain.sources.map((s) => (bare(s) ? { ...s, title: { ...s.title, uk: `${city} · ${s.title.uk}` } } : s)) };
}
