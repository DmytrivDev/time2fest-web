import { useState } from 'react';
import { airSlots, type AirSchedule, type AirState, type ChainIndex } from '@/lib/engine/currentAirEvent';

/**
 * Святкова головна повного сайту (SPEC-22b, рішення власника 2026-12-22: festive = time2fest.com + живі функції).
 *
 * Перемикач заголовка й кнопки паса над сценою: заголовок головної time2fest.com («Зустрінь Новий рік 38 разів») і питання з
 * кнопками «Купити пас» / «Що дає пас» стоять НАД блоком плеєра (над сценою відліку чи над відео, ніколи поверх плеєра
 * YouTube — політика YouTube). Власник ще не вирішив — типово вимкнено. Єдине місце перемикача.
 * Увімкнути для знімків без правки коду: `NEXT_PUBLIC_FESTIVE_HERO=1` під час збірки чи dev-сервера (Next вбудовує
 * значення при збірці). Ні в CI, ні в збірках, ні у викладці змінна не задана.
 */
export const FESTIVE_HERO_ON = process.env.NEXT_PUBLIC_FESTIVE_HERO === '1';

/**
 * Перша трансляція ефіру головної вже почалась (рішення 2026-12-22): ефір показує відео, свято скінчилось, або поточний слот
 * ефіру пізніший за перший слот, у подіях якого є трансляції (той уже відіграв). До готовності часу (`air` немає) - ні.
 */
export function homeAirStarted(
  air: Pick<AirState, 'view' | 'event'> | null,
  data: AirSchedule & { chainsByEventId: ChainIndex },
): boolean {
  if (!air) return false;
  if (air.view === 'stream' || air.view === 'festival-over') return true;
  const first = airSlots(data).find((s) => s.events.some((e) => (data.chainsByEventId.get(e.id)?.sources.length ?? 0) > 0));
  return !!first && !!air.event && air.event.midnightMs > first.midnightMs;
}

/**
 * Заголовок над плеєром вирішується раз - на монтуванні чи переході на головну, коли час уже відомий: до першої трансляції -
 * є, після - немає (головне тоді відео). Поки людина на сторінці, рішення не змінюється: жодного стрибка під час перегляду.
 * `null` - час ще невідомий (статичний HTML, гідратація): заголовка ще немає.
 */
export function useHeroAtMount(ready: boolean, airStarted: boolean): boolean | null {
  const [decided, setDecided] = useState<boolean | null>(null);
  // Рішення фіксується під час рендеру (а не в ефекті): React одразу перерендерить із ним, без каскаду ефектів.
  if (ready && decided === null) {
    setDecided(!airStarted);
    return !airStarted;
  }
  return decided;
}
