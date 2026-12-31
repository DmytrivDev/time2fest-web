/**
 * Контекст для `offerEligibility` (`data-model.md` 3.4): стан гостя + розклад + стан інтерфейсу.
 * Передається в `EngineScheduler` як `getOfferContext`; сам планувальник лише викликає двигун на кожному такті.
 */
import { getData } from '@/lib/data/load';
import type { Ms, ScheduledEvent } from '@/lib/data/types';
import { airSlots } from '@/lib/engine/currentAirEvent';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';
import { midnightOf, offerEarliestAt } from '@time2fest/rules/time';
import type { OfferContext } from '@/lib/engine/offerEligibility';
import { useGuestStore } from '@/stores/guest';
import { getOfferUi } from './uiState';
import { hasPassNow } from '@/lib/api/hooks/auth';
import { currentStamps } from '@/lib/api/hooks/passport';

/**
 * Штампи - з паспорта (`currentStamps`: сервер і ті, що чекають підтвердження), не з `guest.stamps`: те сховище наповнює
 * лише імітація. Наступна північ - від `now`, а не від останнього штампа: хто повернувся через кілька годин, теж побачить
 * пропозицію; перші хвилини після чужої півночі її не показуємо.
 */
export function buildOfferContext(now: Ms = 0): OfferContext | null {
  const guest = useGuestStore.getState();
  const stamps = [...currentStamps()];
  if (stamps.length === 0) return null;
  const data = getData();

  let last: ScheduledEvent | null = null;
  for (const stamp of stamps) {
    const event = data.eventsById.get(stamp.eventId);
    if (event && (last === null || midnightOf(event) > midnightOf(last))) last = event;
  }
  if (!last) return null;
  const lastMs = midnightOf(last);

  const nextSlot = airSlots(data).find((slot) => slot.midnightMs > lastMs && offerEarliestAt(slot.midnightMs) > now);
  // Обличчя поясу наступної півночі — одне джерело (`zoneRepresentative`).
  const next = (nextSlot && zoneRepresentative(data, nextSlot.events[0]!.zoneId)) ?? null;

  return {
    stamps,
    lastEvent: last,
    nextEvent: next,
    // Пас — із сесії (сервіс входу), не зі стану гостя (шов, залишки E5).
    hasPass: hasPassNow(),
    // Оцінка — рядок у штампі (рішення 2026-11-01): вікна не займає й пропозицій не блокує; окремої картки немає.
    rate: 'none',
    offers: guest.offers,
    ui: getOfferUi(),
  };
}
