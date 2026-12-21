/**
 * Відлік кімнати: найближча північ у вікнах, міста цієї півночі, таймер `гг:хх:сс` (понад добу — з днями) і міста, у яких ще можна отримати
 * штамп. Чиста функція (без React). Виокремлено з `RoomLive.tsx` (WP-F).
 */
import type { Dataset, GuestRoomWindow } from '@/lib/data/types';
import { formatCountdown } from '@/lib/i18n/time';

export function roomCountdown({
  windows,
  data,
  known,
  now,
  stamps,
}: {
  windows: readonly GuestRoomWindow[];
  data: Dataset;
  known: boolean;
  now: number;
  stamps: readonly { eventId: string }[];
}) {
  const midnights = windows
    .map((w) => ({ w, ev: data.eventsById.get(w.eventId) }))
    .filter((x): x is { w: GuestRoomWindow; ev: NonNullable<typeof x.ev> } => !!x.ev);
  const nextMidnight = known
    ? midnights
        .filter((x) => x.ev.midnightMs > now)
        .sort((a, b) => a.ev.midnightMs - b.ev.midnightMs)[0]?.ev.midnightMs
    : undefined;
  const nextCities = nextMidnight
    ? [
        ...new Set(
          midnights
            .filter((x) => x.ev.midnightMs === nextMidnight)
            .map((x) => data.citiesById.get(x.ev.cityId)?.name.uk ?? ''),
        ),
      ]
    : [];
  const left = nextMidnight ? Math.max(0, nextMidnight - now) : 0;
  // Той самий формат, що й решта відліків: понад добу — з днями («9:16:49:16»), менше — «гг:хх:сс» (SPEC-22b).
  const timerText = formatCountdown(left);
  const stampCities = [
    ...new Set(
      midnights
        .filter(
          (x) => known && x.ev.midnightMs > now && !stamps.some((st) => st.eventId === x.ev.id),
        )
        .map((x) => data.citiesById.get(x.ev.cityId)?.name.uk ?? ''),
    ),
  ];
  return { nextMidnight, nextCities, timerText, stampCities };
}
