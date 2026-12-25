'use client';

/**
 * Сцена відліку місця у вікні кімнати (святковий стан): обрана людиною (`picked`, рішення власника 2026-12-25) або та, що
 * стоїть на місці трансляції, — до півночі понад 20 хв, немає джерела чи всі відмовили. Без звуку: куранти й салют чути
 * лише в головному плеєрі сайту, у кімнаті звук належить вікну з трансляцією.
 */
import { CountdownScene } from '@/components/player/CountdownScene';
import { eventKitScene, kitSceneProps } from '@/components/player/KitArt';
import { eventTitle } from '@/components/live/Caption';
import { useLiveData } from '@/lib/api/hooks/live';
import { sceneStatusOf } from '@/lib/player/sceneAhead';
import { useNow } from '@/lib/time/TimeProvider';

/** `sizes` сцени набору у вікні кімнати: вікно — частина сітки, як макет передстарту. */
export const ROOM_SCENE_SIZES = '(max-width: 768px) 100vw, 40vw';

export function RoomScene({ eventId, picked = false, kind = 'countdown-scene', note, className = 'aspect-video' }: { eventId: string; picked?: boolean; kind?: 'countdown-scene' | 'expected-scene'; note?: string; className?: string }) {
  const data = useLiveData();
  const now = useNow({ granularity: 'minute' });
  const event = data.eventsById.get(eventId);
  const country = data.countriesByIso.get(event?.countryIso ?? '');
  if (!event || !country) return null;
  const status = note ? null : sceneStatusOf(kind, event, data.chainsByEventId.get(eventId), now, { countdownMode: picked });
  return (
    <CountdownScene
      {...kitSceneProps(eventKitScene(eventId, data), ROOM_SCENE_SIZES)}
      traditions={false}
      silent
      {...(note ? { note } : {})}
      {...(status ? { streamStatus: status } : {})}
      country={country}
      cityName={eventTitle(data.citiesById.get(event.cityId)) || country.name.uk}
      midnightMs={event.midnightMs}
      offsetMinutes={data.zonesById.get(event.zoneId)?.offsetMinutes ?? 0}
      variant={picked ? 'mode' : 'no-stream'}
      className={className}
    />
  );
}
