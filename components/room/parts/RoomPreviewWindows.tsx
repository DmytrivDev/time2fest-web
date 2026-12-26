'use client';

/**
 * Вікна-сцени порожньої кімнати до трансляцій (святковий стан, рішення власника 2026-12-22, `roomPreview.ts`): ті самі
 * вікна, що в макеті кімнати time2fest.com (`RoomInfoPage`), — смуга з прапором і назвою, на місці плеєра сцена відліку
 * набору з підписом за статусом місця (`preStartSceneStatus`, як у сцени плеєра без джерела). Картинка (`inert`): без дій і без плеєра;
 * трансляцію людина додає кнопкою «Додати» рядка кімнати.
 */
import { CountdownScene } from '@/components/player/CountdownScene';
import { eventKitScene, kitSceneProps } from '@/components/player/KitArt';
import { eventTitle } from '@/components/live/Caption';
import type { Dataset } from '@/lib/data/types';
import { preStartSceneStatus } from '@/lib/player/sceneAhead';
import { PREVIEW_DESKTOP, PREVIEW_PHONE, previewEvents } from '../roomPreview';
import { RoomWindowCard } from './RoomWindowCard';

const SIZES = '(max-width: 768px) 100vw, 40vw';

export function RoomPreviewWindows({ data, now, phone }: { data: Dataset; now: number; phone: boolean }) {
  const events = previewEvents(data, now, phone ? PREVIEW_PHONE : PREVIEW_DESKTOP);
  const status = (ev: { countryIso: string; zoneId: string }) => preStartSceneStatus('countdown-scene', ev, now);
  return (
    <>
      {events.map((ev, slot) => {
        const country = data.countriesByIso.get(ev.countryIso);
        const zone = data.zonesById.get(ev.zoneId);
        if (!country || !zone) return null;
        const city = eventTitle(data.citiesById.get(ev.cityId)) || country.name.uk;
        return (
          <div key={ev.id} inert data-room-preview={ev.zoneId} style={{ display: 'contents' }}>
            <RoomWindowCard
              id={`room-preview-w${slot}`}
              view={{
                slot,
                title: `${country.name.uk} · ${city}`,
                flagCode: country.flagCode,
                status: 'scene',
                hasSound: false,
                audible: false,
                inSchedule: false,
                stamp: 'todo',
              }}
              order={slot}
              pos={slot}
              phone={phone}
              only
              media={
                <CountdownScene
                  {...kitSceneProps(eventKitScene(ev.id, data), SIZES)}
                  traditions={false}
                  {...(status(ev) ? { streamStatus: status(ev)! } : {})}
                  country={country}
                  cityName={city}
                  midnightMs={ev.midnightMs}
                  offsetMinutes={zone.offsetMinutes}
                  variant="no-stream"
                  className="aspect-video"
                />
              }
              onRemove={() => undefined}
              onSound={() => undefined}
            />
          </div>
        );
      })}
    </>
  );
}
